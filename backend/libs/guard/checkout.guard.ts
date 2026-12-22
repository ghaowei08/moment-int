import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { AuthService } from "../../src/auth/auth.service";

@Injectable()
export class CheckoutGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: { authorization?: string } }>();
    this.auth.requireCheckoutToken(request.headers.authorization);
    return true;
  }
}
