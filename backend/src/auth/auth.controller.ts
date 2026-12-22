import { Body, Controller, Get, Header, Headers, HttpCode, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from "@nestjs/swagger";
import { adminBearer, refreshBearer } from "../openapi/swagger";
import { AuthService } from "./auth.service";

@Controller("auth")
@ApiTags("Auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Sign in to the admin portal" })
  @ApiBody({ schema: {
    type: "object", required: ["username", "password"],
    properties: { username: { type: "string", example: "admin" }, password: { type: "string", format: "password", example: "password" } },
  } })
  login(@Body() body: unknown) {
    return this.auth.login(body);
  }

  @Post("refresh")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiBearerAuth(refreshBearer)
  @ApiOperation({ summary: "Rotate the refresh token and issue a new access JWT" })
  refresh(@Headers("authorization") authorization: string | undefined) {
    return this.auth.refresh(authorization);
  }

  @Get("session")
  @Header("Cache-Control", "no-store")
  @ApiBearerAuth(adminBearer)
  @ApiOperation({ summary: "Read the current admin session" })
  async session(@Headers("authorization") authorization: string | undefined) {
    return { session: await this.auth.session(authorization) };
  }

  @Post("logout")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiBearerAuth(refreshBearer)
  @ApiOperation({ summary: "Sign out of the admin portal" })
  async logout(@Headers("authorization") authorization: string | undefined): Promise<void> {
    await this.auth.logout(authorization);
  }
}
