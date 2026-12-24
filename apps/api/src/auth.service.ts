import { Inject, Injectable } from '@nestjs/common';
import { LEVELS, localDate, type Level, type Me, type Module, type Role } from '@fm/domain';
import { jwtVerify, SignJWT } from 'jose';
import QRCode from 'qrcode';
import { audit } from './audit.js';
import { CONFIG, type Config } from './config.js';
import { contractInForce } from './contract.js';
import {
  decrypt, deriveKey, encrypt, hashPassword, hashToken, matchTotp, newToken, newTotpSecret, verifyPassword,
} from './crypto.js';
import { Clock, Db, isUniqueViolation, type Tx } from './db.js';
import type { Prisma, TokenPurpose } from './generated/client.js';
import { fail } from './http.js';
import { Mailer, type Mail } from './mail.js';
import { PlansService } from './plans.service.js';
import { VideoStore } from './video-store.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const ACCESS_TTL = 10 * MINUTE;
export const SESSION_TTL = 30 * DAY;
const TOKEN_TTL: Record<TokenPurpose, number> = { VERIFY: 2 * DAY, RESET: 60 * MINUTE, INVITE: 14 * DAY };
const MFA_ROLES: Role[] = ['ADMIN', 'SUPPORT'];
const MAX_MFA_ATTEMPTS = 5;

const sessionInclude = {
  user: { include: { roles: true, companyAdmin: { include: { company: { select: { id: true, name: true } } } } } },
} satisfies Prisma.SessionInclude;
type SessionRow = Prisma.SessionGetPayload<{ include: typeof sessionInclude }>;

export interface Auth {
  sessionId: string;
  userId: string;
  email: string;
  name: string | null;
  roles: Role[];
  company: { id: string; name: string } | null;
  mfa: Me['mfa'];
}

@Injectable()
export class AuthService {
  private readonly jwtKey: Buffer;
  private readonly totpKey: Buffer;

  constructor(
    private readonly db: Db,
    private readonly mailer: Mailer,
    private readonly clock: Clock,
    private readonly plans: PlansService,
    private readonly videos: VideoStore,
    @Inject(CONFIG) private readonly config: Config,
  ) {
    this.jwtKey = deriveKey(config.APP_SECRET, 'jwt');
    this.totpKey = deriveKey(config.APP_SECRET, 'totp');
  }

  // --- Registro y mails ---

  async register(input: { email: string; password: string; name: string }): Promise<void> {
    await this.limit(`register:${input.email}`, 5, 60 * MINUTE);
    const passwordHash = await hashPassword(input.password);
    const now = new Date();
    const data = { name: input.name, passwordHash, acceptedTermsAt: now, fitnessDeclaredAt: now };
    const mail = await this.db.$transaction(async (tx): Promise<Mail> => {
      const existing = await tx.user.findUnique({ where: { email: input.email } });
      // La respuesta es siempre la misma; solo el dueño del mail se entera de que ya tenía cuenta.
      if (existing?.emailVerifiedAt) {
        return {
          to: input.email, subject: 'Ya tenés una cuenta en FitnessMode',
          text: 'Alguien intentó registrarse con este mail, pero ya tenés una cuenta. Si fuiste vos, iniciá sesión.',
          link: { label: 'Iniciar sesión', url: `${this.config.WEB_URL}/login` },
        };
      }
      if (existing?.status === 'INVITED') return this.inviteMail(tx, existing, 'Tenés una invitación pendiente en FitnessMode.');
      if (existing) {
        await tx.user.update({ where: { id: existing.id }, data });
        return this.verifyMail(tx, existing);
      }
      const user = await tx.user.create({
        data: { ...data, email: input.email, status: 'PENDING_VERIFICATION', roles: { create: { role: 'STUDENT' } } },
      });
      return this.verifyMail(tx, user);
    }).catch((e: unknown) => {
      if (isUniqueViolation(e)) return null;
      throw e;
    });
    if (mail) await this.mailer.send(mail);
  }

  private async issueToken(tx: Tx, userId: string, purpose: TokenPurpose): Promise<string> {
    const token = newToken();
    await tx.emailToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } });
    await tx.emailToken.create({
      data: { userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TOKEN_TTL[purpose]) },
    });
    return token;
  }

  // El token va en el fragmento (#): no llega a los logs del servidor ni al Referer.
  private async verifyMail(tx: Tx, user: { id: string; email: string }): Promise<Mail> {
    const token = await this.issueToken(tx, user.id, 'VERIFY');
    return {
      to: user.email, subject: 'Confirmá tu mail', text: 'Confirmá tu mail para empezar a usar FitnessMode.',
      link: { label: 'Confirmar mail', url: `${this.config.WEB_URL}/verificar#${token}` },
    };
  }

  async inviteMail(tx: Tx, user: { id: string; email: string }, text: string): Promise<Mail> {
    const token = await this.issueToken(tx, user.id, 'INVITE');
    return {
      to: user.email, subject: 'Te invitaron a FitnessMode', text: `${text} Creá tu contraseña para entrar.`,
      link: { label: 'Activar mi cuenta', url: `${this.config.WEB_URL}/activar#${token}` },
    };
  }

  /**
   * Busca o crea a la persona invitada y le da el rol. Si la cuenta existía sin mail verificado se
   * descarta su contraseña: pudo haberla puesto alguien que no es dueño de ese mail.
   */
  async inviteUser(tx: Tx, email: string, role: Role, text: string): Promise<{ user: { id: string; email: string }; mail: Mail }> {
    const existing = await tx.user.findUnique({ where: { email } });
    // Una suspensión de FitnessMode no se levanta porque una empresa vuelva a invitar a la persona.
    if (existing && (existing.status === 'SUSPENDED' || existing.status === 'DISABLED')) {
      throw fail(409, 'ACCOUNT_DISABLED', 'No se puede habilitar ese mail. Escribinos para resolverlo.');
    }
    const ready = existing?.emailVerifiedAt != null;
    const user = existing
      ? ready ? existing : await tx.user.update({ where: { id: existing.id }, data: { status: 'INVITED', passwordHash: null } })
      : await tx.user.create({ data: { email, status: 'INVITED' } });
    await tx.userRole.upsert({ where: { userId_role: { userId: user.id, role } }, create: { userId: user.id, role }, update: {} });
    const mail = ready
      ? { to: email, subject: 'Tenés un acceso nuevo en FitnessMode', text: `${text} Entrá con tu cuenta de siempre.`, link: { label: 'Iniciar sesión', url: `${this.config.WEB_URL}/login` } }
      : await this.inviteMail(tx, user, text);
    return { user, mail };
  }

  async forgotPassword(email: string): Promise<void> {
    await this.limit(`forgot:${email}`, 5, 60 * MINUTE);
    const user = await this.db.user.findUnique({ where: { email } });
    if (!user?.emailVerifiedAt) return;
    const token = await this.db.$transaction((tx) => this.issueToken(tx, user.id, 'RESET'));
    await this.mailer.send({
      to: email, subject: 'Cambiá tu contraseña', text: 'Pediste cambiar tu contraseña. El enlace vence en una hora. Si no fuiste vos, ignorá este mail.',
      link: { label: 'Cambiar contraseña', url: `${this.config.WEB_URL}/restablecer#${token}` },
    });
  }

  private async findToken(token: string, purpose: TokenPurpose) {
    const row = await this.db.emailToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { include: { roles: true } } } });
    if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt < new Date()) throw this.badToken();
    return row;
  }

  private badToken = () => fail(400, 'BAD_TOKEN', 'El enlace venció o ya se usó. Pedí uno nuevo.');

  /** Marca el token como usado de forma atómica: dos pedidos a la vez no pueden gastarlo dos veces. */
  private async spendToken(tx: Tx, id: string) {
    const { count } = await tx.emailToken.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } });
    if (!count) throw this.badToken();
  }

  async verifyEmail(token: string): Promise<void> {
    const row = await this.findToken(token, 'VERIFY');
    await this.db.$transaction(async (tx) => {
      await this.spendToken(tx, row.id);
      await tx.user.updateMany({
        where: { id: row.userId, status: 'PENDING_VERIFICATION' },
        data: { status: 'ENABLED', emailVerifiedAt: new Date() },
      });
    });
  }

  async inviteInfo(token: string): Promise<{ email: string; needsFitness: boolean }> {
    const { user } = await this.findToken(token, 'INVITE');
    return { email: user.email, needsFitness: user.roles.some((r) => r.role === 'STUDENT') };
  }

  async activate(input: { token: string; name: string; password: string; fitness: boolean }): Promise<void> {
    const row = await this.findToken(input.token, 'INVITE');
    if (row.user.roles.some((r) => r.role === 'STUDENT') && !input.fitness) {
      throw fail(400, 'FITNESS_REQUIRED', 'Confirmá que estás en condiciones de hacer actividad física.');
    }
    const passwordHash = await hashPassword(input.password);
    const now = new Date();
    await this.db.$transaction(async (tx) => {
      await this.spendToken(tx, row.id);
      const { count } = await tx.user.updateMany({
        where: { id: row.userId, status: 'INVITED' },
        data: {
          name: input.name, passwordHash, status: 'ENABLED', emailVerifiedAt: now, acceptedTermsAt: now,
          fitnessDeclaredAt: input.fitness ? now : undefined,
        },
      });
      if (!count) throw this.badToken();
      await audit(tx, { actorId: row.userId, action: 'user.activated', entity: 'User', entityId: row.userId });
    });
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const row = await this.findToken(token, 'RESET');
    const passwordHash = await hashPassword(password);
    await this.db.$transaction(async (tx) => {
      await this.spendToken(tx, row.id);
      await tx.user.update({ where: { id: row.userId }, data: { passwordHash } });
      await this.revokeSessions(tx, row.userId);
      await audit(tx, { actorId: row.userId, action: 'user.password_reset', entity: 'User', entityId: row.userId });
    });
  }

  // --- Sesiones ---

  async login(email: string, password: string): Promise<{ refresh: string; auth: Auth }> {
    // Por mail, no por IP: detrás del proxy de Vercel la IP no es confiable.
    await this.limit(`login:${email}`, 20, 15 * MINUTE);
    const user = await this.db.user.findUnique({ where: { email } });
    if (!(await verifyPassword(password, user?.passwordHash ?? null)) || !user) {
      throw fail(401, 'BAD_CREDENTIALS', 'El mail o la contraseña no coinciden.');
    }
    if (user.status === 'PENDING_VERIFICATION') {
      await this.limit(`verify:${email}`, 5, 60 * MINUTE);
      await this.mailer.send(await this.db.$transaction((tx) => this.verifyMail(tx, user)));
      throw fail(403, 'EMAIL_NOT_VERIFIED', 'Falta confirmar tu mail. Te mandamos un enlace nuevo.');
    }
    if (user.status !== 'ENABLED') throw fail(403, 'ACCOUNT_DISABLED', 'Tu cuenta está suspendida. Escribinos para resolverlo.');
    const refresh = newToken();
    const session = await this.db.session.create({
      data: { userId: user.id, refreshHash: hashToken(refresh), expiresAt: new Date(Date.now() + SESSION_TTL) },
      include: sessionInclude,
    });
    await this.db.assignment.updateMany({
      where: { userId: user.id, endedAt: null, firstSignInAt: null }, data: { firstSignInAt: new Date() },
    });
    return { refresh, auth: this.toAuth(session) };
  }

  signAccess(sessionId: string): Promise<string> {
    return new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setJti(sessionId)
      .setExpirationTime(new Date(Date.now() + ACCESS_TTL)).sign(this.jwtKey);
  }

  /**
   * El JWT dura 10 minutos, pero la sesión se mira en la base en cada pedido: una baja tiene que
   * cortar el acceso al instante (RQ-10), no cuando venza el token.
   */
  async authenticate(access?: string, refresh?: string): Promise<{ auth: Auth; renewed: boolean } | null> {
    const sessionId = access && (await jwtVerify(access, this.jwtKey, { algorithms: ['HS256'] }).then((r) => r.payload.jti, () => undefined));
    const where = sessionId ? { id: sessionId } : refresh ? { refreshHash: hashToken(refresh) } : null;
    if (!where) return null;
    const s = await this.db.session.findUnique({ where, include: sessionInclude });
    if (!s || s.revokedAt || s.expiresAt < new Date() || s.user.status !== 'ENABLED') return null;
    return { auth: this.toAuth(s), renewed: !sessionId };
  }

  private toAuth(s: SessionRow): Auth {
    const roles = s.user.roles.map((r) => r.role);
    const needsMfa = roles.some((r) => MFA_ROLES.includes(r));
    return {
      sessionId: s.id, userId: s.userId, email: s.user.email, name: s.user.name, roles,
      company: s.user.companyAdmin?.company ?? null,
      mfa: !needsMfa || (s.mfaPassedAt && s.user.totpConfirmedAt) ? 'ok' : s.user.totpConfirmedAt ? 'verify' : 'setup',
    };
  }

  async logout(sessionId: string): Promise<void> {
    await this.db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeSessions(tx: Tx, userId: string): Promise<void> {
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async logoutEverywhere(userId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await this.revokeSessions(tx, userId);
      await audit(tx, { actorId: userId, action: 'user.logout_everywhere', entity: 'User', entityId: userId });
    });
  }

  // --- Segundo factor ---

  async mfaSetup(auth: Auth): Promise<{ secret: string; qr: string }> {
    const secret = newTotpSecret();
    const { count } = await this.db.user.updateMany({
      where: { id: auth.userId, totpConfirmedAt: null }, data: { totpSecret: encrypt(this.totpKey, secret) },
    });
    if (!count) throw fail(409, 'MFA_ALREADY_SET', 'Ya tenés configurado el doble factor.');
    const url = `otpauth://totp/FitnessMode:${encodeURIComponent(auth.email)}?secret=${secret}&issuer=FitnessMode`;
    return { secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) };
  }

  async mfaVerify(auth: Auth, code: string): Promise<void> {
    // Se suma el intento antes de mirar el código, para que pedidos en paralelo no esquiven el límite.
    const { mfaAttempts } = await this.db.session.update({ where: { id: auth.sessionId }, data: { mfaAttempts: { increment: 1 } } });
    if (mfaAttempts > MAX_MFA_ATTEMPTS) {
      await this.logout(auth.sessionId);
      throw fail(401, 'TOO_MANY_ATTEMPTS', 'Demasiados intentos. Iniciá sesión de nuevo.');
    }
    const user = await this.db.user.findUniqueOrThrow({ where: { id: auth.userId } });
    const step = user.totpSecret && matchTotp(decrypt(this.totpKey, user.totpSecret), code);
    if (!step) throw fail(400, 'BAD_CODE', 'El código no es correcto. Probá con el siguiente.');
    await this.db.$transaction(async (tx) => {
      // Cada código sirve una sola vez.
      const { count } = await tx.user.updateMany({
        where: { id: user.id, totpLastStep: { lt: step } },
        data: { totpLastStep: step, totpConfirmedAt: user.totpConfirmedAt ?? new Date() },
      });
      if (!count) throw fail(400, 'BAD_CODE', 'Ese código ya se usó. Esperá al siguiente.');
      await tx.session.update({ where: { id: auth.sessionId }, data: { mfaPassedAt: new Date(), mfaAttempts: 0 } });
      if (!user.totpConfirmedAt) await audit(tx, { actorId: user.id, action: 'user.mfa_enabled', entity: 'User', entityId: user.id });
    });
  }

  // --- Permisos y perfil ---

  async permissions(roles: Role[]): Promise<Partial<Record<Module, Level>>> {
    const rows = await this.db.rolePermission.findMany({ where: { role: { in: roles } } });
    const result: Partial<Record<Module, Level>> = {};
    for (const { module, level } of rows as { module: Module; level: Level }[]) {
      if (LEVELS.indexOf(level) > LEVELS.indexOf(result[module] ?? 'NONE')) result[module] = level;
    }
    return result;
  }

  async me(auth: Auth): Promise<Me> {
    const [permissions, assignment, plans] = await Promise.all([
      auth.mfa === 'ok' ? this.permissions(auth.roles) : {},
      this.db.assignment.findFirst({ where: { userId: auth.userId, endedAt: null }, include: { company: { include: { contract: true } } } }),
      this.plans.plansOf(auth.userId, true),
    ]);
    const contract = assignment?.company.contract;
    const byCompany = !!contract && contractInForce(contract, localDate(this.clock.now(), this.config.TIME_ZONE));
    const live = plans.filter((p) => p.state === 'ACTIVE');
    const own = live.find((p) => p.base) ?? live[0];
    return {
      id: auth.userId, email: auth.email, name: auth.name, roles: auth.roles, companyAdminOf: auth.company, permissions, mfa: auth.mfa,
      access: { active: byCompany || !!own, companyName: assignment?.company.name ?? null, planName: byCompany ? contract.planName : own?.name ?? null },
      plans, timeZone: this.config.TIME_ZONE, live: !!(this.config.LIVEKIT_URL && this.config.LIVEKIT_API_KEY && this.config.LIVEKIT_API_SECRET), videos: this.videos.enabled,
    };
  }

  /** Contador en la base: en Vercel hay varias instancias y la memoria no se comparte. */
  async limit(key: string, max: number, windowMs: number): Promise<void> {
    const id = hashToken(key);
    const expiresAt = new Date(Date.now() + windowMs);
    const [row] = await this.db.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimit" ("key", "count", "expiresAt") VALUES (${id}, 1, ${expiresAt})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimit"."expiresAt" < now() THEN 1 ELSE "RateLimit"."count" + 1 END,
        "expiresAt" = CASE WHEN "RateLimit"."expiresAt" < now() THEN ${expiresAt} ELSE "RateLimit"."expiresAt" END
      RETURNING "count"`;
    if (row!.count > max) throw fail(429, 'RATE_LIMIT', 'Demasiados intentos. Probá de nuevo más tarde.');
  }
}
