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
