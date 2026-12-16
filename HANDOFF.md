# FitnessMode — Handoff para Claude Code

Fecha: 16/12/2026 · Responsable de requerimientos: Jorge · Administrador del app: Leandro

Este documento reúne todo lo definido hasta ahora sobre FitnessMode para que puedas empezar a construir sin el historial de conversaciones. Es autosuficiente: las secciones 1 a 8 son el resumen operativo y los anexos A y B traen los requerimientos completos.

## 1. Estado actual

- **Hay:** requerimientos funcionales (RF-01 a RF-122 y RQ-01 a RQ-25), mockups de 6 pantallas móviles y 8 pantallas del portal de administración, y un sistema visual definido.
- **No hay:** código, repositorio, stack elegido, marca (logo), precios ni pasarela de pago contratada.
- **El stack de la sección 6 es una sugerencia, no una decisión.** Antes de crear el proyecto, confirma con Jorge el stack y por qué parte se empieza (sección 8).
- En los mockups, `[MONTO]`, `[PRECIO]` y `[N]` son marcadores: los valores reales no están definidos. No inventes precios; déjalos configurables.

## 2. Qué es el producto

FitnessMode es una app de clases de fitness online, en vivo y grabadas, con varios profesores, compra de paquetes y un panel de administración central. Idioma de v1: español. Mercado base: Uruguay (UYU y USD).

**Objetivo:** que un alumno pueda registrarse, comprar un paquete, reservar una clase y entrenar desde el celular o la web en menos de 3 minutos.

**Tres interfaces sobre un único backend y una sola base de datos:**

| Interfaz | Plataforma | Usuario |
|---|---|---|
| App del alumno | iOS, Android y web | Alumno |
| Portal del profesor | Web, usable desde móvil | Profesor |
| Portal de administración | Web (1280 px o más), usable en tablet y teléfono | Leandro y su equipo |

A esto se suma el **portal de empresa** (web) para el rol Administrador de empresa del plan Empresarial.

**Fuera de alcance en v1:** clases presenciales con control de acceso físico, tienda de productos, planes de nutrición y wearables.

**Roles:** Alumno, Administrador de empresa, Profesor, Administrador, Soporte / Recepción. Un usuario puede tener más de uno. Toda acción sensible (reembolsos, cambio de precios, baja de usuarios) va a un log de auditoría.

## 3. Modelos de venta

La misma app y el mismo catálogo se venden de dos formas:

- **Individual:** lo compra cada persona para sí misma (paquete de créditos, suscripción, solo on-demand, clase suelta, prueba gratis). Puede sumar el add-on **Modo Personalizado**.
- **Empresarial:** una empresa compra N licencias y habilita a sus empleados. Se cobra fuera de la app (factura a la empresa); los empleados solo inician sesión.

Reglas comunes: un usuario tiene un solo plan activo a la vez y pertenece a una sola empresa.

## 4. Reglas de negocio más recientes (14/12/2026)

Estas dos piezas son lo último que se definió y lo mejor especificado. El texto completo está en el anexo B.

### 4.1 Licencias del plan Empresarial

- La empresa contrata N licencias. Cada licencia habilita a un usuario a entrar con el mail que la empresa registró; solo ese mail puede iniciar sesión con esa licencia.
- La empresa tiene una página propia con: contador "licencias usadas / contratadas", contador "cambios usados / disponibles este mes" y lista de usuarios con mail y estado.
- **Alta:** por mail, mientras haya licencias libres. Sin licencias libres, el alta se bloquea con un mensaje que invita a contratar más.
- **Baja:** en cualquier momento. El usuario pierde el acceso de inmediato y la licencia queda libre.
- **Bloqueo de persona:** un usuario sacado no puede volver a ser agregado por esa empresa hasta el mes siguiente. La página muestra desde qué fecha se puede.
- **Tope de rotación:** por mes, la empresa puede hacer cambios por hasta el 50 % de sus licencias (20 licencias = 10 cambios). Cada baja cuenta como un cambio. Alcanzado el tope, puede seguir sacando usuarios, pero las licencias liberadas por esas bajas no se pueden reasignar hasta el mes siguiente. El contador se reinicia al comenzar el mes siguiente.
- El llenado inicial (altas en licencias que nunca se usaron) no cuenta como cambio.

Supuestos a confirmar con Jorge: redondeo del 50 % hacia abajo con mínimo de 1 cambio (5 licencias = 2 cambios); se cuenta la baja como cambio y pasado el tope se bloquea la reasignación, no la baja.

**"Mes siguiente" no está definido (P-01):** puede ser mes calendario, 30 días desde la baja o el próximo ciclo de facturación. Implementa el cálculo del período detrás de una única función o estrategia configurable para poder cambiarlo sin tocar el resto.

Casos de prueba sugeridos (empresa con 20 licencias, tope 10):

| Caso | Resultado esperado |
|---|---|
| Alta con 19 usuarios activos | Se permite; contador 20/20 |
| Alta con 20 usuarios activos | Bloqueada, mensaje para contratar más |
| Baja n.º 1 del mes | Acceso cortado al instante, licencia libre y reasignable, cambios 1/10 |
| Volver a agregar ese mismo mail en el mismo mes | Bloqueado; se muestra la fecha desde la que se puede |
| Baja n.º 10 del mes | Licencia reasignable, cambios 10/10 |
| Baja n.º 11 del mes | Se permite la baja; esa licencia queda retenida hasta el mes siguiente |
| Empieza el mes siguiente | Contador en 0/10; licencias retenidas y mails bloqueados se liberan |
| Empresa nueva carga sus primeros 20 usuarios | Cambios 0/10 |
| Empresa con 5 licencias | Tope de 2 cambios |
| Empresa con 1 licencia | Tope de 1 cambio |

### 4.2 Modo Personalizado (plan Individual)

- Add-on pago solo para usuarios del plan Individual; se suma al plan, no lo reemplaza.
- Da acceso a entrenamiento personalizado para esa persona; es personal e intransferible.
- Lo habilita el propio usuario desde la app. Sin cupo máximo de momento.
- Precio: monto extra fijo, igual para todos, configurable desde la pantalla de administración.
- Si se habilita a mitad de ciclo, el primer cobro se prorratea por los días que quedan del ciclo.
- Supuesto a confirmar: se cobra de forma recurrente junto con el plan mientras esté activo.
- No está definido qué incluye (P-05), así que por ahora modela solo el interruptor, el precio y el cobro; no construyas la funcionalidad de entrenamiento.

## 5. Inconsistencias entre documentos

Los requerimientos viven en dos documentos escritos en fechas distintas: el general (RF, 01/12 y 07/12) y el de licencias y Modo Personalizado (RQ, 14/12). **Cuando choquen, manda RQ por ser lo más reciente**, y avisa a Jorge antes de implementar la parte en conflicto.

| Tema | Documento general (RF) | Documento del 14/12 (RQ) | Qué hacer |
|---|---|---|---|
| Reasignar licencias | RF-73 y RF-75: la licencia se libera al instante y se reasigna | RQ-11 a RQ-16: bloqueo de la persona y tope mensual de cambios | Aplicar RQ |
| Sin licencias libres | RF-72: la invitación queda en espera y se avisa al admin de empresa | RQ-09: el alta queda bloqueada | Aplicar RQ |
| Cómo entra un empleado | RF-68 a RF-70: invitación, CSV, link o código de empresa, dominio de email | RQ-02, RQ-03 y RQ-08: alta por mail; solo el mail registrado entra | Implementar alta por mail (una a una y CSV). Código de empresa y dominio contradicen "mail registrado": confirmar antes |
| Cuándo se ocupa la licencia | RF-71: al aceptar la invitación | RQ-08: al agregar al usuario (implícito) | Confirmar |
| Reducir licencias | RF-65: solo al renovar | P-03: qué pasa si quedan más usuarios activos que licencias | RF-65 acota el caso, pero P-03 sigue abierto |
| Usuario sacado | RF-73 y RF-61: puede seguir con plan Individual y conserva historial | P-04: pendiente | Coinciden en la dirección; confirmar |
| Cambio de precio | RF-94: no afecta a quien ya compró un paquete | P-07: pendiente para el add-on | No asumir que RF-94 aplica al add-on |
| Sesiones 1:1 | Pregunta abierta "¿hay 1:1?" | El portal ya define sesión 1:1, evaluación y llamadas (RF-90, RF-100) | Tratar las 1:1 como parte del producto |
| Modo Personalizado y servicio "Sesión personal 1:1" | Servicio que consume 2 créditos | Add-on de monto fijo | Relación sin definir (P-05) |

## 6. Arquitectura y stack sugerido (sin decidir)

Video, streaming en vivo y pagos se delegan en servicios especializados en lugar de construirlos.

| Capa | Opción sugerida | Por qué |
|---|---|---|
| App del alumno | Flutter o React Native | Un solo código para iOS y Android |
| Portal del profesor y admin | Next.js (React) con Material 3 | Web rápida y mismo sistema de diseño |
| Backend | Node.js (NestJS) o .NET | API REST con roles y permisos |
| Base de datos | PostgreSQL | Reservas, créditos y pagos necesitan consistencia |
| Video on-demand | Mux o Cloudflare Stream | Transcodificación HLS, URLs firmadas y analítica |
| Clases en vivo | LiveKit o Agora | Baja latencia con SDK móvil |
| Hosting | Azure o AWS | Escalado automático en horarios pico |
| Pagos | Mercado Pago o dLocal (Uruguay y región); Stripe si se factura desde EE. UU. | A evaluar |
| Notificaciones | Push (FCM/APNs) y email transaccional | |

**Decisión que bloquea el flujo de compra:** Apple y Google suelen exigir compras in-app (comisión 15–30 %) para contenido digital consumido en la app. Falta definir si se cobra in-app, solo por web o mixto. El plan Empresarial se cobra fuera de la app; validar con las políticas vigentes.

**No funcionales:** iOS 16+, Android 10+, Chrome/Safari/Edge · la app abre en menos de 2 s y un video arranca en menos de 3 s con 4G · en vivo con latencia menor a 1 s y al menos 100 alumnos simultáneos por clase · disponibilidad 99,9 % mensual · HTTPS, contraseñas con hash, JWT de corta duración, pagos PCI-DSS vía pasarela (no se guardan tarjetas) · Ley 18.331 de Uruguay y GDPR si hay usuarios en la UE · español en v1 con arquitectura lista para inglés y portugués · eventos de producto y crash reporting · backups diarios con retención de 30 días · escala en horarios pico (7–9 h y 18–21 h).

**Roadmap:** cuatro fases (descubrimiento, MVP, on-demand, crecimiento). El MVP valida comprar, reservar y entrenar en vivo con un grupo piloto antes de invertir en la biblioteca on-demand. Sin duraciones estimadas todavía.

## 7. Diseño

Referencia: el lenguaje visual actual de Google y Gemini (mucho blanco, formas redondeadas, un solo acento en degradé, movimiento suave). Se toma la estética, no la marca.

- **Mobile first:** todo se diseña primero a 390 px y luego se expande. Navegación inferior en móvil, lateral en pantallas anchas.
- **App del alumno:** barra inferior de 4 pestañas: Inicio · Agenda · Biblioteca · Perfil.
- **Admin:** mismo sistema con mayor densidad: tablas limpias, navegación lateral colapsable, filtros en chips.
- **Principios:** una acción principal por pantalla, poco texto, jerarquía por tamaño y no por color; video y profesor como protagonistas; base neutra con el degradé solo en elementos clave (reservar, clase en vivo, progreso).
- **Base de componentes:** Material 3 personalizado. Iconos lineales de trazo fino y redondeado (Material Symbols Rounded).
- **Movimiento:** transiciones de 200–300 ms.
- **Modos:** claro y oscuro desde el día 1, siguiendo el sistema.
- **Accesibilidad:** contraste AA, áreas de toque de 48 px, texto grande del sistema, subtítulos en videos.

Tokens usados en los mockups (valores provisorios hasta que exista marca):

| Token | Valor |
|---|---|
| Degradé de acento | `linear-gradient(90deg, #4F6BFF, #9B5CFF)`; variante con coral `#FF7A59` al final |
| Texto principal / secundario | `#1F1F1F` / `#5F6368` (intermedio `#3C4043`) |
| Fondo / superficies | `#FFFFFF` / `#F8F9FA`, `#F1F3F4` |
| Bordes y divisores | `#DADCE0`, `#EEF0F2`, `#E3E5E8` |
| Seleccionado | fondo `#E8EAF6`, icono y texto `#3949AB` |
| Éxito | fondo `#E6F4EA`, texto `#137333` |
| Error | fondo `#FCE8E6`, texto `#B3261E` |
| Aviso | fondo `#FEF7E0`, texto `#8A5A00` |
| Fondo oscuro | `#121316` |
| Tipografía | Plus Jakarta Sans (títulos, 500–700) e Inter (cuerpo, 400–600); cuerpo 16 px |
| Radios | 16–28 px en tarjetas; botones tipo píldora (22 px con 44 px de alto) |
| Tarjetas | sin borde, sombra mínima |

**Mockups** (carpeta `mockups/`, si recibiste el paquete completo):

- `app-movil/` (390×844): Alumno · Inicio, Agenda y reserva, Clase en vivo, Planes y pago; Profesor · Mi agenda; Admin · Resumen.
- `portal-admin/` (1440 px): Inicio, Usuarios habilitados, Contactos, Servicios y paquetes, Agenda (clases y llamadas), Videos, Pagos, Notificaciones, y el componente de menú lateral.

Los `.dc.html` usan una sintaxis de plantillas propia de la herramienta de diseño (`sc-for`, `sc-if`, `{{variable}}`, clase `DCLogic`). Sirven como referencia de layout, estilos, textos y estados de interacción; no son código para reutilizar ni se abren solos en un navegador. No existen mockups del portal de empresa, del Modo Personalizado, ni de las secciones Empresas y Configuración del portal.

## 8. Preguntas abiertas y por dónde empezar

### Pendientes de las reglas nuevas

- P-01. Qué significa "mes siguiente": mes calendario, 30 días desde la baja o próximo ciclo de facturación.
- P-02. Si el administrador del app puede levantar un bloqueo o sumar cambios desde su portal (ej. baja por error).
- P-03. Qué pasa si la empresa reduce licencias y tiene más usuarios activos que el nuevo total.
- P-04. Si el usuario sacado conserva su historial al ser agregado de nuevo, y si puede pasar al plan Individual con el mismo mail.
- P-05. Qué incluye el entrenamiento personalizado: rutina armada por un entrenador, sesiones 1 a 1 en vivo, seguimiento por chat u otra cosa.
- P-06. Qué pasa al desactivar el Modo Personalizado: corta de inmediato o sigue hasta el final del período pago, y si el usuario lo desactiva también desde la app.
- P-07. Si un cambio de precio del add-on afecta a quienes ya lo tienen o solo a las nuevas altas.

### Pendientes generales

- ¿Se cobra dentro de la app (compras in-app) o solo por web?
- ¿Mercado objetivo: solo Uruguay o región? Define monedas, pasarela y facturación.
- ¿Los profesores son empleados, freelance o socios con revenue share?
- ¿Habrá una sede física con clases presenciales a integrar más adelante?
- ¿Cuántos alumnos y profesores se esperan en el primer año?
- ¿Existe ya marca (logo, colores) o se diseña desde cero?
- ¿La cámara del alumno es visible para el profesor en vivo, o solo transmite el profesor?
- Empresarial: ¿cantidad mínima de licencias y precio por licencia frente al plan Individual?
- Empresarial: ¿todas las licencias tienen el mismo plan o la empresa puede mezclar planes?
- Empresarial: ¿qué datos de uso ve la empresa: solo agregados o también por empleado con su consentimiento?
- Empresarial: ¿solo contrato asistido o también autoservicio web con tarjeta?
- Portal: ¿"llamadas" son solo videollamadas 1:1 en el app, o también llamadas telefónicas o por WhatsApp a contactos? (Los requerimientos asumen ambas.)
- Portal: ¿Leandro trabaja solo o suma a otras personas al portal desde el lanzamiento?
- Portal: ¿los contactos llegan hoy por WhatsApp, Instagram o un formulario?

### Primer paso propuesto

Esto es una propuesta, no algo acordado con Jorge:

1. Confirmar stack y alcance de la primera entrega.
2. Montar la base: monorepo, backend con autenticación, roles y log de auditoría, y PostgreSQL.
3. Construir como primera porción vertical la gestión de licencias del plan Empresarial (sección 4.1): es la regla mejor especificada, casi no depende de video ni de pasarela, y los casos de prueba ya están escritos.
4. Seguir con el portal de administración (Usuarios, Servicios y paquetes), que tiene mockups.

Jorge prefiere entregables que se puedan ejecutar de inmediato antes que respuestas de solo consejo. Trabaja en español e inglés; la interfaz y los textos del producto van en español.

---

## Anexo A — Requerimientos generales (RF-01 a RF-122)

### Usuarios y perfiles

El registro debe ser de un paso, con login social, y el perfil guarda lo mínimo para personalizar clases.

**Registro y acceso**

- RF-01 Registro con email + contraseña, Google y Apple.
- RF-02 Verificación de email y recuperación de contraseña.
- RF-03 Sesión persistente en móvil; cierre de sesión en todos los dispositivos.
- RF-04 Onboarding de 3 pantallas: objetivo (bajar de peso, fuerza, movilidad…), nivel y disciplinas de interés.

**Perfil del alumno**

- RF-05 Datos: nombre, foto, fecha de nacimiento, teléfono, país, idioma.
- RF-06 Preferencias: disciplinas, profesores favoritos, notificaciones.
- RF-07 Historial: clases tomadas, racha de entrenamiento, minutos acumulados.
- RF-08 Mi plan: paquete activo, créditos restantes, vencimiento, facturas.
- RF-09 Declaración de aptitud física y aceptación de términos al registrarse.
- RF-10 Eliminar cuenta y descargar mis datos desde la app.

**Perfil del profesor**

- RF-11 Bio, foto, video de presentación, disciplinas, certificaciones.
- RF-12 Página pública con próximas clases, videos y valoraciones.

### Clases online

Dos formatos: clases en vivo con cupo y reserva, y clases grabadas on-demand disponibles 24/7.

**Catálogo y búsqueda**

- RF-13 Home con: próxima clase reservada, clases en vivo de hoy, recomendadas y "continuar viendo".
- RF-14 Agenda semanal filtrable por disciplina, profesor, nivel, duración y horario.
- RF-15 Ficha de clase: profesor, descripción, nivel, duración, equipamiento necesario, cupos libres, créditos que consume.

**Clases en vivo**

- RF-16 Reservar con un toque si hay créditos o suscripción activa; si no, ofrecer compra en el mismo flujo.
- RF-17 Cupo máximo por clase y lista de espera automática.
- RF-18 Cancelación con devolución de crédito hasta X horas antes (configurable por admin).
- RF-19 Agregar al calendario del teléfono y recordatorios push 24 h y 15 min antes.
- RF-20 Sala de clase: video del profesor, cámara del alumno opcional, chat, reacciones, temporizador del bloque.
- RF-21 La clase en vivo se graba y queda disponible como on-demand si el profesor lo habilita.
- RF-22 Asistencia registrada automáticamente al entrar a la sala.

**Clases on-demand**

- RF-23 Reproductor con calidad adaptativa, pantalla completa, Chromecast/AirPlay y velocidad.
- RF-24 Guardar en favoritos y crear listas (programas de 4, 8 o 12 semanas).
- RF-25 Retomar donde quedó y marcar como completada.
- RF-26 Valorar la clase (1–5) y dejar comentario.

### Profesores y horarios

Cada profesor gestiona su propia disponibilidad, y el admin aprueba y publica la grilla final para evitar choques.

**Portal del profesor**

- RF-27 Definir disponibilidad semanal recurrente (ej.: lunes y miércoles 18:00–21:00) y excepciones (vacaciones, feriados).
- RF-28 Crear clases sobre su disponibilidad: disciplina, nivel, duración, cupo, créditos que consume.
- RF-29 Clases recurrentes (todas las semanas) o puntuales.
- RF-30 Solicitar reemplazo: la clase se ofrece a otros profesores habilitados en esa disciplina; el admin confirma.
- RF-31 Ver alumnos inscriptos, lista de espera y asistencia.
- RF-32 Iniciar la clase en vivo desde el portal (cámara, micrófono, compartir música/pantalla).
- RF-33 Mensajes a los inscriptos de una clase (ej.: "traigan banda elástica").
- RF-34 Métricas propias: clases dadas, asistencia, valoración promedio, horas a liquidar.

**Reglas de agenda**

- RF-35 El sistema impide que un profesor tenga dos clases superpuestas.
- RF-36 Zona horaria por usuario: el alumno ve la hora local, el profesor la suya.
- RF-37 Si se cancela una clase, se devuelven los créditos y se notifica por push y email a los inscriptos.

**Liquidación a profesores**

- RF-38 Modelo configurable por profesor: tarifa fija por clase, por hora, o porcentaje de ingresos por sus videos.
- RF-39 Reporte mensual de liquidación exportable (CSV/PDF).

### Paquetes y pagos

El modelo comercial combina paquetes de créditos y suscripciones, todo configurable desde el admin sin tocar código.

| Tipo | Ejemplo | Cómo funciona |
|---|---|---|
| Paquete de créditos | 8 clases en vivo | Cada clase consume N créditos; vencen a los X días |
| Suscripción mensual | Ilimitado en vivo + on-demand | Cobro recurrente automático; se puede pausar o cancelar |
| Solo on-demand | Biblioteca completa | Suscripción más barata, sin clases en vivo |
| Clase suelta | Drop-in | Pago único por una clase |
| Prueba gratis | 7 días o 1 clase | Una vez por usuario; requiere o no tarjeta (configurable) |

- RF-40 El admin crea, edita y desactiva productos: nombre, precio, moneda, créditos, vigencia, qué incluye, disciplinas habilitadas.
- RF-41 Cupones de descuento (% o monto fijo, fecha límite, usos máximos) y precios promocionales.
- RF-42 Pago con tarjeta de crédito/débito y billeteras locales; guardar tarjeta tokenizada.
- RF-43 Cobro recurrente con reintentos automáticos si falla y aviso al alumno.
- RF-44 Comprobante/factura por email y en "Mi plan" (factura electrónica según normativa del país).
- RF-45 Reembolsos totales o parciales desde el admin, con motivo.
- RF-46 Asignar créditos o meses de cortesía manualmente (soporte, compensaciones).
- RF-47 Multi-moneda si se vende fuera de Uruguay (USD y UYU como mínimo).

### Modelos de venta: Individual y Empresarial

| Aspecto | Individual | Empresarial |
|---|---|---|
| Cliente | Trabajador independiente / persona | Empresa (RR. HH., bienestar, dueño) |
| Quién usa | El mismo comprador | Empleados que la empresa habilita |
| Unidad de venta | Producto: paquete, suscripción, clase suelta | Licencia por usuario, en paquetes de X usuarios |
| Precio | Lista de precios pública | Por licencia, con descuento por volumen y por pago anual |
| Cobro | Tarjeta o billetera, en la app o web | Factura a la empresa (RUT), transferencia o tarjeta corporativa; mensual o anual |
| Alta del usuario | Registro propio | Invitación, link o código de empresa, o dominio de email |
| Qué incluye | El plan que elige | El plan fijado en el contrato, igual para todos |
| Gestión | El alumno en "Mi plan" | Administrador de empresa en su propio portal |

**Plan Individual**

- RF-60 Mantiene el flujo de compra de RF-40 a RF-47: el alumno elige, paga y gestiona su plan.
- RF-61 Si un alumno individual queda cubierto por su empresa, conserva su historial y se le ofrece pausar o cancelar su plan personal.

**Plan Empresarial: cuenta y contrato**

- RF-62 El admin de FitnessMode crea la cuenta de empresa: razón social, RUT, contacto de facturación, país, moneda y condiciones de pago.
- RF-63 Contrato por empresa: plan incluido (ej.: ilimitado en vivo + on-demand), cantidad de licencias, precio por licencia, vigencia y renovación automática.
- RF-64 Tramos de precio por volumen configurables (ej.: 5–19, 20–49, 50+ licencias) y descuento por pago anual.
- RF-65 Ampliar licencias en cualquier momento con cobro prorrateado; reducir solo al renovar.
- RF-66 Factura electrónica a nombre de la empresa, recordatorio de vencimiento y suspensión de licencias tras X días de impago (configurable).
- RF-67 Piloto empresarial: N licencias gratis por X días, convertible a contrato.

**Plan Empresarial: alta de empleados** (ver sección 5: el anexo B modifica varias de estas reglas)

- RF-68 Invitación por email, una a una o carga masiva por CSV.
- RF-69 Link o código de empresa para autoregistro, con tope en la cantidad de licencias.
- RF-70 Opcional: alta automática por dominio de email corporativo verificado (@empresa.com).
- RF-71 Las licencias son nominativas: una por persona, no se comparten cuentas. Una licencia se ocupa al aceptar la invitación.
- RF-72 Sin licencias libres, la invitación queda en espera y se avisa al administrador de empresa para ampliar.
- RF-73 Al dar de baja a un empleado, la licencia se libera al instante y la persona puede seguir por su cuenta con un plan Individual.

**Portal de empresa (rol Administrador de empresa)**

- RF-74 Resumen: licencias compradas, usadas y libres, vencimiento del contrato.
- RF-75 Invitar, reenviar invitación, dar de baja y reasignar licencias.
- RF-76 Reportes de uso agregados (usuarios activos, clases tomadas, minutos) por mes y por área. El detalle por persona solo se muestra si el empleado lo acepta, por privacidad (Ley 18.331).
- RF-77 Descargar facturas y ver el contrato.
- RF-78 Opcional: clases exclusivas para la empresa (ej.: pausa activa semanal) con profesor asignado.

### Videos

Profesores y admins suben videos que se procesan automáticamente y pasan por aprobación antes de publicarse.

- RF-48 Subida desde web y móvil, archivos de hasta 10 GB, con carga reanudable si se corta la conexión.
- RF-49 Transcodificación automática a streaming adaptativo (HLS) en 360p, 720p y 1080p, con miniatura generada.
- RF-50 Metadatos: título, descripción, disciplina, nivel, duración, equipamiento, etiquetas, portada personalizada.
- RF-51 Estados: borrador → en revisión → publicado → archivado. El admin aprueba o rechaza con comentario.
- RF-52 Publicación programada (fecha y hora).
- RF-53 Control de acceso: el video solo se reproduce con sesión y plan válido; URLs firmadas que expiran y sin descarga directa.
- RF-54 Subtítulos (carga de archivo .vtt o generación automática).
- RF-55 Organizar en programas o series (ej.: "Core en 4 semanas").
- RF-56 Métricas por video: reproducciones, tiempo visto, % de finalización, valoración.

### Panel de administración centralizado

Un único panel web desde el que el equipo opera todo el negocio, sin depender de desarrolladores para el día a día.

| Módulo | Qué permite |
|---|---|
| Dashboard | Ingresos del día/mes, suscriptores activos, altas y bajas, ocupación de clases, top profesores y videos |
| Usuarios | Buscar, ver ficha completa, editar, suspender, asignar créditos, ver historial de pagos y reservas |
| Empresas | Alta de empresas, contratos, licencias usadas/libres, tramos de precio, facturación y estado de pago de cada cuenta empresarial |
| Profesores | Alta, aprobación de perfil, disciplinas habilitadas, modelo de pago, liquidaciones |
| Agenda | Vista calendario de todas las clases y profesores; crear, mover, cancelar, asignar reemplazos |
| Catálogo | Disciplinas, niveles, paquetes, suscripciones, precios, cupones |
| Contenidos | Cola de aprobación de videos, programas, destacados del home |
| Pagos | Transacciones, cobros fallidos, reembolsos, conciliación, exportación contable |
| Comunicaciones | Push, email y banners in-app segmentados (por plan, disciplina, inactividad) |
| Reportes | Retención por cohorte, asistencia, ingresos por producto y profesor; exportación CSV |
| Configuración | Políticas de cancelación, zona horaria, monedas, textos legales, roles y permisos del equipo |

- RF-57 Búsqueda global (alumno, profesor, clase, pago) desde cualquier pantalla.
- RF-58 Log de auditoría consultable y filtrable.
- RF-59 Acceso con doble factor (2FA) obligatorio para administradores.

### Portal de administración (Leandro)

Leandro opera todo FitnessMode desde un portal web propio: habilita usuarios, gestiona contactos, arma servicios y paquetes, controla pagos, agenda clases y llamadas, sube videos y envía notificaciones. Es la implementación concreta del panel centralizado. Acceso: web en escritorio (1280 px o más), usable en tablet y teléfono para tareas rápidas; login con email + 2FA.

**Navegación lateral:** Inicio · Usuarios · Contactos · Servicios · Paquetes · Agenda · Clases · Videos · Pagos · Notificaciones · Empresas · Configuración. (En los mockups, Servicios y Paquetes comparten pantalla, y Clases está dentro de Agenda.)

**Usuarios habilitados.** Un usuario está habilitado cuando puede iniciar sesión y usar lo que su plan incluye; Leandro controla ese estado sin depender del pago automático.

- RF-79 Listado de usuarios con filtros en chips: estado (habilitado, pendiente, suspendido, vencido), plan, tipo (Individual o Empresa), profesor favorito, última actividad.
- RF-80 Estados del usuario: invitado → pendiente de verificación → habilitado → suspendido → dado de baja. Cada cambio pide motivo y queda en el log de auditoría.
- RF-81 Habilitar manualmente a un usuario sin pago (cortesía, canje, prueba extendida) con fecha de vencimiento.
- RF-82 Alta manual de usuario desde el portal, con envío de invitación por email o WhatsApp.
- RF-83 Ficha del usuario en pestañas: datos, plan y créditos, reservas, llamadas, pagos, notificaciones recibidas, notas internas.
- RF-84 Acciones masivas sobre una selección: habilitar, suspender, asignar créditos, enviar notificación, exportar CSV.

**Contactos.** Personas o empresas interesadas que todavía no son usuarios; Leandro les hace seguimiento hasta convertirlos.

- RF-85 Alta de contacto manual, por formulario web, por WhatsApp o importación CSV; campos: nombre, teléfono, email, empresa, origen (Instagram, referido, web, evento), interés.
- RF-86 Etapas del contacto: nuevo → contactado → llamada agendada → prueba → cliente / perdido, en vista lista y tablero.
- RF-87 Historial por contacto: llamadas, mensajes, notas y próxima acción con fecha y recordatorio.
- RF-88 Convertir contacto en usuario con un clic, conservando su historial; si es empresa, crear la cuenta Empresarial (RF-62).
- RF-89 Detección de duplicados por email o teléfono al crear o importar.

**Servicios y paquetes de servicios.** Un servicio es lo que se entrega por unidad; un paquete agrupa servicios con un precio. Así Leandro arma ofertas nuevas sin desarrollo.

| Servicio (ejemplo) | Se agenda | Consume |
|---|---|---|
| Clase grupal en vivo | Sí, con cupo | 1 crédito |
| Sesión personal 1:1 por videollamada | Sí, con un profesor | 2 créditos |
| Evaluación física inicial | Sí, llamada de 30 min | Incluida o 1 crédito |
| Biblioteca on-demand | No | Acceso por vigencia |
| Pausa activa para empresas | Sí, exclusiva | Según contrato |

- RF-90 Crear, editar, duplicar y desactivar servicios: nombre, descripción, tipo (en vivo grupal, 1:1, on-demand), duración, cupo, créditos que consume, profesores habilitados, disciplina.
- RF-91 Crear paquetes combinando servicios con cantidades (ej.: 8 clases en vivo + 1 sesión 1:1 + on-demand por 30 días), precio por moneda, vigencia y renovación.
- RF-92 Visibilidad de cada paquete: público en el app, oculto (solo por link o asignación manual) o exclusivo de una empresa.
- RF-93 Orden y destacado de paquetes en la pantalla de planes del app.
- RF-94 Cambiar un precio no afecta a quien ya lo compró; aplica a nuevas compras y renovaciones desde la fecha que elija Leandro.
- RF-95 Ver por paquete: activos, vendidos en el mes, ingresos y bajas.

**Agenda, clases y llamadas.** Un solo calendario reúne las clases grupales y las llamadas (sesiones 1:1, evaluaciones y llamadas comerciales a contactos), con un color por tipo.

- RF-96 Vista día, semana y mes, filtrable por profesor, disciplina, tipo (clase o llamada) y estado; vista de lista para imprimir o exportar.
- RF-97 Crear o mover una clase arrastrándola en el calendario; el sistema valida choques de profesor (RF-35) y avisa a los inscriptos si cambia el horario.
- RF-98 Plantillas de clase (ej.: "Funcional 45 min, nivel medio, cupo 30") para programar series recurrentes en pocos clics.
- RF-99 Ficha de clase en el portal: inscriptos, lista de espera, asistencia, grabación, valoración; acciones: cancelar, reemplazar profesor, enviar mensaje a inscriptos.
- RF-100 Llamadas: agendar una videollamada 1:1 o una llamada a un contacto, con participante, profesor o responsable, duración y enlace de video generado automáticamente.
- RF-101 El alumno puede pedir una llamada desde el app eligiendo un horario libre del profesor; Leandro la confirma o queda confirmada sola según configuración.
- RF-102 Resultado de cada llamada: realizada, no se presentó, reprogramada, con notas; si es con un contacto, actualiza su etapa (RF-86).
- RF-103 Recordatorios automáticos de llamada a ambas partes 24 h y 15 min antes (RF-19).
- RF-104 Sincronización opcional con Google Calendar u Outlook del profesor y de Leandro.

**Videos.** Leandro sube videos propios y revisa los de los profesores; el flujo técnico es el de RF-48 a RF-56.

- RF-105 Subir uno o varios videos arrastrándolos al portal, con barra de progreso y carga en segundo plano mientras sigue trabajando.
- RF-106 Cola de revisión con los videos de profesores pendientes: ver, aprobar, rechazar con comentario o editar metadatos antes de publicar.
- RF-107 Asociar un video a un servicio o paquete (quién puede verlo) y a un programa o serie.
- RF-108 Elegir destacados del home y del catálogo, y programar fecha de publicación.
- RF-109 Convertir la grabación de una clase en vivo en video on-demand desde la ficha de la clase.

**Pagos.** Todo cobro, individual o empresarial, se ve y se gestiona desde el portal.

- RF-110 Listado de transacciones con filtros: estado (aprobado, pendiente, fallido, reembolsado), método, paquete, moneda y fecha.
- RF-111 Cobros fallidos con acciones: reintentar, enviar link de pago por email o WhatsApp, suspender habilitación tras X días.
- RF-112 Registrar un pago manual (transferencia, efectivo, canje) que habilita al usuario igual que un pago online.
- RF-113 Reembolso total o parcial desde la transacción (RF-45) y emisión de nota de crédito.
- RF-114 Totales del período por paquete, moneda y método; exportación CSV para el contador y conciliación con la pasarela.

**Notificaciones.** Leandro envía mensajes manuales y define los automáticos desde un solo lugar.

- RF-115 Enviar notificación por push, email o aviso in-app a: todos, un segmento (plan, estado, disciplina, inactivos X días, empresa) o usuarios elegidos.
- RF-116 Programar envío con fecha y hora, y vista previa en teléfono antes de enviar.
- RF-117 Notificaciones automáticas editables (texto y activación): bienvenida, recordatorio de clase y llamada, plan por vencer, cobro fallido, clase cancelada, video nuevo del profesor favorito.
- RF-118 Historial de envíos con métricas: entregadas, abiertas y clics.
- RF-119 Centro de avisos del propio Leandro (campana): cobros fallidos, videos por revisar, pedidos de llamada, reemplazos de profesor, nuevos contactos.

**Accesos y equipo del portal**

- RF-120 Leandro es el administrador principal y puede invitar a otras personas al portal con rol Administrador o Soporte.
- RF-121 Permisos por módulo (ver, editar, aprobar) para cada rol del equipo, por ejemplo Soporte sin acceso a Pagos ni Configuración.
- RF-122 Todo cambio hecho en el portal queda en el log de auditoría (RF-58) con quién, cuándo y qué cambió.

---

## Anexo B — Licencias y Modo Personalizado (RQ-01 a RQ-25, 14/12/2026)

### B.1 Administración de usuarios (plan Empresarial)

**Objetivo:** la empresa contrata un número de licencias (ej. 20) y administra por su cuenta qué usuarios las ocupan, sin poder usar más de lo que paga.

**Licencias y acceso**

- RQ-01. Cada empresa tiene una cantidad N de licencias contratadas.
- RQ-02. Cada licencia habilita a un usuario a conectarse con el mail que la empresa le registró.
- RQ-03. Solo el mail registrado por la empresa puede iniciar sesión con esa licencia.

**Página de administración de usuarios**

- RQ-04. La empresa accede a una página propia donde administra sus usuarios.
- RQ-05. La página muestra el contador "licencias usadas / contratadas" y la lista de usuarios con mail y estado.
- RQ-06. La página muestra el contador "cambios usados / disponibles este mes".
- RQ-07. La empresa puede administrar como máximo tantos usuarios activos como licencias contratadas.

**Altas y bajas**

- RQ-08. La empresa puede agregar un usuario por mail mientras tenga licencias libres.
- RQ-09. Sin licencias libres, el alta queda bloqueada con un mensaje que invita a contratar más licencias.
- RQ-10. La empresa puede sacar un usuario en cualquier momento. El usuario pierde el acceso de inmediato y la licencia queda libre.
- RQ-11. Un usuario sacado no puede volver a ser agregado por esa empresa hasta el mes siguiente. La página muestra desde qué fecha se puede volver a agregar.

**Tope de rotación mensual.** Evita que una empresa rote más personas de las que paga (ej. 40 empleados usando 20 licencias).

- RQ-12. Cada empresa puede hacer por mes una cantidad de cambios de hasta el 50 % de sus licencias contratadas (ej. 20 licencias = 10 cambios por mes).
- RQ-13. Cada baja de usuario cuenta como un cambio.
- RQ-14. Alcanzado el tope, la empresa puede seguir sacando usuarios, pero las licencias liberadas por esas bajas no se pueden reasignar hasta el mes siguiente.
- RQ-15. El contador de cambios se reinicia al comenzar el mes siguiente.
- RQ-16. El llenado inicial de licencias (altas en licencias que nunca fueron usadas) no cuenta como cambio.

Supuestos a confirmar: en RQ-13 y RQ-14 se cuenta la baja como cambio y, pasado el tope, se bloquea la reasignación (no la baja). Redondeo del 50 % con licencias impares: hacia abajo, con mínimo de 1 cambio (ej. 5 licencias = 2 cambios).

Pendientes: P-01 a P-04 (sección 8).

### B.2 Modo Personalizado (plan Individual)

**Objetivo:** los usuarios personales (que no entran a través de una empresa) pueden sumar a su plan un add-on pago que les da acceso a entrenamiento personalizado para esa persona específica.

- RQ-17. El modo Personalizado está disponible solo para usuarios del plan Individual.
- RQ-18. Es un add-on: se suma al plan Individual, no lo reemplaza.
- RQ-19. Con el modo activo, el usuario accede a entrenamiento personalizado hecho para él. Es personal e intransferible.
- RQ-20. Sin el modo activo, el usuario mantiene el acceso normal de su plan Individual.
- RQ-21. De momento no hay cupo máximo de usuarios en modo Personalizado.
- RQ-22. El usuario habilita el modo Personalizado por su cuenta desde la app.
- RQ-23. El add-on tiene un monto extra fijo, igual para todos los usuarios, que se cobra además del precio del plan.
- RQ-24. El monto se configura desde la pantalla de administración.
- RQ-25. Si el usuario lo habilita a mitad de ciclo, el primer cobro es prorrateado por los días que quedan del ciclo.

Supuesto a confirmar: en RQ-23, el monto extra se cobra de forma recurrente junto con el plan, mientras el modo esté activo.

Pendientes: P-05 a P-07 (sección 8).
