import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Injectable } from "@nestjs/common";
import { positiveDecimalUnits } from "../helper/validation";
import type {
  ProductAllowance,
  ProductRecord,
  ProductType,
} from "../interface/product.interface";

export const productDestinationNames: Readonly<Record<string, string>> = {
  CN: "China",
  "HK+MO": "Hong Kong & Macau",
  SG: "Singapore",
  TH: "Thailand",
  VN: "Vietnam",
};

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(label + " must be an object");
  }
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(label + " must be a nonempty string");
  }
  return value.trim();
}

function positiveInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(label + " must be a positive integer");
  }
  return value;
}

function coverageCountries(value: unknown, code: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(code + " has no coverage countries");
  }
  const countries = value.map((country: unknown) => {
    const countryCode = requiredText(
      country,
      code + " country code",
    ).toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      throw new Error(code + " has an invalid country code");
    }
    return countryCode;
  });
  return [...new Set(countries)].sort();
}

export function productAllowanceFromKey(
  key: string,
  source = key,
): ProductAllowance {
  if (key === "UNLIMITED")
    return { key, label: "Unlimited", sortAmount: Infinity, unlimited: true };
  const match = /^(\d+)(MB|GB|TB)_(PER_DAY|TOTAL)$/.exec(key);
  if (!match) throw new Error(source + " has an unsupported allowance: " + key);
  const [, value, unit, period] = match;
  const mbPerUnit = { MB: 1, GB: 1000, TB: 1_000_000 };
  const amount = positiveInteger(Number(value), source + " allowance");
  return {
    key,
    label: value + unit + (period === "PER_DAY" ? "/day" : ""),
    sortAmount: amount * mbPerUnit[unit as keyof typeof mbPerUnit],
    unlimited: false,
  };
}

function getAllowance(
  entry: Record<string, unknown>,
  code: string,
  type: ProductType,
): ProductAllowance {
  if (
    type === "DAILY_PACK" &&
    (entry.highSpeed == null || entry.highSpeed === "")
  ) {
    if (
      typeof entry.ruleDesc === "string" &&
      /\bunlimited\s+data\b/i.test(entry.ruleDesc)
    ) {
      return productAllowanceFromKey("UNLIMITED");
    }
    throw new Error(code + " has no confirmed daily allowance");
  }

  const text =
    type === "DAILY_PACK"
      ? requiredText(entry.highSpeed, code + " highSpeed")
          .toUpperCase()
          .replace(/\s+/g, "")
      : positiveInteger(entry.dataTotal, code + " dataTotal") +
        requiredText(entry.dataUnit, code + " dataUnit").toUpperCase();
  return productAllowanceFromKey(
    text + (type === "DAILY_PACK" ? "_PER_DAY" : "_TOTAL"),
    code,
  );
}

@Injectable()
export class ProductService {
  async load(
    catalogueFile = resolve("../original/provider-products.json"),
  ): Promise<unknown> {
    const contents = await readFile(catalogueFile, "utf8");
    return JSON.parse(contents.replace(/^\uFEFF/, ""));
  }

  parse(input: unknown): ProductRecord[] {
    const root = asRecord(input, "catalogue");
    if (root.code !== "0000") {
      throw new Error("The provider catalogue is not a successful response");
    }
    const data = asRecord(root.data, "catalogue data");
    if (
      !Array.isArray(data.list) ||
      data.list.length === 0 ||
      data.total !== data.list.length
    ) {
      throw new Error(
        "The catalogue must contain the full, nonempty product list",
      );
    }

    const codes = new Set<string>();
    const coordinates = new Set<string>();
    return data.list.map((raw: unknown) => {
      const entry = asRecord(raw, "catalogue entry");
      const code = requiredText(entry.productCode, "productCode");
      if (codes.has(code)) {
        throw new Error("Duplicate provider productCode: " + code);
      }
      codes.add(code);

      const type = entry.productType;
      if (type !== "DAILY_PACK" && type !== "DATA_PACK") {
        throw new Error(code + " has an unsupported product type");
      }
      const countryCodes = coverageCountries(entry.countryCodeList, code);
      const coverage = countryCodes.join("+");
      const activationType = entry.activeType;
      if (
        activationType !== "AUTO_ACTIVATE" &&
        activationType !== "ACTIVATE_ON_ORDER"
      ) {
        throw new Error(code + " has an unsupported activation type");
      }
      const days = positiveInteger(entry.usagePeriod, code + " usagePeriod");
      const allowance = getAllowance(entry, code, type);
      const coordinate = [coverage, type, allowance.key, days].join("/");
      if (coordinates.has(coordinate)) {
        throw new Error(
          "Multiple provider products match the same variation: " + coordinate,
        );
      }
      coordinates.add(coordinate);

      return {
        code,
        name: requiredText(entry.productName, code + " productName"),
        countryCodes,
        validityDays: positiveInteger(
          entry.validityPeriod,
          code + " validityPeriod",
        ),
        activationType,
        ruleDescription:
          typeof entry.ruleDesc === "string" ? entry.ruleDesc : null,
        destinationKey: coverage,
        destination: productDestinationNames[coverage] ?? coverage,
        type,
        allowance,
        days,
        costUsdCents: positiveDecimalUnits(
          entry.netPrice,
          2,
          code + " netPrice",
        ),
      };
    });
  }
}
