import { isEmail, normalizeEmail } from '@fm/domain';
import { z } from 'zod';

/** Campos que se repiten en los formularios. Los mensajes se muestran tal cual al usuario. */
export const email = z.string('Escribí un mail').transform(normalizeEmail).refine(isEmail, 'Revisá el mail: no parece válido');
export const text = (max = 200) => z.string('Completá este dato').trim().min(1, 'Completá este dato').max(max, `Hasta ${max} caracteres`);
export const optional = (max = 200) => z.string().trim().max(max, `Hasta ${max} caracteres`).nullish().transform((v) => v || null);
export const day = z.iso.date('Elegí una fecha');
export const reason = z.string('Escribí el motivo').trim().min(3, 'Escribí el motivo').max(500, 'Hasta 500 caracteres');
export const amount = z.string('Escribí un monto válido').regex(/^\d{1,9}(\.\d{1,2})?$/, 'Escribí un monto válido');
export const phone = optional(40).refine((v) => v === null || v.replace(/\D/g, '').length >= 6, 'Escribí un teléfono válido');
export const csv = z.object({ csv: z.string().min(1, 'El archivo está vacío').max(500_000, 'El archivo es demasiado grande') });
export const page = z.coerce.number().int().min(0).max(10_000).default(0);
export const search = z.string().trim().max(100).optional().transform((v) => v || undefined);
