import { Injectable, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { setTimeout as sleep } from "node:timers/promises";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor() {
    // Integration tests use an isolated database; normal runs use prisma/dev.db.
    super(process.env.NODE_ENV === "test" && process.env.TEST_DATABASE_URL
      ? { datasourceUrl: process.env.TEST_DATABASE_URL }
      : {});
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }

  async withTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.$transaction(work);
      } catch (error) {
        if (attempt === 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) ||
            !["P2002", "P2034", "P1008", "P2028"].includes(error.code)) throw error;
        await sleep(25 * (attempt + 1));
      }
    }
  }
}
