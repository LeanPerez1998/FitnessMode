import { Injectable } from '@nestjs/common';
import {
  isEmail, normalizeEmail, CSV_NAME, CSV_PHONE, csvColumn, parseCsv, plain, phoneKey, type ContactDetailDto, type ContactDto, type ContactImportDto, type ContactsDto, type ContactSource, type ContactStage,
} from '@fm/domain';
import { audit } from './audit.js';
import { AuthService } from './auth.service.js';
import { asDate, dateOnly } from './contract.js';
import { Db, type Tx } from './db.js';
import type { Contact, NoteKind } from './generated/client.js';
import { fail, rejection } from './http.js';
import { Mailer } from './mail.js';
import { noteDto, noteInclude, student } from './users.service.js';

export interface ContactInput {
  name: string;
  email: string | null;
  phone: string | null;
  companyName: string | null;
  isCompany: boolean;
  source: ContactSource;
  interest: string | null;
  nextAction: string | null;
  nextActionOn: string | null;
}

const LIMIT = 500;
const SOURCES: Record<string, ContactSource> = {
  instagram: 'INSTAGRAM', whatsapp: 'WHATSAPP', web: 'WEB', referido: 'REFERRAL', evento: 'EVENT', otro: 'OTHER',
};

const dto = (c: Contact): ContactDto => ({
  id: c.id, name: c.name, email: c.email, phone: c.phone, companyName: c.companyName, isCompany: c.isCompany, source: c.source, interest: c.interest, stage: c.stage,
  nextAction: c.nextAction, nextActionOn: c.nextActionOn && dateOnly(c.nextActionOn), createdAt: c.createdAt.toISOString(), userId: c.userId, companyId: c.companyId,
});

@Injectable()
export class ContactsService {
  constructor(private readonly db: Db, private readonly auth: AuthService, private readonly mailer: Mailer) {}

  async list({ q, source, companies }: { q?: string; source?: ContactSource; companies?: boolean }): Promise<ContactsDto> {
    const contains = { contains: q, mode: 'insensitive' as const };
    const where = {
      source, isCompany: companies || undefined,
      OR: q ? [{ name: contains }, { email: contains }, { phone: contains }, { companyName: contains }] : undefined,
    };
    const [rows, total] = await Promise.all([
      this.db.contact.findMany({ where, orderBy: [{ nextActionOn: { sort: 'asc', nulls: 'last' } }, { id: 'desc' }], take: LIMIT }),
      this.db.contact.count({ where }),
    ]);
    return { items: rows.map(dto), total };
  }

  private async find(tx: Tx, id: string): Promise<Contact> {
    const c = await tx.contact.findUnique({ where: { id } });
    if (!c) throw fail(404, 'NOT_FOUND', 'No encontramos ese contacto.');
    return c;
  }

  async get(id: string): Promise<ContactDetailDto> {
    const c = await this.find(this.db, id);
    const notes = await this.db.note.findMany({ where: { contactId: id }, include: noteInclude, orderBy: { id: 'desc' } });
    return { ...dto(c), notes: notes.map(noteDto) };
  }

  /** RF-89. Se puede guardar igual con `force`: dos personas pueden compartir un teléfono. */
  private async checkDuplicate(tx: Tx, input: ContactInput, exceptId?: string) {
    const key = input.phone && phoneKey(input.phone);
    const or = [...(input.email ? [{ email: input.email }] : []), ...(key ? [{ phoneKey: key }] : [])];
    if (!or.length) return;
    const same = await tx.contact.findFirst({ where: { OR: or, id: { not: exceptId } } });
    if (same) throw fail(409, 'DUPLICATE', `Ya existe el contacto ${same.name} con ese ${same.email && same.email === input.email ? 'mail' : 'teléfono'}.`, { id: same.id });
    const user = input.email && !exceptId ? await tx.user.findUnique({ where: { email: input.email } }) : null;
    if (user) throw fail(409, 'DUPLICATE', 'Ese mail ya es de un usuario.');
  }

  private data = ({ nextActionOn, ...input }: ContactInput) =>
    ({ ...input, phoneKey: input.phone && phoneKey(input.phone), nextActionOn: nextActionOn ? asDate(nextActionOn) : null });

  async create(input: ContactInput, force: boolean, actorId: string): Promise<{ id: string }> {
    return this.db.$transaction(async (tx) => {
      if (!force) await this.checkDuplicate(tx, input);
      const c = await tx.contact.create({ data: this.data(input) });
      await audit(tx, { actorId, action: 'contact.created', entity: 'Contact', entityId: c.id, after: { name: c.name, email: c.email, contactSource: c.source } });
      return { id: c.id };
    });
  }

  async update(id: string, input: ContactInput, force: boolean, actorId: string): Promise<void> {
    const facts = (c: { name: string; email: string | null; phone: string | null; interest: string | null; nextAction: string | null }) =>
      ({ name: c.name, email: c.email, phone: c.phone, interest: c.interest, nextAction: c.nextAction });
    await this.db.$transaction(async (tx) => {
      const before = await this.find(tx, id);
      if (!force && (before.email !== input.email || before.phone !== input.phone)) await this.checkDuplicate(tx, input, id);
      await tx.contact.update({ where: { id }, data: this.data(input) });
      await audit(tx, { actorId, action: 'contact.updated', entity: 'Contact', entityId: id, before: facts(before), after: facts(input) });
    });
  }

  async move(id: string, stage: Exclude<ContactStage, 'CUSTOMER'>, reason: string | null, actorId: string): Promise<void> {
    if (stage === 'LOST' && !reason) throw fail(400, 'INVALID', 'Escribí el motivo', { fields: { reason: 'Escribí el motivo' } });
    await this.db.$transaction(async (tx) => {
      const c = await this.find(tx, id);
      const { count } = await tx.contact.updateMany({ where: { id, stage: { not: 'CUSTOMER' } }, data: { stage } });
      if (!count) throw fail(409, 'CONVERTED', 'Ya es cliente: no se puede mover de etapa.');
      await audit(tx, { actorId, action: 'contact.moved', entity: 'Contact', entityId: id, before: { stage: c.stage }, after: { name: c.name, stage }, reason: reason ?? undefined });
    });
  }

  async addNote(id: string, kind: NoteKind, body: string, actorId: string): Promise<void> {
    await this.find(this.db, id);
    await this.db.note.create({ data: { contactId: id, kind, body, authorId: actorId } });
  }

  /** RF-88 para personas. Las empresas se convierten al crear su cuenta, que pide contrato y licencias. */
  async convert(id: string, actorId: string): Promise<{ userId: string; emailSent: boolean }> {
    const { userId, mail } = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Contact" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const c = await this.find(tx, id);
      if (c.stage === 'CUSTOMER') throw fail(409, 'CONVERTED', 'Ya es cliente.');
      if (!c.email) throw fail(409, 'EMAIL_REQUIRED', 'Agregale un mail para poder invitarlo.');
      const existing = await tx.user.findFirst({ where: { email: c.email, ...student } });
      const invited = existing ? null : await this.auth.inviteUser(tx, c.email, 'STUDENT', 'Te habilitaron para entrenar en FitnessMode.');
      const userId = existing?.id ?? invited!.user.id;
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      await tx.user.update({ where: { id: userId }, data: { name: user.name ?? c.name, phone: user.phone ?? c.phone } });
      await tx.contact.update({ where: { id }, data: { userId, stage: 'CUSTOMER', nextAction: null, nextActionOn: null } });
      await audit(tx, { actorId, action: 'contact.converted', entity: 'Contact', entityId: id, before: { stage: c.stage }, after: { name: c.name, email: c.email } });
      return { userId, mail: invited?.mail };
    });
    return { userId, emailSent: mail ? await this.mailer.send(mail) : true };
  }

  async importCsv(csv: string, actorId: string): Promise<ContactImportDto> {
    const [head = [], ...rows] = parseCsv(csv);
    const at = (...names: string[]) => csvColumn(head, ...names);
    const col = {
      name: at(...CSV_NAME), email: at('mail', 'email', 'e-mail', 'correo'), phone: at(...CSV_PHONE),
      company: at('empresa', 'company'), source: at('origen', 'source'), interest: at('interes', 'interest'),
    };
    if (col.name < 0) throw fail(400, 'NO_HEADER', 'La primera fila tiene que tener los títulos. Falta la columna "nombre".');
    if (rows.length > LIMIT) throw fail(400, 'TOO_MANY', `El archivo tiene ${rows.length} contactos. Subí hasta ${LIMIT} por vez.`);
    const result: ContactImportDto = { added: 0, rejected: [] };
    for (const [i, row] of rows.entries()) {
      const get = (c: number) => (c >= 0 && row[c]?.slice(0, 200)) || null;
      const line = i + 2;
      const name = get(col.name);
      const rawEmail = get(col.email);
      const email = rawEmail && normalizeEmail(rawEmail);
      if (!name || (email && !isEmail(email))) {
        result.rejected.push({ line, reason: name ? `${email} no es un mail válido.` : 'Falta el nombre.' });
        continue;
      }
      try {
        await this.create({
          name, email, phone: get(col.phone), companyName: get(col.company), isCompany: false, interest: get(col.interest),
          source: SOURCES[plain(get(col.source) ?? '')] ?? 'OTHER', nextAction: null, nextActionOn: null,
        }, false, actorId);
        result.added++;
      } catch (e) {
        result.rejected.push({ line, reason: rejection(e) });
      }
    }
    return result;
  }
}
