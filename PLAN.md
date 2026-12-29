# FitnessMode: plan de desarrollo

Versión 0.11 · 28/12/2026 · Stack aprobado por Jorge. Entregas 0 a 3 construidas y desplegadas en Vercel con la base en Supabase, como entorno de pruebas. Entrega 4A construida y probada en local; en línea queda apagada hasta cargar las claves de LiveKit Cloud. Primera parte de la entrega 6 (videos, programas y series) publicada pero apagada en línea; la conexión con Mux está publicada y se enciende al cargar sus claves de producción

El producto se llama **FitnessMode** (corregido por Jorge el 16/12/2026). El paquete original y sus mockups en `fitnesszone-handoff/` conservan el nombre anterior.

Se basa en `HANDOFF.md` y en los 15 mockups de `fitnesszone-handoff/mockups/`. Lo marcado como **Propuesta** es una recomendación, no una decisión tomada. No hay fechas: el tamaño de cada entrega es relativo (S, M, L, XL).

## 1. Resumen

- **Empezar por las licencias del plan Empresarial.** Es la regla mejor definida, trae casos de prueba y no depende de video, pasarela ni tiendas.
- **Seguir con el portal de Leandro** (usuarios, servicios y paquetes, pago manual). Con eso ya se puede habilitar gente sin pasarela.
- **Después, el MVP del alumno:** reservar y entrenar en vivo con un grupo piloto, que es lo que el roadmap quiere validar.
- **Se empieza como PWA** (decisión de Jorge, 16/12/2026): una web que se instala en el teléfono. Si tiene buena recepción, se pasa a app móvil. Así el piloto no depende de las tiendas, y las reglas de cobro de la sección 3 recién aplican al pasar a app móvil.

## 2. Stack (aprobado)

TypeScript en todo el proyecto, para compartir tipos y reglas entre backend y web.

| Capa | Propuesta | Motivo |
|---|---|---|
| Repositorio | Monorepo con pnpm | Un solo lugar para API, web, app y reglas |
| Backend | NestJS, API REST con OpenAPI | Módulos, roles y permisos bien separados |
| Base de datos | PostgreSQL con Prisma | Transacciones y bloqueos para licencias, cupos y créditos |
| App del alumno y portales | Una sola PWA en Next.js con áreas por rol | Se instala en el teléfono; comparte login, componentes y despliegue |
| App móvil, más adelante | React Native con Expo, sobre la misma API | Solo si la PWA funciona bien |
| Tareas programadas | Vercel Cron o pg_cron de Supabase | En Vercel no hay procesos permanentes; se elige en la entrega 4B, con los recordatorios |
| En vivo | LiveKit | Validar con una prueba de 100 alumnos antes de comprometerse |
| On-demand | Mux | Elegido por Jorge el 28/12/2026. Costos en la entrega 6 |
| Pagos web | Mercado Pago o dLocal | Depende del mercado objetivo |
| Hosting, más adelante | Vercel (web y API), Supabase (PostgreSQL) y GitHub (código) | Hecho: repo público `LeanPerez1998/FitnessMode`, equipo `fitness-mode` en Vercel (proyectos `fitnessmode-web` y `fitnessmode-api`) y proyecto FitnessMode en Supabase. El plan gratuito de Vercel es para uso no comercial: verificar antes del lanzamiento |

Video, pagos, email y push van detrás de interfaces propias, con una versión simulada para desarrollo. Así se avanza sin contratar proveedores.

**Desarrollo:** `pnpm dev` levanta todo, con un PostgreSQL local propio. No hace falta Docker ni instalar una base.

**Límites de la PWA:** en iPhone los avisos push solo llegan si la persona la agregó a la pantalla de inicio, y la cámara y el audio de la clase en vivo hay que probarlos en iPhone real al empezar la entrega 4A.

**Marca:** naranja `#F7931E` sobre negro, tomado del logo de Jorge. Reemplaza al degradé azul y violeta provisorio del handoff.

## 3. Cobro al pasar a app móvil: lo que cambia

No afecta a la PWA, que cobra por web.

Consulté las páginas de Apple y Google el 16/12/2026. Lo de Apple viene de un resumen de la página, no de su texto literal: hay que confirmarlo antes de decidir.

| Qué se vende | Apple | Google Play |
|---|---|---|
| Clases grupales en vivo | Compra in-app obligatoria | Facturación de Play |
| Biblioteca on-demand | Compra in-app obligatoria | Facturación de Play |
| Sesión 1:1 en vivo | Puede cobrarse por fuera | Puede cobrarse por fuera si la sesión no queda grabada para volver a verla |
| Licencias a empresas | Los empleados pueden usar lo que la empresa compró | La página no trae una excepción específica; una app que no vende nada adentro está permitida |

Efectos sobre los requerimientos:

1. **Vender solo por web es posible, con límites.** En Apple, lo comprado en la web también debe ofrecerse in-app, y fuera de EE. UU. no se puede mostrar un botón que lleve a pagar afuera. No pude confirmar si Uruguay tiene alguna excepción.
2. **RF-16 (comprar dentro del flujo de reserva)** exige compra in-app en móvil.
3. **RQ-25 (prorrateo del Modo Personalizado)** y los precios editables al instante (RF-40, RQ-24) son difíciles de cumplir con compra in-app, porque la tienda maneja sus propios ciclos y precios. Es conocimiento general; falta validarlo.
4. **Los paquetes mixtos** (8 clases + 1 sesión 1:1) combinan algo exento con algo que no lo es.
5. **Login con Google obliga a ofrecer una alternativa como la de Apple** (RF-01 ya la incluye). Apple permite ocultar el mail, y ese mail oculto no coincidirá con el que registró la empresa (RQ-03).

**Para el piloto:** la PWA cobra por web, o Leandro registra el pago a mano (RF-112). Esta tabla se revisa recién cuando se decida hacer la app móvil.

## 4. Entregas

| # | Entrega | Tamaño | Depende de |
|---|---|---|---|
| 0 | Base técnica y PWA | M | **Construida** |
| 1 | Licencias Empresarial | M | **Construida** |
| 2 | Portal admin: usuarios, servicios, paquetes, pago manual | L | **Construida** |
| 3 | Agenda, profesores y reservas | L | **Construida** |
| 4A | **Clases en vivo grupales con cámara** | XL | **Construida en local.** Faltan LiveKit Cloud y las pruebas con teléfonos reales y con 100 alumnos |
| 4B | PWA del alumno (**piloto**) | L | 3 y 4A |
| 5 | Pagos online y Modo Personalizado | L | 2, y elegir pasarela |
| 6 | Videos on-demand | L | **Primera parte construida; apagada en línea.** Mux conectado; faltan sus claves de producción; grabar las clases depende de 4A |
| 7 | Crecimiento, incluida la app móvil si la PWA funciona | XL | Resultados del piloto |

### Entrega 0. Base técnica

- Monorepo, base de datos con migraciones, datos de ejemplo y pruebas automáticas.
- Registro, verificación de mail, recuperación de contraseña, sesiones revocables y 2FA para administradores (RF-01 a RF-03, RF-59). Google y Apple llegan en la entrega 4B.
- Roles múltiples por usuario y permisos por módulo (RF-121).
- Log de auditoría: quién, cuándo, qué cambió y motivo (RF-58, RF-122).
- Tokens de diseño, modo claro y oscuro, y componentes base.
- PWA instalable, con pantalla sin conexión.

**Lista cuando:** un comando levanta todo, Leandro entra con 2FA y cada cambio aparece en el log.

### Entrega 1. Licencias del plan Empresarial

- Portal admin, sección Empresas: crear empresa y contrato con N licencias (RF-62, RF-63 básico).
- Portal de empresa: contadores, lista de usuarios, alta por mail, CSV y baja (RQ-01 a RQ-16).
- Corte de acceso inmediato: la baja revoca las sesiones abiertas.
- No hay mockups de estas pantallas. Las armo con el sistema visual existente para que Jorge las revise.

**Lista cuando:** pasan los 10 casos del handoff, más los de la sección 5 y una prueba de dos altas simultáneas sobre la última licencia.

### Entrega 2. Portal de administración

- Inicio, Usuarios y ficha, con motivo obligatorio en cada cambio de estado (RF-79 a RF-84).
- Servicios y paquetes, con precios por moneda y vigentes por fecha (RF-90 a RF-95).
- Pago manual y cortesías, que habilitan al usuario (RF-81, RF-112).
- Contactos en lista y tablero (RF-85 a RF-89), que se convierten en usuario o en empresa sin perder el historial.
- Equipo: invitar, cambiar rol, reiniciar el doble factor y editar qué puede hacer Soporte (RF-120, RF-121).

**Cómo quedaron las reglas (propuestas de la sección 6, para confirmar):**

- Saldo separado por servicio, sin canje. Cada unidad es una sesión.
- Un solo plan base a la vez. Si se renueva antes, el nuevo empieza al terminar el actual; también se puede reemplazar. Los paquetes que "se suman al plan" se acumulan.
- Lo vendido no cambia: editar un paquete o su precio solo afecta las ventas siguientes.
- El vencimiento se calcula por fecha. Los movimientos de créditos no se editan ni se borran.
- Dar cortesías, ajustar créditos, extender o cancelar un plan y anular un pago piden el permiso "Todo". Soporte no lo tiene de entrada.

**Quedó afuera:**

| Qué | Dónde va |
|---|---|
| Avisos por push y contactos que entran solos desde la web o WhatsApp | Entregas 4B y 7 |
| Renovación automática, reembolsos y pagos de empresas. Hoy solo se anula un pago mal cargado | Entrega 5 |
| Buscador general y cambiar el mail de un usuario | Sin asignar |

**Lista cuando:** Leandro crea un paquete, registra una transferencia y el usuario queda habilitado con sus créditos.

### Entrega 3. Agenda, profesores y reservas

- Alta de profesores, disponibilidad, clases puntuales y recurrentes, sin choques de horario (RF-27 a RF-31, RF-35, RF-36).
- Calendario del admin y llamadas 1:1 (RF-96 a RF-102).
- Reserva, cupo, lista de espera, cancelación y devolución de créditos (RF-16 a RF-18, RF-37).
- El contrato de cada empresa queda atado a un paquete, que define qué puede reservar cada empleado.

**Cómo quedaron las reglas (para confirmar):**

- **Cancelar sin costo:** hasta 4 horas antes; se cambia en Ajustes. Después, el crédito no se devuelve. Si la clase la cancela o la mueve el equipo, siempre se puede recuperar.
- **Lista de espera:** no gasta el crédito hasta tener lugar. Si se libera un cupo antes del límite, entra la primera persona de la lista que pueda. Después del límite se avisa a todas y lo toma quien reserve primero.
- **Con qué se paga una reserva:** primero lo ilimitado, después la empresa y al final los créditos propios que vencen antes.
- **Empresas:** las cantidades del paquete son por persona y por mes calendario.
- **Suspender, dar de baja o cancelar un plan** cancela las reservas que dependían de eso y libera los cupos.
- **Profesores:** nunca dos clases a la misma hora. Fuera de su horario disponible, el equipo puede agendar igual.
- **Clase propuesta por un profesor:** la ven los alumnos cuando el equipo la confirma.
- **Sesión 1:1 pedida por un alumno:** la confirma el equipo, salvo que en Ajustes se active la confirmación automática.
- **Reemplazos:** el pedido llega a los profesores que dan ese servicio y esa disciplina. Se ofrecen, y el equipo elige.
- **Horas:** el equipo y los profesores ven la hora de Uruguay; cada alumno, la de su dispositivo.

**Quedó afuera:**

| Qué | Dónde va |
|---|---|
| Recordatorios por mail y push antes de la clase | Entrega 4B |
| Enlace de video para las llamadas con contactos: no tienen cuenta, así que necesitan otra forma de entrar | Sin asignar |
| Series sin fin: hoy se cargan hasta seis meses por vez | Sin asignar |
| Foto del profesor y sincronización con Google Calendar u Outlook. Hoy el alumno descarga un archivo de calendario | Entregas 4B y 7 |

**Lista cuando:** 50 reservas simultáneas sobre una clase de 20 cupos dejan 20 reservas, 30 en espera y los créditos correctos.

### Entrega 4A. Clases en vivo grupales con cámara

Pedido de Jorge del 16/12/2026. **Regla: los alumnos ven al profesor, pero no se ven entre sí. El profesor ve a todos.**

- **Vista del alumno:** el profesor en grande, con prioridad de calidad y fluidez para poder seguir sus movimientos, y su propia cámara en chico, como en el mockup. Cada alumno elige si prende la suya.
- **Vista del profesor:** cuadrícula con las cámaras de los alumnos, por páginas si son muchos.
- **Privacidad:** el video de un alumno no se envía a los demás; no alcanza con ocultarlo en la pantalla. Se verifica con una prueba automática.
- **Efecto espejo, propuesta:** el alumno puede invertir la imagen del profesor para seguir izquierda y derecha.
- **Antes de entrar:** probar cámara y micrófono, y elegir dispositivo.
- **Controles del profesor:** silenciar a uno o a todos, dar la palabra, sacar a alguien y terminar la clase.
- **Música y pantalla:** compartir audio sin que el filtro de ruido lo corte (RF-32).
- **Grupos:** clases de varias personas a la vez. No incluye dividir la clase en salas chicas, porque los alumnos no se ven entre sí. Falta confirmarlo.
- **Sesión 1:1:** la misma sala, con un profesor y un alumno.
- **Además:** chat, reacciones, mano levantada, temporizador por bloque, reconexión y asistencia automática (RF-20, RF-22).
- **Acceso:** solo entra quien tiene reserva, con un permiso de corta duración que emite la API. Si la empresa da de baja a alguien, también sale de la sala.
- **Clases grandes:** cada alumno recibe un solo video, el del profesor, lo que cuida datos y batería. La carga mayor queda del lado del profesor; el límite de cámaras por página sale de la prueba técnica.

**Cómo quedó (para confirmar):**

- **Dos salas por clase.** En una publica el profesor y los alumnos solo reciben. En la otra publican su cámara los alumnos y solo el profesor recibe. Lo aplica el servidor de video: una app modificada tampoco puede pedir la cámara de otro alumno. Una prueba automática lo verifica con video real.
- **Nombres:** en la sala cada alumno es un código. Los nombres los recibe solo el profesor.
- **Entrada:** desde 15 minutos antes y hasta 30 minutos después del horario. Entrar marca la asistencia. Al terminar la clase, quien no entró queda ausente; el profesor lo puede corregir.
- **Micrófono del alumno:** cerrado hasta que el profesor le da la palabra. Cuando la tiene, lo escuchan todos, pero no lo ven.
- **Chat:** lo que escribe un alumno lo lee solo el profesor. El profesor escribe a todos o a uno en privado. No se guarda.
- **Sacar a alguien:** no puede volver a esa clase y no recupera el crédito.
- **Bajas en plena clase:** si se suspende a alguien, se cancela su plan o la empresa lo da de baja, sale en el momento. Cambiar de plan no lo saca si el nuevo incluye la clase.
- **Profesor:** ve 11 cámaras por página en computadora y 5 en teléfono. Compartir pantalla o el audio de una pestaña funciona solo en computadora; desde el teléfono, la música pasa por el micrófono sin filtrar.

**Costo con LiveKit Cloud** (precios publicados al 17/12/2026, en dólares):

| Plan | Por mes | Minutos de conexión | Datos | A la vez |
|---|---|---|---|---|
| Build | 0 | 5.000; al pasarse, se corta | 50 GB | 100 conexiones |
| Ship | 50 | 150.000; después 0,0005 por minuto | 250 GB; después 0,12 por GB | 1.000 conexiones |

Estimación sin medir: una clase de 45 minutos con 20 alumnos usa entre 1.000 y 1.900 minutos y unos 13 GB. Build alcanza para 2 a 4 clases así por mes; Ship, para unas 19, y cada clase extra sale cerca de 1,50. Un alumno ocupa una conexión, o dos si prende la cámara.

**Falta:** crear la cuenta de LiveKit Cloud y cargar las claves en Vercel; probar en iPhone y Android reales; probar 100 alumnos con latencia menor a 1 segundo y medir el costo. La prueba de 100 no entra en Build si prenden la cámara.

**Lista cuando:** un profesor da una clase con música a alumnos en iPhone, Android y web, ve las cámaras de todos, y ningún alumno recibe el video de otro.

### Entrega 4B. PWA del alumno (piloto)

- Onboarding, Inicio, Agenda y Perfil según los mockups. La pestaña Videos ya existe; se oculta sola mientras no haya proveedor de video.
- Entrar a la clase desde la reserva.
- Push y email: recordatorios de 24 h y 15 min, y clase cancelada.
- Aptitud física, términos, eliminar cuenta y descargar datos (RF-09, RF-10).

**Lista cuando:** un alumno nuevo se registra, recibe un plan, reserva y entra a clase desde iPhone, Android y web en menos de 3 minutos.

### Entrega 5. Pagos online y Modo Personalizado

- Pasarela web, cobro recurrente, reintentos, reembolsos y cupones (RF-41 a RF-45, RF-110 a RF-114).
- Factura electrónica mediante un proveedor habilitado.
- Modo Personalizado: solo interruptor, precio y cobro (RQ-17 a RQ-25), hasta que se defina P-05.

### Entrega 6. Videos on-demand

Subida reanudable, procesamiento, cola de aprobación, reproductor con URLs firmadas, programas y grabación de clases en vivo (RF-21, RF-23 a RF-26, RF-48 a RF-56, RF-105 a RF-109).

**Primera parte, construida:** subida por el equipo y los profesores, revisión, biblioteca del alumno y reproductor que retoma donde quedó. Con las cuatro claves de Mux los videos van a Mux; sin ellas, en desarrollo quedan en la computadora y en línea la sección no aparece.

**Cómo quedó (para confirmar):**

- **Quién lo ve:** cada video va en una o más bibliotecas (servicios de tipo on-demand). Lo ve quien tenga una de ellas en su plan o en el de su empresa. Si pierde el plan mientras mira, el reproductor se corta.
- **Revisión:** el profesor sube y envía a revisión; un administrador publica o rechaza con motivo, y el profesor recibe un mail. Soporte puede subir y editar, pero no publicar.
- **Completado:** se marca solo al ver el 90%; el alumno también lo puede marcar o desmarcar.
- **Archivos:** MP4, MOV o WebM. La portada y la duración las saca el navegador de quien sube.

**Programas y series, publicado y apagado en línea (para confirmar):**

- **Formato:** un programa reparte los videos en 2 a 12 semanas; una serie es una lista en orden. Las semanas ordenan, no bloquean: el alumno puede adelantarse.
- **Quién los arma:** el equipo, desde Videos. Soporte prepara y edita; publicar, dejar de publicar y borrar es de un administrador. Los profesores no los arman.
- **Quién los ve:** no dan acceso por sí mismos. Cada alumno ve los videos publicados que incluye su plan; si no llega a ninguno, el programa no le aparece.
- **Avance:** sale de los videos completados, también los que vio fuera del programa. Por eso un video va una sola vez en cada programa.
- **Listas propias del alumno** (RF-24): no están hechas; por ahora tiene favoritos.

**Costo del proveedor** (precios publicados a diciembre de 2026, en dólares). Ejemplo: 100 videos de 40 minutos y 20.000 minutos vistos por mes.

| Proveedor | Guardar | Ver | Ejemplo por mes |
|---|---|---|---|
| Mux | 0,003 por minuto en 1080p | 100.000 minutos gratis; después 0,001 por minuto | Unos 12, que cubre su crédito mensual de 20 |
| Cloudflare Stream | 5 cada 1.000 minutos | 1 cada 1.000 minutos | Unos 40 |

**Elegido: Mux**, por costo. Cómo quedó conectado:

- **Subida:** el archivo va directo del navegador a Mux, por partes, y se puede retomar durante 7 días.
- **Procesamiento:** mientras convierte, el video figura "Procesando"; si no puede leerlo, "No se pudo procesar". El estado se consulta al abrir la lista de videos, así que no hace falta configurar avisos (webhooks).
- **Calidad:** nivel básico, hasta 1080p; se adapta a la conexión de cada alumno.
- **Acceso:** solo con enlaces firmados, que vencen 4 horas después de lo que dura el video.
- **Entornos:** "FitnessMode Desarrollo" para la computadora. Producción necesita su propio entorno y sus claves en Vercel.

**Falta:** entorno y claves de producción en Mux; listas propias del alumno; valoraciones; destacados y publicación programada; convertir clases en vivo en videos; probar con un video real de iPhone.

### Entrega 7. Crecimiento

Notificaciones segmentadas, reportes, liquidación a profesores, facturación y reportes de empresa, sincronización de calendarios, inglés y portugués.

## 5. Diseño de la regla de licencias

**Datos:** `empresa`, `contrato`, `licencia` (nunca usada, ocupada, libre o retenida hasta una fecha), `asignación` (mail, inicio, fin), `bloqueo de mail` (hasta una fecha) y `auditoría`. Los contadores se calculan a partir de las bajas; no hace falta una tarea mensual que los reinicie.

- **Tope mensual** = mitad de las licencias, redondeada hacia abajo, mínimo 1.
- **Alta:** usa primero licencias nunca usadas y después las libres; las retenidas no cuentan.
- **Baja:** siempre se permite. Si supera el tope, la licencia queda retenida.
- **Simultaneidad:** cada alta o baja bloquea el registro de la empresa mientras se procesa.

**P-01, "mes siguiente". Propuesta: mes calendario, hora de Uruguay.** Es la opción que mejor encaja con RQ-15, que habla de un contador que se reinicia al comenzar el mes. La opción "30 días desde la baja" no tiene un comienzo de mes único, así que obligaría a cambiar también esa regla. El cálculo queda aislado en una sola función.

**Casos que el handoff no cubre:**

| Caso | Propuesta |
|---|---|
| La empresa escribió mal un mail | Si la persona nunca entró, corregirlo no cuenta como cambio ni bloquea. Es una excepción a RQ-13: requiere confirmación |
| Amplía de 20 a 30 licencias a mitad de mes | El tope sube a 15 y las 10 nuevas cuentan como nunca usadas |
| Hay licencias retenidas | Mostrar "19/20 usadas · 1 retenida hasta el 1/1" para que no parezca un error |
| El mail ya pertenece a otra empresa | Se bloquea sin decir a cuál |
| El mail ya tiene plan Individual | Se ofrece pausar o cancelar (RF-61), porque solo puede haber un plan activo |

## 6. Huecos encontrados en los mockups y requerimientos

1. **Profesores no está en el menú del portal**, ni en los mockups ni en la lista de navegación, aunque es un módulo requerido. Propongo agregarlo. También faltan Reportes, el log de auditoría y los cupones.
2. **Créditos o cantidades.** RF-40 habla de créditos y RF-91 de cantidades por servicio. Si un paquete trae "8 clases + 1 sesión 1:1" y la 1:1 vale 2 créditos, ¿se pueden cambiar 2 clases por una 1:1? Propuesta: saldos separados por servicio, sin canje.
3. **Un solo plan activo** choca con comprar una clase suelta o renovar antes del vencimiento. Propuesta: la regla aplica al plan base, y las clases sueltas se suman aparte.
4. **Ciclo del Modo Personalizado.** RQ-25 prorratea por ciclo, pero un pack de 8 clases es un pago único. Propuesta: usar su vigencia como ciclo.
5. **Estado "Vencido"** aparece como filtro, pero no en los estados de RF-80. Propuesta: calcularlo por fecha, no guardarlo.
6. **Contactos no muestra la etapa "Perdido"** (RF-86). Se agrega.
7. **Micrófono del alumno.** El mockup de clase en vivo lo tiene, pero RF-20 solo menciona la cámara. Se construyó así: apagado y habilitado por el profesor.
8. **Suspender usuario.** El mockup lo hace con un interruptor directo; RF-80 exige motivo. Se agrega un diálogo.

## 7. Decisiones pendientes

| Decisión | Frena | Propuesta |
|---|---|---|
| P-01, redondeo y qué cuenta como cambio | Cerrar la entrega 1 | Mes calendario y supuestos del handoff |
| Cuándo se ocupa la licencia | Cerrar la entrega 1 | Al agregar el mail (RQ-08) |
| Código de empresa y dominio de mail (RF-69, RF-70) | Nada | Dejarlos fuera: contradicen RQ-03 |
| P-02, excepciones de Leandro | Nada | Sí, con motivo y auditoría |
| P-03, reducir licencias con más usuarios activos | Renovaciones | No renovar con menos hasta que la empresa dé de baja el excedente |
| P-04, historial del usuario sacado | Nada | Lo conserva y puede pasar a Individual |
| Créditos o cantidades | Nada: ya construido así | Saldos por servicio |
| Cámara del alumno visible | Resuelta (16/12/2026) | Solo la ve el profesor; los alumnos no se ven entre sí |
| Dividir la clase en salas chicas | Entrega 4A | No incluirlo |
| Compra in-app | App móvil | La PWA cobra por web |
| Mercado y pasarela | Entrega 5 | Uruguay primero |
| Entorno de producción en Mux | Videos en línea | Crearlo y cargar sus claves en Vercel |
| P-05 a P-07, Modo Personalizado | Entrega 5 | Sin propuesta: es una definición de producto |
| Archivo vectorial del logo (SVG, AI o PDF) | Lanzamiento público | El isotipo se redibujó a partir de una imagen; conviene reemplazarlo por el original |
| Textos legales (términos y privacidad) | Cualquier usuario real | Los tiene que dar Jorge o un abogado; hoy se pide aceptarlos, pero el texto no existe |

## 8. Riesgos

| Riesgo | Cómo se reduce |
|---|---|
| Las tiendas rechazan el modelo de cobro | Validarlo antes de empezar la app móvil |
| El en vivo no llega a 100 alumnos o sale caro | Costo estimado en la entrega 4A; falta medirlo con 100 alumnos en LiveKit Cloud |
| Errores en créditos o cupos | Movimientos que no se editan, bloqueos y pruebas de simultaneidad |
| Fecha de nacimiento, aptitud física y cámara son datos sensibles | Pedir lo mínimo, registrar consentimiento y consultar a un abogado por la Ley 18.331 |
| Alcance muy grande (122 RF y 25 RQ) | Cada entrega se puede usar sola; nada de la 7 antes del piloto |

## 9. Próximo paso

El código está publicado desde el 17/12/2026 en el repo público `LeanPerez1998/FitnessMode` de GitHub (cuenta y visibilidad decididas por Jorge). Desde ese día también está desplegada como entorno de pruebas: la web en https://fitnessmode-web.vercel.app y la API en `fitnessmode-api`, con la base en Supabase. Cada push a `main` despliega los dos proyectos y aplica las migraciones.

1. Activar las clases en vivo en línea: LiveKit Cloud y sus tres claves en el proyecto `fitnessmode-api` de Vercel (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`). Después, probarlas con teléfonos reales y seguir con la entrega 4B.
2. Antes de abrirlo a usuarios reales: contratar el envío de mails (Resend) con un dominio propio, porque sin eso el registro y las invitaciones no funcionan en línea; pasar Vercel a un plan comercial; y desactivar la Data API de Supabase o activar seguridad por filas.

Las reglas de licencias usan los supuestos de la sección 5. La excepción del mail mal escrito está programada pero apagada: hoy se aplica RQ-13 tal cual. Se cambian con `LICENSE_PERIOD` y `LICENSE_COUNT_NEVER_SIGNED_IN`.
