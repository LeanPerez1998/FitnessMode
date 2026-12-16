import { Inject, Injectable, Logger } from '@nestjs/common';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { CONFIG, type Config } from './config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  link?: { label: string; url: string };
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function html(m: Mail): string {
  const button = m.link
    ? `<p><a href="${escape(m.link.url)}" style="display:inline-block;padding:12px 24px;border-radius:22px;background:#1F1F1F;color:#fff;text-decoration:none;font-weight:600">${escape(m.link.label)}</a></p><p style="font-size:13px;color:#5F6368">Si el botón no funciona, copiá este enlace:<br>${escape(m.link.url)}</p>`
    : '';
  return `<div style="font-family:Inter,system-ui,sans-serif;font-size:16px;color:#1F1F1F;max-width:520px"><p>${escape(m.text)}</p>${button}<p style="color:#5F6368">FitnessMode</p></div>`;
}

@Injectable()
export class Mailer {
  private readonly log = new Logger('Mail');
  private readonly devFile = resolve(import.meta.dirname, '../../../.data/correo.jsonl');
  /** Lo que se mandó en las pruebas. */
  readonly sent: Mail[] = [];

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** No lanza: el cambio ya está guardado y el mail se puede reenviar. Devuelve si salió. */
  async send(...mails: Mail[]): Promise<boolean> {
    if (!mails.length) return true;
    try {
      if (this.config.NODE_ENV === 'test') {
        this.sent.push(...mails);
      } else if (this.config.RESEND_API_KEY && this.config.MAIL_FROM) {
        await this.resend(mails);
      } else if (this.config.NODE_ENV === 'development') {
        await mkdir(dirname(this.devFile), { recursive: true });
        await appendFile(this.devFile, mails.map((m) => JSON.stringify({ ...m, at: new Date() }) + '\n').join(''));
      } else {
        throw new Error('Falta configurar RESEND_API_KEY y MAIL_FROM');
      }
      return true;
    } catch (e) {
      this.log.error(`No se pudieron enviar ${mails.length} mails: ${(e as Error).message}`);
      return false;
    }
  }

  private async resend(mails: Mail[]) {
    for (let i = 0; i < mails.length; i += 100) {
      const res = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: { authorization: `Bearer ${this.config.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify(mails.slice(i, i + 100).map((m) => ({
          from: this.config.MAIL_FROM, to: [m.to], subject: m.subject,
          text: m.link ? `${m.text}\n\n${m.link.url}` : m.text, html: html(m),
        }))),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Resend respondió ${res.status}`);
    }
  }

  async devInbox(): Promise<unknown[]> {
    const raw = await readFile(this.devFile, 'utf8').catch(() => '');
    return raw.split('\n').filter(Boolean).slice(-100).reverse().map((l) => JSON.parse(l) as unknown);
  }
}
