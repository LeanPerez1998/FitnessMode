const EMAIL = /^[^\s@,;"<>]+@[^\s@,;"<>]+\.[^\s@,;"<>]+$/;

export const normalizeEmail = (raw: string) => raw.trim().toLowerCase();
export const isEmail = (value: string) => value.length <= 254 && EMAIL.test(value);

export interface CsvEmails {
  emails: string[];
  invalid: { line: number; value: string }[];
}

/**
 * Saca un mail por fila. Acepta coma, punto y coma (Excel en español) o tabulador,
 * con o sin encabezado, y descarta repetidos.
 */
export function parseEmailsCsv(text: string): CsvEmails {
  const emails = new Set<string>();
  const invalid: CsvEmails['invalid'] = [];
  text.replace(/^﻿/, '').split(/\r\n|\n|\r/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = line.split(/[,;\t]/).map((c) => normalizeEmail(c.trim().replace(/^"|"$/g, '')));
    const email = cells.find(isEmail);
    if (email) emails.add(email);
    else if (i > 0 || line.includes('@')) invalid.push({ line: i + 1, value: line.trim().slice(0, 120) });
  });
  return { emails: [...emails], invalid };
}

/** Filas de un CSV con comillas. El separador se deduce del encabezado: Excel en español usa punto y coma. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const head = src.split(/\r|\n/, 1)[0]!;
  const sep = [';', '\t', ','].find((s) => head.includes(s)) ?? ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ''; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (c === sep) endCell();
    else if (c === '\n' || c === '\r') endRow();
    else cell += c;
  }
  endRow();
  return rows;
}

/** Sin tildes ni mayúsculas, para comparar lo que la gente escribe. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

/** Posición de una columna por cualquiera de sus nombres, o -1. */
export const csvColumn = (head: string[], ...names: string[]) => head.findIndex((h) => names.includes(plain(h)));
export const CSV_PHONE = ['telefono', 'celular', 'phone'];
export const CSV_NAME = ['nombre', 'name'];

/** CSV que Excel en español abre bien. El apóstrofo evita que un dato se ejecute como fórmula. */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    const s = v === null ? '' : typeof v === 'number' ? String(v) : v.replace(/^(?=[=+\-@\t\r])/, "'");
    return /[";\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}
