import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import type { AuthTokenPayload } from './auth.types.js';

const SESSION_COOKIE = 'autoserv_session';

type AuthRequest = Request & { authUser?: AuthTokenPayload };

function isAuthTokenPayload(value: unknown): value is AuthTokenPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const payload = value as Record<string, unknown>;
  const roles: string[] = Object.values(UserRole);

  return (
    typeof payload.sub === 'string' &&
    typeof payload.email === 'string' &&
    typeof payload.role === 'string' &&
    roles.includes(payload.role)
  );
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const token: unknown = request.cookies?.[SESSION_COOKIE];

    if (typeof token !== 'string') {
      throw new UnauthorizedException('Inicia sesión para continuar.');
    }

    let payload: unknown;
    try {
      payload = await this.jwtService.verifyAsync(token);
    } catch (error) {
      if (
        error instanceof Error &&
        ['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(
          error.name,
        )
      ) {
        throw new UnauthorizedException('La sesión no es válida o expiró.');
      }

      throw error;
    }

    if (!isAuthTokenPayload(payload)) {
      throw new UnauthorizedException('La sesión no es válida.');
    }

    request.authUser = payload;
    return true;
  }
}
