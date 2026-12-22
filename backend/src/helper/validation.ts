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

export function optionalPaymentTime(input: unknown, name: string): Date | undefined {
  if (input === undefined) return undefined;
  const value = requiredText(input, name);
  const date = new Date(value);
  const localDate = new Date(value.slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
      !Number.isFinite(date.getTime()) || !Number.isFinite(localDate.getTime()) ||
      localDate.toISOString().slice(0, 10) !== value.slice(0, 10)) {
    throw new BadRequestException(name + " must be an ISO 8601 timestamp with a time zone");
  }
  return date;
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
