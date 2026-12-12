import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import type { Request } from "express";
import { checkMutation } from "../common/http.ts";
import { AuthService } from "./auth.service.ts";

@Injectable()
export class DemoGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.auth.demoAvailable(request)) throw new ApiError(404, "not_found");
    checkMutation(request);
    return true;
  }
}
