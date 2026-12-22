import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthService } from "../../src/auth/auth.service";

export const requiredPermissionKey = Symbol("requiredPermission");

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string>(requiredPermissionKey, [
      context.getHandler(), context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<{ headers: { authorization?: string } }>();
    const permissions = await this.auth.getPermissions(request.headers.authorization);
    if (!required || !permissions.includes(required)) {
      throw new ForbiddenException("Required permission is missing");
    }
    return true;
  }
}
