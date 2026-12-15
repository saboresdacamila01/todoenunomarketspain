# Walkthrough — Todo En Uno Market (Auditoría, Aislamiento y Panel Privado `/admin`)

## 1. Resumen de la arquitectura y cambios clave
- **Tienda pública (`https://todoenunomarket.vercel.app/`)**: Se conserva íntegramente el diseño comercial en español de España (`es-ES`), precios en euros (`EUR €`), catálogo publicado, categorías, carrito, checkout contra reembolso (COD) y área de cliente (`/mi-cuenta`), con aislamiento absoluto respecto a `/admin`.
- **Panel administrativo privado (`/admin`)**: Acceso privado directo mediante correo/contraseña, Google autorizado (solo staff existente o invitado) o MFA TOTP, sin enlaces visibles desde la tienda pública, sin registro público de administradores y con cabeceras `X-Robots-Tag: noindex, nofollow, noarchive` y `Cache-Control: no-store, must-revalidate`.
- **Integración Dropea España (API REST v2)**: Actualizada para trabajar con cuenta ya aprobada fiscal y contractualmente (`https://es.public-api.dropea.com`), verificando permisos dinámicamente vía `GET /dropshipper/me` y `/dropshipper/shops`, habilitando registro de tienda externa, consulta de registros DNS TXT reales (cuando se use dominio propio en lugar de subdominio `.vercel.app`), importación a borrador y sincronización segura de stock/precio proveedor sin sobrescribir PVP sin autorización.

## 2. Las 14 secciones del panel `/admin`
1. **Dashboard** (`AdminDashboard.tsx`): KPIs reales desde Firestore (ventas EUR, pedidos, catálogo publicado, incidencias, acceso rápido a las secciones clave).
2. **Productos** (`AdminCatalogAndImporter.tsx` en modo `productos`): Gestión completa de catálogo, borradores, galería, variantes, PVP en EUR, margen estimado y publicación manual.
3. **Categorías** (`AdminCategories.tsx`): Creación, ordenación, visibilidad en inicio y subcategorías.
4. **Importar productos desde Dropea** (`AdminCatalogAndImporter.tsx` en modo `importador`): Búsqueda y consulta en catálogo oficial España de Dropea e importación segura a Firestore como `draft`.
5. **Pedidos** (`AdminOrdersAndDropea.tsx`): Gestión operativa de pedidos COD, transmisión controlada a Dropea y seguimiento de estados.
6. **Clientes** (`AdminCustomersPaymentsPromos.tsx`): Directorio de clientes, cobros contra reembolso y promociones.
7. **Inventario** (`AdminInventorySection.tsx`): Totales de stock reales, alertas de stock bajo/agotado/sin confirmar, desglose por variantes y sincronización de stock desde Dropea sin pisar el PVP.
8. **Envíos y entregas** (`AdminShipmentsSection.tsx`): Seguimiento de envíos por provincia en España, números/URLs de tracking, conciliación COD y consulta en vivo de tracking Dropea.
9. **Incidencias** (`AdminIncidentsSection.tsx`): Pedidos que requieren atención manual, colección `dropea_issues`, incidencias en vivo de Dropea y eventos rechazados/duplicados de webhook.
10. **Estadísticas** (`AdminAnalyticsSection.tsx`): Ingresos brutos en EUR, ticket medio (AOV), cobrado contra reembolso, distribución por provincias, estados y productos más vendidos (100 % Firestore real).
11. **Integración con Dropea** (`AdminDropeaIntegration.tsx`): Conexión con Dropea España, registro de tienda tipo «Otra», verificación DNS TXT, estado real de API y webhooks HMAC.
12. **Usuarios y permisos** (`AdminUsersPermissions.tsx`): Matriz RBAC para 5 roles (`super_admin`, `admin`, `order_manager`, `product_manager`, `employee`), invitaciones por correo (`staff_invites`), activación/desactivación y auditoría.
13. **Configuración** (`AdminSettingsAndStaff.tsx`): Ajustes de tienda, borrador y publicación, cambio de contraseña, contador MFA (`getUserEnrolledMfaCount`) y previsualización como cliente.
14. **Seguridad y auditoría** (`AdminBackupAndSecurity.tsx`): Resumen de protecciones activas, exportación JSON de backup, restauración (`super_admin`), `audit_logs` y `dropea_sync_logs`.

---

# Security Summary
- **Aislamiento de rutas y anti-indexación**:
  - `app/admin/layout.tsx` define `robots: { index: false, follow: false }`.
  - `next.config.ts` inyecta `X-Robots-Tag: noindex, nofollow, noarchive` y `Cache-Control: no-store, must-revalidate` en `/admin` y `/admin/:path*`, además de cabeceras `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff` y `Referrer-Policy: strict-origin-when-cross-origin`.
  - `app/robots.ts` bloquea `/admin`, `/api/`, `/mi-cuenta` y `/checkout`; `app/sitemap.ts` expone únicamente rutas públicas (`/`, `/contacto`, `/categoria/*`).
  - Búsqueda en todo el código fuente (`app/`, `components/`, `lib/`, `next.config.ts`): **0 referencias** a `/admin` en la tienda pública.
- **Autenticación y control de acceso (RBAC)**:
  - Diagnóstico de fallo previo en `/admin`: `StoreProvider.tsx` resolvía acceso únicamente cuando existía el doc `admin_users/{uid}` o bootstrap hardcoded, y los botones de login/recuperación o mensajes no permitían distinguir sesiones sin verificación de correo, invitaciones pendientes por email (`staff_invites`) o errores de verificación backend (`verifyFirebaseIdToken`).
  - Corrección aplicada: `AdminLoginScreen.tsx` integra inicio de sesión por email/contraseña (con visor de contraseña), recuperación de contraseña, bloqueo temporal por fuerza bruta (`POST /api/admin/auth/rate-limit`), banner/reenvío de verificación de correo, soporte TOTP MFA, reclamación automática de `staff_invites` verificados por correo y Google Sign-In discreto solo para cuentas autorizadas.
  - Verificación de tokens en servidor (`lib/server-auth.ts`): usa `firebase-admin` inicializado únicamente con `{ projectId }` (sin credenciales IAM innecesarias) y respaldo REST `accounts:lookup`, validando `email_verified`, doc activo en `admin_users/{uid}` o bootstrap autorizado.
- **Integridad de precios, serverless y webhooks**:
  - `app/api/orders/validate/route.ts` exige token Bearer válido de usuario autenticado y recalcula en servidor subtotal, descuento de promoción, envío y total en EUR para evitar manipulación de precios en el checkout.
  - `lib/webhook-ledger.ts` almacena el ledger idempotente en `os.tmpdir()` (evitando fallos `EROFS` en Vercel Serverless).
  - `app/api/webhooks/dropea/orders/route.ts` y `issues/route.ts` verifican firma HMAC (`DROPEA_WEBHOOK_SECRET`), rechazando solicitudes sin firma o inválidas con HTTP `401`.
  - `firestore.rules` protege `admin_users`, `staff_invites`, `products/{id}/private/admin_meta`, `orders`, `audit_logs`, `dropea_sync_logs` y `webhook_events` mediante validación estricta de esquemas y roles.

## PoC Verification
Verificación ejecutada en servidor Next.js local (`http://localhost:3000`) tras `next build` y `eslint`:
- **Build & Lint**:
  - `compile_applet` (`npm run build`): **PASS**.
  - `lint_applet` (`npm run lint`): **PASS** (0 errores, 0 advertencias).
  - `npx eslint firestore.rules`: **PASS** (código de salida `0`).
- **Aislamiento y SEO**:
  - `GET /`, `/categoria/tecnologia-y-electronica`, `/contacto`, `/mi-cuenta`, `/checkout` → `200 OK`, `0` fugas de `/admin`, `X-Frame-Options: SAMEORIGIN`.
  - `GET /robots.txt` → `200 OK`, incluye `Disallow: /admin`, `Disallow: /api/`, `Disallow: /mi-cuenta`, `Disallow: /checkout`.
  - `GET /sitemap.xml` → `200 OK`, solo rutas públicas; `0` rutas restringidas (`/admin`, `/api/`, `/mi-cuenta`, `/checkout`). Nota: en este sandbox `APP_URL` apunta al dominio efímero de Cloud Run; en Vercel usará `VERCEL_PROJECT_PRODUCTION_URL` (`todoenunomarket.vercel.app`) o `APP_URL`.
  - `GET /admin` → `200 OK`, `x-robots-tag: noindex, nofollow, noarchive`, `cache-control: no-store, must-revalidate`, meta `noindex`, sin filtración de módulos privados previos al login.
- **Control de acceso API y Webhooks**:
  - `POST /api/dropea` (sin token) → `401 Unauthorized`.
  - `GET /api/integrations/status` (sin token) → `401 Unauthorized`.
  - `GET /api/admin/session` (sin token) → `401 Unauthorized`.
  - `POST /api/orders/validate` (sin token) → `401 Unauthorized`.
  - `POST /api/webhooks/dropea/orders` (sin firma HMAC) → `401 Unauthorized`.
  - `POST /api/webhooks/dropea/issues` (sin firma HMAC) → `401 Unauthorized`.
  - `GET /api/exchange-rates` → `200 OK`, `base: "EUR"`.
- **Rate limiting anti-fuerza bruta**:
  - `POST /api/admin/auth/rate-limit`: 5 fallos consecutivos (`event: "failure"`) → `429 Too Many Requests` (`retryAfterSeconds: 600`); posteriormente `event: "reset"` → `200 OK` (`allowed: true`).

## Pendientes manuales fuera del contenedor (para el propietario)
1. **Despliegue de `firestore.rules`**: Al ejecutar `deploy_firebase` en este entorno devolvió `The caller does not have permission` sobre `gen-lang-client-0487982132`. Ejecutar desde local con sesión autorizada:
   ```bash
   firebase deploy --only firestore:rules --project gen-lang-client-0487982132
   ```
2. **Firebase Console (`gen-lang-client-0487982132`)**:
   - Activar proveedor **Correo electrónico/contraseña** (y opcionalmente **MFA TOTP**) en *Authentication → Sign-in method*.
   - Añadir `todoenunomarket.vercel.app` (y tu futuro dominio propio si lo conectas) en *Authentication → Settings → Authorized domains*.
3. **Variables de entorno en Vercel (Production & Preview)**:
   - `DROPEA_API_BASE=https://es.public-api.dropea.com`
   - `DROPEA_API_KEY=<tu clave real>`
   - `DROPEA_WEBHOOK_SECRET=<tu secreto HMAC real>`
   - `APP_URL=https://todoenunomarket.vercel.app`
   - `EXCHANGE_RATE_API_KEY=<opcional>`
4. **Dominio propio vs `.vercel.app` para DNS TXT de Dropea**: Vercel no permite editar registros DNS TXT del subdominio compartido `todoenunomarket.vercel.app`. Si Dropea solicita verificación DNS TXT de tienda externa, vincula un dominio propio en Vercel (p. ej. `todoenunomarket.es`) y añade el registro TXT que muestre la sección **Integración con Dropea** desde la API real.
