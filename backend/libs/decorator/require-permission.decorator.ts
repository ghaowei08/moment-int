import { applyDecorators, SetMetadata, UseGuards } from "@nestjs/common";
import { PermissionGuard, requiredPermissionKey } from "../guard/permission.guard";

export function RequirePermission(permission: string) {
  return applyDecorators(SetMetadata(requiredPermissionKey, permission), UseGuards(PermissionGuard));
}
