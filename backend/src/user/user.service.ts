import { Injectable, OnModuleInit } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../database/prisma.service";
import { hashPassword } from "../helper/password";

@Injectable()
export class UserService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    if ((await this.prisma.user.count()) !== 0) return;
    const passwordSalt = randomBytes(16).toString("hex");
    const passwordHash = (
      await hashPassword("password", passwordSalt)
    ).toString("hex");
    await this.prisma.withTransaction(async (tx) => {
      if ((await tx.user.count()) !== 0) return;
      await tx.user.create({
        data: { username: "admin", passwordSalt, passwordHash },
      });
    });
  }
}
