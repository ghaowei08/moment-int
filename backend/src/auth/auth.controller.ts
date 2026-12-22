import { Body, Controller, Get, Header, Headers, HttpCode, Post } from "@nestjs/common";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  login(@Body() body: unknown) {
    return this.auth.login(body);
  }

  @Post("refresh")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  refresh(@Headers("authorization") authorization: string | undefined) {
    return this.auth.refresh(authorization);
  }

  @Get("session")
  @Header("Cache-Control", "no-store")
  async session(@Headers("authorization") authorization: string | undefined) {
    return { session: await this.auth.session(authorization) };
  }

  @Post("logout")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async logout(@Headers("authorization") authorization: string | undefined): Promise<void> {
    await this.auth.logout(authorization);
  }
}
