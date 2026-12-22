import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { randomBytes } from "node:crypto";
import { CheckoutGuard } from "../../libs/guard/checkout.guard";
import { PermissionGuard } from "../../libs/guard/permission.guard";
import { DatabaseModule } from "../database/database.module";
import { UserModule } from "../user/user.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";

@Module({
  imports: [
    DatabaseModule,
    UserModule,
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if ((!secret && process.env.NODE_ENV === "production") || (secret && Buffer.byteLength(secret) < 32)) {
          throw new Error("JWT_SECRET must contain at least 32 bytes");
        }
        const issuer = "moment-int";
        const audience = "moment-int-admin";
        return {
          secret: secret || randomBytes(32),
          signOptions: { algorithm: "HS256", issuer, audience },
          verifyOptions: { algorithms: ["HS256"], issuer, audience },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, CheckoutGuard, PermissionGuard],
  exports: [AuthService, CheckoutGuard, PermissionGuard],
})
export class AuthModule {}
