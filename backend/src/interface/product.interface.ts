export type ProductType = "DAILY_PACK" | "DATA_PACK";

export type ProductActivationType = "AUTO_ACTIVATE" | "ACTIVATE_ON_ORDER";

export interface ProductAllowance {
  key: string;
  label: string;
  sortAmount: number;
  unlimited: boolean;
}

export interface ProductRecord {
  code: string;
  name: string;
  countryCodes: string[];
  validityDays: number;
  activationType: ProductActivationType;
  ruleDescription: string | null;
  destinationKey: string;
  destination: string;
  type: ProductType;
  allowance: ProductAllowance;
  days: number;
  costUsdCents: bigint;
}
