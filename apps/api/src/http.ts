import { applyDecorators, HttpException, type PipeTransform } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import { z } from 'zod';

/** Error con código estable para el cliente y mensaje en español para mostrar. */
export const fail = (status: number, code: string, message: string, extra: object = {}) =>
  new HttpException({ code, message, ...extra }, status);

export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}
  transform(value: unknown) {
    const r = this.schema.safeParse(value);
    if (r.success) return r.data;
    throw fail(400, 'INVALID', r.error.issues[0]?.message ?? 'Datos inválidos', {
      fields: Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message])),
    });
  }
}

/** Documenta el cuerpo en OpenAPI a partir del mismo esquema que lo valida. */
export const Accepts = (schema: z.ZodType) =>
  applyDecorators(ApiBody({ schema: z.toJSONSchema(schema, { io: 'input', target: 'openapi-3.0', unrepresentable: 'any' }) as never }));

/** En acciones sobre muchas filas, un rechazo se informa y se sigue; un error inesperado corta. */
export function rejection(e: unknown): string {
  if (e instanceof HttpException) return (e.getResponse() as { message: string }).message;
  throw e;
}
