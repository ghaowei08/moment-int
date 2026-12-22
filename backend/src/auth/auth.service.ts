import { Injectable, OnModuleInit, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthSession } from "@prisma/client";
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { bodyObject } from "../common/validation";
import { PrismaService } from "../database/prisma.service";
import type { AuthAccessClaims, AuthPrincipal, AuthTokens } from "../interface/auth.interface";

export const refundRecordProviderCreditPermission = "refund:record-provider-credit";
export const settlementManagePermission = "settlement:manage";
export const profitReadPermission = "profit:read";
export const reportReadPermission = "report:read";

const adminUsername = "admin";
const demoPassword = "password";
const sessionDurationMs = 8 * 60 * 60 * 1000;

function hashPassword(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

@Injectable()
export class AuthService implements OnModuleInit {
  private accessLifetimeSeconds = 900;

  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async onModuleInit(): Promise<void> {
    const accessLifetimeSeconds = Number(process.env.ADMIN_ACCESS_TOKEN_SECONDS || "900");
    if (!Number.isInteger(accessLifetimeSeconds) || accessLifetimeSeconds < 30 || accessLifetimeSeconds > 3600) {
      throw new Error("ADMIN_ACCESS_TOKEN_SECONDS must be an integer between 30 and 3600");
    }
    this.accessLifetimeSeconds = accessLifetimeSeconds;
    const configured = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    if (configured && (configured.length < 12 || configured.length > 1024)) {
      throw new Error("ADMIN_BOOTSTRAP_PASSWORD must be between 12 and 1024 characters");
    }
    const demo = !configured;
    if (demo && process.env.NODE_ENV === "production") return;

    const existing = await this.prisma.authAdmin.findUnique({ where: { username: adminUsername } });
    if (existing && (!existing.demo || demo)) return;
    const passwordSalt = randomBytes(16).toString("hex");
    const passwordHash = (await hashPassword(configured || demoPassword, passwordSalt)).toString("hex");
    await this.prisma.withTransaction(async tx => {
      const admin = await tx.authAdmin.upsert({
        where: { username: adminUsername },
        create: { username: adminUsername, passwordSalt, passwordHash, demo },
        update: {},
      });
      if (admin.demo && !demo) {
        await tx.authAdmin.update({ where: { id: admin.id }, data: { passwordSalt, passwordHash, demo } });
        await tx.authSession.deleteMany({ where: { adminId: admin.id } });
      }
    });
  }

  async login(input: unknown): Promise<AuthTokens> {
    const { username, password } = bodyObject(input);
    if (username !== adminUsername || typeof password !== "string" || password.length < 1 || password.length > 1024) {
      throw new UnauthorizedException("Invalid username or password");
    }
    const admin = await this.prisma.authAdmin.findUnique({ where: { username } });
    if (!admin || (admin.demo && process.env.NODE_ENV === "production") ||
        !timingSafeEqual(await hashPassword(password, admin.passwordSalt), Buffer.from(admin.passwordHash, "hex"))) {
      throw new UnauthorizedException("Invalid username or password");
    }
    const refreshToken = randomBytes(32).toString("base64url");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + sessionDurationMs);
    const session = await this.prisma.withTransaction(async tx => {
      const current = await tx.authAdmin.findUnique({ where: { id: admin.id }, select: { passwordHash: true } });
      if (current?.passwordHash !== admin.passwordHash) throw new UnauthorizedException("Invalid username or password");
      await tx.authSession.deleteMany({ where: { expiresAt: { lte: now } } });
      return tx.authSession.create({ data: {
        adminId: admin.id, expiresAt,
        refreshTokens: { create: { tokenHash: this.credentialHash(refreshToken) } },
      } });
    });
    return this.issueTokens(session, refreshToken);
  }

  async refresh(header?: string): Promise<AuthTokens> {
    const tokenHash = this.refreshTokenHash(header);
    const nextToken = randomBytes(32).toString("base64url");
    const session = await this.prisma.withTransaction(async tx => {
      const now = new Date();
      const previous = await tx.authRefreshToken.findUnique({
        where: { tokenHash }, include: { session: { include: { admin: { select: { demo: true } } } } },
      });
      if (!previous || !this.activeSession(previous.session, now)) return null;
      if (previous.usedAt !== null) {
        await tx.authSession.updateMany({ where: { id: previous.sessionId, revokedAt: null }, data: { revokedAt: now } });
        return null;
      }
      await tx.authRefreshToken.update({ where: { tokenHash }, data: { usedAt: now } });
      await tx.authRefreshToken.create({ data: { tokenHash: this.credentialHash(nextToken), sessionId: previous.sessionId } });
      return previous.session;
    });
    if (!session) throw new UnauthorizedException("Refresh token is invalid or expired");
    return this.issueTokens(session, nextToken);
  }

  async session(header?: string): Promise<AuthPrincipal> {
    return this.readAccessPrincipal(this.bearerToken(header));
  }

  async logout(header?: string): Promise<void> {
    const tokenHash = this.refreshTokenHash(header);
    await this.prisma.authSession.updateMany({
      where: { revokedAt: null, refreshTokens: { some: { tokenHash } } },
      data: { revokedAt: new Date() },
    });
  }
  credentialHash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  buyerCredential(header: string | undefined): string {
    return this.credentialHash(this.bearerToken(header));
  }

  requireCheckoutToken(header: string | undefined): void {
    this.requireToken(header, process.env.WEBSITE_CHECKOUT_TOKEN, "Invalid checkout token");
  }

  async getPermissions(header: string | undefined): Promise<readonly string[]> {
    const token = this.bearerToken(header);
    if (!this.matchesToken(token, process.env.ADMIN_API_TOKEN)) await this.readAccessPrincipal(token);
    return [refundRecordProviderCreditPermission, settlementManagePermission, profitReadPermission, reportReadPermission];
  }

  private issueTokens(session: AuthSession, refreshToken: string): AuthTokens {
    const exp = Math.floor(Math.min(Date.now() + this.accessLifetimeSeconds * 1000, session.expiresAt.getTime()) / 1000);
    const token = this.jwt.sign({ sub: session.adminId, sid: session.id, kind: "admin_access", exp, jti: randomUUID() });
    return { token, expiresAt: new Date(exp * 1000).toISOString(), refreshToken, refreshExpiresAt: session.expiresAt.toISOString() };
  }

  private async readAccessPrincipal(token: string): Promise<AuthPrincipal> {
    let claims: AuthAccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AuthAccessClaims>(token);
    } catch {
      throw new UnauthorizedException("Access token is invalid or expired");
    }
    if (claims.kind !== "admin_access" || typeof claims.sub !== "string" || typeof claims.sid !== "string" || !Number.isInteger(claims.exp)) {
      throw new UnauthorizedException("Invalid access token");
    }
    const session = await this.prisma.authSession.findUnique({
      where: { id: claims.sid }, include: { admin: { select: { username: true, demo: true } } },
    });
    if (!session || session.adminId !== claims.sub || !this.activeSession(session, new Date())) {
      throw new UnauthorizedException("Admin session is invalid or expired");
    }
    return { username: session.admin.username };
  }

  private activeSession(session: AuthSession & { admin: { demo: boolean } }, now: Date): boolean {
    return session.revokedAt === null && session.expiresAt > now && !(session.admin.demo && process.env.NODE_ENV === "production");
  }

  private refreshTokenHash(header?: string): string {
    const token = this.bearerToken(header);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedException("Refresh token required");
    return this.credentialHash(token);
  }

  private matchesToken(token: string, configured: string | undefined): boolean {
    return Boolean(configured && timingSafeEqual(
      Buffer.from(this.credentialHash(token), "hex"), Buffer.from(this.credentialHash(configured), "hex"),
    ));
  }

  private requireToken(header: string | undefined, configured: string | undefined, message: string): void {
    const token = this.bearerToken(header);
    if (!this.matchesToken(token, configured)) {
      throw new UnauthorizedException(message);
    }
  }

  private bearerToken(header: string | undefined): string {
    const match = header?.match(/^Bearer ([^\s]+)$/i);
    if (!match) throw new UnauthorizedException("Bearer token required");
    return match[1];
  }
}
