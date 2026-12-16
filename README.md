# FitnessMode

Clases de fitness online. PWA en Next.js, API en NestJS y PostgreSQL.
Requerimientos en [HANDOFF.md](HANDOFF.md), plan en [PLAN.md](PLAN.md).

## Empezar

Necesitás Node 24 y pnpm 12.

```
pnpm install
pnpm dev
```

La primera vez crea `.env`, la base local y datos de ejemplo.

| Dirección | Qué es |
|---|---|
| http://localhost:3000 | Portales y PWA |
| http://localhost:3000/dev/correo | Mails que manda el sistema en desarrollo |
| http://localhost:4000/api/docs | Documentación de la API |

Los usuarios de prueba están en `.env` (`SEED_*`): Leandro, que configura el doble factor al entrar, la administradora de Empresa Andes, alumnos como `ana@mail.test` y los profesores `carolina@profes.test` y `martin@profes.test`. Todos usan la misma contraseña. Los precios de ejemplo son inventados. Para empezar de cero, borrá `.data/`.

## Estructura

| Carpeta | Contenido |
|---|---|
| `packages/domain` | Reglas puras (licencias, planes, agenda, período, CSV) y tipos compartidos |
| `apps/api` | API: acceso, permisos, auditoría, empresas, usuarios, paquetes, pagos, contactos, agenda, profesores y reservas |
| `apps/web` | PWA: `/admin`, `/empresa`, `/profesor`, `/inicio`, `/agenda` y acceso |

## Comandos

```
pnpm test                                   # reglas + API contra un PostgreSQL real
pnpm typecheck
pnpm build
pnpm -F @fm/api admin invite-admin <mail>   # primer administrador
pnpm -F @fm/api admin reset-2fa <mail>      # si perdió el teléfono
```

`admin` usa lo compilado en `dist/`: corré `pnpm build` antes. En PowerShell, poné `@fm/api` entre comillas.

## Reglas de licencias configurables

| Variable | Valores |
|---|---|
| `LICENSE_PERIOD` | `calendar_month` (actual), `billing_cycle`, `rolling_30_days` |
| `LICENSE_COUNT_NEVER_SIGNED_IN` | `true` (RQ-13 literal) o `false` |
