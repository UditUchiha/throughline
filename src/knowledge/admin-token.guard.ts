import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { AppConfigService } from '../config/app-config.service';

/**
 * `Authorization: Bearer <ADMIN_TOKEN>` on operator-only routes. Fails closed:
 * with no token configured the route is refused for everyone.
 */
@Injectable()
export class AdminTokenGuard implements CanActivate {
  constructor(private readonly config: AppConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.adminToken;
    if (!expected) throw new ForbiddenException('Disabled: ADMIN_TOKEN is not set on this server');

    const header = context.switchToHttp().getRequest<Request>().headers.authorization;
    const presented = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!tokensMatch(presented, expected)) throw new UnauthorizedException();
    return true;
  }
}

// Hashed first so both buffers are the same length — `timingSafeEqual` throws
// otherwise, and a length check before it would leak the token's length.
function tokensMatch(presented: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(presented), digest(expected));
}
