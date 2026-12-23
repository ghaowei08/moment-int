import "reflect-metadata";
import { existsSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  if (existsSync(".env")) loadEnvFile(".env");
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { abortOnError: false });
  try {
    const frontendDir = resolve(__dirname, "../../frontend/dist");
    if (existsSync(resolve(frontendDir, "index.html"))) {
      app.use((request: IncomingMessage, response: ServerResponse, next: () => void) => {
        if (request.method === "GET" || request.method === "HEAD") {
          const [path] = (request.url ?? "/").split("?", 1);
          if (/^\/(?:auth(?:\/login)?|admin(?:\/reports)?)\/?$/i.test(path)) {
            request.url = "/index.html";
          } else if (/^\/listings(?:\/[^/]+)?\/?$/i.test(path)) {
            // The browser and the existing JSON API share these paths.
            response.appendHeader("Vary", "Accept");
            if (/\btext\/html\b/i.test(request.headers.accept ?? "")) {
              request.url = "/index.html";
            }
          }
        }
        next();
      });
      app.useStaticAssets(frontendDir, { redirect: false });
    }

    app.use((request: IncomingMessage, _response: ServerResponse, next: () => void) => {
      // Keep the original API URLs available to existing clients.
      request.url = request.url?.replace(/^\/api(?=\/|\?|$)\/?/, "/");
      next();
    });

    app.enableShutdownHooks();
    await app.listen(process.env.PORT ?? 3000, "127.0.0.1");
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
