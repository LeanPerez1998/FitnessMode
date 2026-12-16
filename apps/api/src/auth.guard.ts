import {
  createParamDecorator, Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LEVELS, type Level, type Module, type Role } from '@fz/domain';
import type { CookieOptions, Request, Response } from 'express';
import { ACCESS_TTL, AuthService, SESSION_TTL, type Auth } from './auth.service.js';
import { CONFIG, type Config } from './config.js';
import { fail } from './http.js';

export const Public = () => SetMetadata('public', true);
export const AllowPendingMfa = () => SetMetadata('pendingMfa', true);
export const RequireRole = (role: Role) => SetMetadata('role', role);
export const RequirePermission = (module: Module, level: Level) => SetMetadata('permission', { module, level });

type AuthedRequest = Request & { auth: Auth };
export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().auth);

@Injectable()
export class Cookies {
  private readonly base: CookieOptions;
  constructor(@Inject(CONFIG) config: Config) {
    this.base = { httpOnly: true, sameSite: 'lax', path: '/', secure: config.WEB_URL.startsWith('https:') };
  }
  access(res: Response, jwt: string) {
    res.cookie('fz_access', jwt, { ...this.base, maxAge: ACCESS_TTL });
  }
  refresh(res: Response, token: string) {
    res.cookie('fz_session', token, { ...this.base, maxAge: SESSION_TTL });
  }
  clear(res: Response) {
    res.clearCookie('fz_access', this.base);
    res.clearCookie('fz_session', this.base);
  }
}

/** Global: toda ruta pide sesión salvo que diga @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly cookies: Cookies,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T | undefined>(key, [ctx.getHandler(), ctx.getClass()]);
    if (meta<boolean>('public')) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const bearer = req.headers.authorization?.replace(/^Bearer /, '');
    const jar = req.cookies as Record<string, string | undefined>;
    const result = await this.auth.authenticate(bearer ?? jar.fz_access, jar.fz_session);
    if (!result) throw fail(401, 'UNAUTHENTICATED', 'Iniciá sesión para continuar.');
    if (result.renewed) this.cookies.access(res, await this.auth.signAccess(result.auth.sessionId));
    req.auth = result.auth;

    if (result.auth.mfa !== 'ok' && !meta<boolean>('pendingMfa')) throw fail(403, 'MFA_REQUIRED', 'Falta el segundo factor.');
    const role = meta<Role>('role');
    if (role && !result.auth.roles.includes(role)) throw this.forbidden();
    const need = meta<{ module: Module; level: Level }>('permission');
    if (need) {
      const have = (await this.auth.permissions(result.auth.roles))[need.module] ?? 'NONE';
      if (LEVELS.indexOf(have) < LEVELS.indexOf(need.level)) throw this.forbidden();
    }
    return true;
  }

  private forbidden = () => fail(403, 'FORBIDDEN', 'No tenés permiso para hacer esto.');
}
