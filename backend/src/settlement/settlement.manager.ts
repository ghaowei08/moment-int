import type { Channel } from "@prisma/client";
import type { SettlementEvidence } from "../interface/settlement.interface";

export abstract class SettlementManager {
  abstract readonly channel: Channel;

  abstract readEvidence(input: Record<string, unknown>, externalOrderId: string): SettlementEvidence;
}
