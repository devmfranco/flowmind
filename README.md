# FlowMind

Automatización de procesos internos con bandeja inteligente de solicitudes, para empresas en República Dominicana. Hecho por **Alethia Solutions**.

## Qué hace

- **Cuentas y empresas**: registro con correo y contraseña, recuperación de contraseña y equipo con roles (administrador y miembro). Cada empresa ve solo sus datos.
- **Bandeja inteligente**: un clasificador Naive Bayes decide a qué área va cada solicitud (TI, RRHH, Finanzas, Compras, Legal), con su confianza, las palabras que lo decidieron y la prioridad. Las correcciones del equipo se guardan y entrenan el modelo para todos. La precisión se estima con validación cruzada de 5 particiones.
- **Formulario público**: cada empresa tiene un enlace (`/s/<empresa>`) para que su personal envíe solicitudes sin cuenta. Llegan a la bandeja, se clasifican y arrancan el flujo de solicitudes. Se puede abrir o cerrar, y tiene un límite de 300 por día.
- **Flujos**: editor con disparador, tareas, condiciones, aprobaciones y notificaciones; variables como `{nombre}` o `{monto}`; activar, pausar y reordenar.
- **Motor de ejecución en el servidor**: corre los pasos en PostgreSQL, sin depender de que alguien tenga la app abierta. Las tareas y aprobaciones quedan en **Pendientes** y el flujo espera hasta que se resuelven. Si el aprobador es un correo, solo esa persona (o un administrador) puede decidir.
- **Ejecuciones**: bitácora paso a paso con quién hizo qué y cuándo.

> **Pendiente:** los pasos de notificación quedan registrados en la bitácora, pero el envío real por correo, WhatsApp o Slack se conecta aparte (por ejemplo con una Edge Function de Supabase). El disparador “Programado” se inicia a mano o con `pg_cron`.

## Arquitectura

- Frontend: React 19 + TypeScript + Vite, publicado en Vercel.
- Backend: Supabase (PostgreSQL + Auth). Lectura con **Row Level Security** por empresa; todas las escrituras pasan por funciones SQL (`supabase/migrations`) que validan el rol.

## Puesta en marcha

Las tres apps de Alethia (NexusStock, FlowMind y PulseMetrics) pueden compartir **un solo proyecto de Supabase**, incluso uno que ya tengas: cada una guarda todo en su propio schema (`flowmind`) y no toca `public` ni las tablas de las otras. Así entran en el plan gratis, que permite 2 proyectos activos.

1. Usa un proyecto de Supabase que ya tengas o crea uno en [supabase.com](https://supabase.com).
2. En **SQL Editor**, ejecuta en orden los archivos de `supabase/migrations/` (o usa `supabase db push` con la CLI).
3. En **Project Settings › Data API › Exposed schemas**, agrega `flowmind` (junto a `public`) y guarda.
4. En **Authentication › URL Configuration**: si es la primera app, pon su URL (p. ej. `https://flowmind.vercel.app`) como *Site URL*; en todo caso, agrega su URL en *Redirect URLs* para que funcionen los correos de confirmación y de cambio de contraseña.
5. Copia `.env.example` a `.env` y completa `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (Project Settings › API). Son los mismos para las tres apps si comparten proyecto.
6. En Vercel, importa este repositorio y agrega las mismas dos variables en **Settings › Environment Variables**. `vercel.json` ya redirige todas las rutas a la app (necesario para el formulario público `/s/<empresa>`).

> Si comparten proyecto, las cuentas de usuario también se comparten: con el mismo correo y contraseña se entra a las tres apps, pero cada una tiene sus propias empresas, roles y datos.

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173
npm run build
```

### Pruebas de la base de datos

`supabase/tests/run.sh` crea una base vacía en un PostgreSQL local, aplica las migraciones y prueba la seguridad entre empresas, los roles, el motor de flujos y el formulario público:

```bash
PGHOST=localhost PGUSER=postgres bash supabase/tests/run.sh
```
