import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { checkMutation, Unauthorized } from "../common/http.ts";
import type { AuthenticatedRequest } from "./actor.ts";
import { AuthService } from "./auth.service.ts";

@Injectable()
export class ActorGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const actor = await this.auth.authenticate(request);
    if (!actor) throw new Unauthorized(this.auth.demoAvailable(request));
    if (request.method !== "GET" && request.method !== "HEAD") checkMutation(request);
    request.actor = actor;
    return true;
  }
}
