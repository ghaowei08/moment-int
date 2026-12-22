import { BadRequestException } from "@nestjs/common";

export function bodyObject(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new BadRequestException("Expected a JSON object");
  }
  return input as Record<string, unknown>;
}

export function requiredText(input: unknown, name: string, minimum = 1): string {
  if (typeof input !== "string" || input.trim().length < minimum || input.length > 250) {
    throw new BadRequestException(name + " is missing or invalid");
  }
  return input.trim();
}

export function positiveDecimalUnits(value: unknown, places: number, label: string): bigint {
  if (typeof value !== "number" && typeof value !== "string") {
    throw new Error(label + " must be a positive decimal");
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match || (match[2]?.length ?? 0) > places) {
    throw new Error(label + " must have at most " + places + " decimal places");
  }
  const units = BigInt(match[1] + (match[2] ?? "").padEnd(places, "0"));
  if (units === 0n) {
    throw new Error(label + " must be positive");
  }
  return units;
}
