import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { constants, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const databases = ["dev.db", "provider-webhook-inbox.db"];
const ack = { code: "0000", msg: "success" };
const baseUrl = "http://127.0.0.1:3000";

async function operation(mode) {
  if (mode === "ping") {
    const response = await fetch(baseUrl + "/orders/website/__staging_probe__", {
      headers: { authorization: "Bearer " + randomUUID() }, signal: AbortSignal.timeout(2_000),
    });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, "Order not found");
    return;
  }
  if (mode === "fixture") {
    const { PrismaClient } = await import("@prisma/client");
    const db = new PrismaClient();
    try {
      const variation = await db.listingDetail.findFirstOrThrow({ where: { channel: "WEBSITE", isActive: true }, include: { product: true } });
      const amount = variation.confirmedPriceMyr;
      assert.ok(amount);
      const key = randomUUID();
      const reference = "WEB-" + key;
      const buyerToken = randomUUID();
      return await db.$transaction(async tx => {
        const purchase = await tx.mockProviderPurchase.create({ data: {
          idempotencyKey: key, channelOrderNo: reference, productCode: variation.productCode,
          // The drill must recover from the saved callback, including when the lookup worker runs.
          readyAt: new Date(Date.now() + 86_400_000), processedAt: new Date(),
        } });
        const providerOrderNo = "MOCK-" + purchase.id;
        const order = await tx.order.create({ data: {
          channel: "WEBSITE", externalOrderId: key, checkoutSnapshot: "{}",
          deliveryCredentialHash: createHash("sha256").update(buyerToken).digest("hex"), buyerPaidMyr: amount,
          items: { create: {
            externalLineId: variation.sellerSku, variationId: variation.id, productCodeSnapshot: variation.productCode,
            productNameSnapshot: variation.product.productName, sellerSkuSnapshot: variation.sellerSku,
            quantity: 1, unitPriceMyr: amount, linePaidMyr: amount,
            units: { create: {
              unitNo: 1, idempotencyKey: key, providerReference: reference, providerOrderNo,
              procurementState: "WAITING_PROVIDER", costUsdSnapshot: variation.product.netCostUsd,
              fxUsdToMyr: 4, submittedAt: new Date(),
            } },
          } },
        } });
        return { orderId: order.id, key, reference, providerOrderNo, buyerToken,
          iccid: "89000" + String(purchase.id).padStart(15, "0") };
      });
    } finally {
      await db.$disconnect();
    }
  }
  const { DatabaseSync } = await import("node:sqlite");
  if (mode === "lock") {
    const db = new DatabaseSync("prisma/dev.db");
    db.exec('PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE; UPDATE "PricingConfig" SET "id" = "id" WHERE "id" = \'default\'');
    console.log("LOCKED");
    const timer = setInterval(() => {}, 1000);
    process.once("SIGTERM", () => {
      db.exec("ROLLBACK");
      db.close();
      clearInterval(timer);
    });
    return;
  }
  if (mode === "backup" || mode === "restore") {
    const target = mode === "backup" ? "/backup" : "prisma";
    for (const name of databases) {
      const destination = join(target, name);
      if (mode === "backup") {
        const source = new DatabaseSync(join("prisma", name), { readOnly: true });
        source.prepare("VACUUM INTO ?").run(destination);
        source.close();
      } else {
        copyFileSync(join("/backup", name), destination, constants.COPYFILE_EXCL);
      }
      const db = new DatabaseSync(destination, { readOnly: true });
      assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
      db.close();
    }
    return { databases: databases.length, integrity: "ok" };
  }

  const fixture = JSON.parse(readFileSync(0, "utf8"));
  const lpa = "LPA:1$mock-esim.invalid$" + fixture.key;
  if (mode === "state") {
    const business = new DatabaseSync("prisma/dev.db", { readOnly: true });
    const inbox = new DatabaseSync("prisma/provider-webhook-inbox.db", { readOnly: true });
    const unit = business.prepare('SELECT "procurementState", "providerOrderNo", "issuedAt", "lpaPayload" FROM "EsimUnit" WHERE "idempotencyKey" = ?').get(fixture.key);
    assert.ok(unit);
    const purchaseCount = business.prepare('SELECT COUNT(*) AS n FROM "MockProviderPurchase" WHERE "idempotencyKey" = ?').get(fixture.key).n;
    const inboxCount = inbox.prepare('SELECT COUNT(*) AS n FROM "WebhookInbox" WHERE "purchaseKey" = ?').get(fixture.key).n;
    business.close();
    inbox.close();
    return { ...unit, purchaseCount, inboxCount };
  }
  if (mode === "delivery") {
    const response = await fetch(baseUrl + "/orders/website/" + fixture.orderId, {
      headers: { authorization: "Bearer " + fixture.buyerToken }, signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, 200);
    const order = await response.json();
    assert.deepEqual(order.items.flatMap(item => item.units).map(unit => unit.lpa), [lpa]);
    return { delivered: 1 };
  }
  assert.ok(mode === "send" || mode === "replay");
  const body = {
    code: "0000", msg: "success",
    data: { eventType: 1, businessType: "ESIM", idempotencyKey: fixture.key, orderInfo: {
      orderNo: fixture.providerOrderNo, channelOrderNo: fixture.reference, iccid: fixture.iccid, qrCode: lpa,
    } },
  };
  const fields = ["code0000", "msgsuccess", "data.eventType1", "data.businessTypeESIM", "data.idempotencyKey" + fixture.key,
    ...Object.entries(body.data.orderInfo).map(([key, value]) => "data.orderInfo." + key + value)];
  const secret = process.env.WEBBOOK_PROVIDER_SECRET;
  assert.ok(secret);
  const sign = createHash("md5").update(secret + fields.sort().join("") + secret).digest("hex");
  const send = async () => {
    const started = performance.now();
    const response = await fetch(baseUrl + "/purchases/provider-webhook", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, sign }),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), ack);
    return Math.round(performance.now() - started);
  };
  return mode === "replay" ? Promise.all([send(), send(), send()]) : send();
}

async function waitFor(read, ready) {
  const deadline = Date.now() + 15_000;
  do {
    const value = read();
    if (ready(value)) return value;
    await sleep(100);
  } while (Date.now() < deadline);
  throw new Error("Timed out waiting for staging recovery");
}

async function drill() {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const context = execFileSync("docker", ["context", "show"], { encoding: "utf8" }).trim();
  const docker = (args, options = {}) => execFileSync("docker", ["--context", context, ...args], {
    encoding: "utf8", timeout: 300_000, ...options,
  })?.trim() ?? "";
  const endpoint = docker(["context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"]);
  assert.match(endpoint, /^(unix|npipe):\/\//, "Use a local Docker context for this staging drill");
  const prefix = "moment-recovery-" + randomUUID().slice(0, 8);
  const image = prefix + ":staging";
  const [live, backup, restored] = ["live", "backup", "restored"].map(suffix => prefix + "-" + suffix);
  const names = ["original", "lock", "rebuilt", "recovered"].map(suffix => prefix + "-" + suffix);
  const [original, lock, rebuilt, recovered] = names;
  const temp = mkdtempSync(join(tmpdir(), "moment-staging-"));
  const volume = (source, target, readOnly = false) =>
    ["--mount", `type=volume,source=${source},target=${target}${readOnly ? ",readonly" : ""}`];
  const data = source => volume(source, "/app/backend/prisma");
  const env = ["-e", "NODE_ENV=production", "-e", "JWT_SECRET=" + randomUUID(),
    "-e", "WEBSITE_CHECKOUT_TOKEN=" + randomUUID(), "-e", "WEBBOOK_PROVIDER_SECRET=" + randomUUID()];
  const runner = ["node", "--disable-warning=ExperimentalWarning", "scripts/staging-recovery.mjs", "--inside"];
  const ownedContainers = new Set();
  const ownedVolumes = new Set();
  const spawn = (name, mount, command = [], extra = []) => {
    const id = docker(["run", "-d", "--name", name, "--network", "none", ...mount, ...extra, image, ...command]);
    ownedContainers.add(name);
    return id;
  };
  const kill = name => {
    docker(["kill", name]);
    docker(["rm", name]);
    ownedContainers.delete(name);
  };
  const run = (mount, command, fixture) => JSON.parse(docker(["run", "--rm", "-i", "--network", "none", ...mount, image, ...command], {
    input: fixture && JSON.stringify(fixture),
  }));
  const exec = (name, mode, fixture) => JSON.parse(docker(["exec", "-i", name, ...runner, mode], { input: JSON.stringify(fixture) }));
  const boot = async (name, source) => {
    const id = spawn(name, data(source), [], env);
    try {
      await waitFor(() => {
        try { docker(["exec", name, ...runner, "ping"], { stdio: "ignore" }); return true; }
        catch { return false; }
      }, ok => ok);
    } catch (error) {
      docker(["logs", "--tail", "20", name], { stdio: "inherit" });
      throw error;
    }
    return id;
  };
  const clean = args => { try { docker(args, { stdio: "ignore" }); } catch (error) { console.error("Cleanup failed", args.join(" ")); } };

  try {
    for (const name of ["package.json", "package-lock.json", "tsconfig.json", "tsconfig.build.json", "tsconfig.tools.json",
      "nest-cli.json", "src", "libs", "prisma/schema.prisma", "prisma/migrations", "prisma/seed.ts", "scripts/staging-recovery.mjs"]) {
      const target = join(temp, "backend", name);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(join(repo, "backend", name), target, { recursive: true });
    }
    mkdirSync(join(temp, "original"));
    copyFileSync(join(repo, "original/provider-products.json"), join(temp, "original/provider-products.json"));
    writeFileSync(join(temp, "Dockerfile"), `FROM node:22-bookworm-slim
WORKDIR /app/backend
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json ./
COPY backend/prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci --no-audit --no-fund
COPY backend/ ./
COPY original/ /app/original/
RUN npm run build:tools && npm run build
CMD ["node","dist/index.js"]
`);
    docker(["build", "-t", image, temp], { stdio: "inherit" });
    for (const name of [live, backup, restored]) {
      docker(["volume", "create", name]);
      ownedVolumes.add(name);
    }
    docker(["run", "--rm", "--network", "none", ...data(live), image, "sh", "-ec",
      "touch prisma/dev.db && npm run db:migrate && node dist-tools/prisma/seed.js"], { stdio: "inherit" });
    const fixture = run(data(live), [...runner, "fixture"]);
    const originalId = await boot(original, live);
    spawn(lock, data(live), [...runner, "lock"]);
    await waitFor(() => docker(["logs", lock]), logs => logs.includes("LOCKED"));
    const firstAckMs = exec(original, "send", fixture);
    assert.ok(firstAckMs < 10_000);
    const pending = exec(original, "state", fixture);
    assert.equal(pending.procurementState, "WAITING_PROVIDER");
    assert.equal(pending.issuedAt, null);
    assert.equal(pending.inboxCount, 1);
    assert.equal(pending.purchaseCount, 1);
    kill(original);
    kill(lock);

    const backupCheck = run([...data(live), ...volume(backup, "/backup")], [...runner, "backup"]);
    const restoreCheck = run([...data(restored), ...volume(backup, "/backup", true)], [...runner, "restore"]);
    assert.deepEqual(restoreCheck, backupCheck);
    const restoredBeforeBoot = run(data(restored), [...runner, "state"], fixture);
    assert.deepEqual(restoredBeforeBoot, pending);

    const exercise = async (name, initial) => {
      const issued = await waitFor(() => exec(name, "state", fixture), state =>
        state.procurementState === "ISSUED" && state.inboxCount === 0);
      assert.equal(issued.providerOrderNo, fixture.providerOrderNo);
      assert.ok(issued.issuedAt);
      assert.equal(issued.purchaseCount, 1);
      const duplicateAckMs = exec(name, "replay", fixture);
      await waitFor(() => exec(name, "state", fixture), state => state.inboxCount === 0);
      assert.deepEqual(exec(name, "state", fixture), issued);
      assert.deepEqual(exec(name, "delivery", fixture), { delivered: 1 });
      return { ...initial, duplicateAckMs, finalState: issued.procurementState, purchases: 1, delivered: 1 };
    };
    const rebuiltId = await boot(rebuilt, live);
    assert.notEqual(rebuiltId, originalId);
    const sameVolume = await exercise(rebuilt, { newContainer: true });
    const restoredId = await boot(recovered, restored);
    assert.notEqual(restoredId, rebuiltId);
    const restoredVolume = await exercise(recovered, { newContainer: true });
    console.log(JSON.stringify({ firstAckMs, stateAtAck: pending.procurementState, inboxAtAck: pending.inboxCount,
      backup: backupCheck, restore: restoreCheck, sameVolume, restoredVolume }, null, 2));
  } finally {
    for (const name of ownedContainers) clean(["rm", "-f", name]);
    for (const name of ownedVolumes) clean(["volume", "rm", name]);
    clean(["image", "rm", image]);
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--inside") {
  const result = await operation(process.argv[3]);
  if (result !== undefined) console.log(JSON.stringify(result));
} else {
  await drill();
}
