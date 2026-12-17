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

Para las clases en vivo, corré `pnpm livekit` una vez: descarga el servidor de video a `.tools/` y comprueba su huella. Sin él, todo lo demás funciona igual y las pruebas de video se saltean. Para usar LiveKit Cloud, cargá las tres variables `LIVEKIT_*` de `.env.example`.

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
| `apps/api` | API: acceso, permisos, auditoría, empresas, usuarios, paquetes, pagos, contactos, agenda, profesores, reservas y clases en vivo |
| `apps/web` | PWA: `/admin`, `/empresa`, `/profesor`, `/inicio`, `/agenda`, `/en-vivo` y acceso |

## Comandos

```
pnpm test                                   # reglas + API contra PostgreSQL y LiveKit reales
pnpm livekit                                # descarga el servidor de video local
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
