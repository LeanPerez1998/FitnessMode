import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { isEmail, normalizeEmail, type Me } from '@fm/domain';
import type { Response } from 'express';
import { z } from 'zod';
import { AllowPendingMfa, Cookies, CurrentAuth, Public } from './auth.guard.js';
import { AuthService, type Auth } from './auth.service.js';
import { Accepts, ZodPipe } from './http.js';

export const email = z.string('Escribí un mail').transform(normalizeEmail).refine(isEmail, 'Revisá el mail: no parece válido');
const password = z.string('Escribí una contraseña').min(10, 'La contraseña necesita al menos 10 caracteres').max(200);
const name = z.string('Escribí tu nombre').trim().min(1, 'Escribí tu nombre').max(120);
const token = z.string().min(1).max(200);
const terms = z.literal(true, 'Tenés que aceptar los términos');

const Register = z.object({ email, password, name, terms, fitness: z.literal(true, 'Confirmá que estás en condiciones de hacer actividad física') });
const Login = z.object({ email, password: z.string('Escribí tu contraseña').min(1, 'Escribí tu contraseña').max(200) });
const Email = z.object({ email });
const Token = z.object({ token });
const Activate = z.object({ token, name, password, terms, fitness: z.boolean().default(false) });
const Reset = z.object({ token, password });
const Code = z.object({ code: z.string().regex(/^\d{6}$/, 'El código tiene 6 números') });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly cookies: Cookies) {}

  @Public() @Post('register') @HttpCode(204) @Accepts(Register)
  register(@Body(new ZodPipe(Register)) body: z.output<typeof Register>) {
    return this.auth.register(body);
  }

  @Public() @Post('verify-email') @HttpCode(204) @Accepts(Token)
  verify(@Body(new ZodPipe(Token)) body: z.output<typeof Token>) {
    return this.auth.verifyEmail(body.token);
  }

  @Public() @Post('forgot-password') @HttpCode(204) @Accepts(Email)
  forgot(@Body(new ZodPipe(Email)) body: z.output<typeof Email>) {
    return this.auth.forgotPassword(body.email);
  }

  @Public() @Post('reset-password') @HttpCode(204) @Accepts(Reset)
  reset(@Body(new ZodPipe(Reset)) body: z.output<typeof Reset>) {
    return this.auth.resetPassword(body.token, body.password);
  }

  @Public() @Post('invite-info') @HttpCode(200) @Accepts(Token)
  inviteInfo(@Body(new ZodPipe(Token)) body: z.output<typeof Token>) {
    return this.auth.inviteInfo(body.token);
  }

  @Public() @Post('activate') @HttpCode(204) @Accepts(Activate)
  activate(@Body(new ZodPipe(Activate)) body: z.output<typeof Activate>) {
    return this.auth.activate(body);
  }

  @Public() @Post('login') @HttpCode(200) @Accepts(Login)
  async login(@Body(new ZodPipe(Login)) body: z.output<typeof Login>, @Res({ passthrough: true }) res: Response): Promise<Me> {
    const { refresh, auth } = await this.auth.login(body.email, body.password);
    this.cookies.refresh(res, refresh);
    this.cookies.access(res, await this.auth.signAccess(auth.sessionId));
    return this.auth.me(auth);
  }

  @AllowPendingMfa() @Get('me')
  me(@CurrentAuth() auth: Auth): Promise<Me> {
    return this.auth.me(auth);
  }

  @AllowPendingMfa() @Post('mfa/setup') @HttpCode(200)
  mfaSetup(@CurrentAuth() auth: Auth) {
    return this.auth.mfaSetup(auth);
  }

  @AllowPendingMfa() @Post('mfa/verify') @HttpCode(204) @Accepts(Code)
  mfaVerify(@CurrentAuth() auth: Auth, @Body(new ZodPipe(Code)) body: z.output<typeof Code>) {
    return this.auth.mfaVerify(auth, body.code);
  }

  @AllowPendingMfa() @Post('logout') @HttpCode(204)
  async logout(@CurrentAuth() auth: Auth, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(auth.sessionId);
    this.cookies.clear(res);
  }

  @AllowPendingMfa() @Post('logout-all') @HttpCode(204)
  async logoutAll(@CurrentAuth() auth: Auth, @Res({ passthrough: true }) res: Response) {
    await this.auth.logoutEverywhere(auth.userId);
    this.cookies.clear(res);
  }
}
