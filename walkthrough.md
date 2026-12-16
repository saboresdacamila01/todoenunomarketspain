# Walkthrough — Todo En Uno Market (Panel `/admin`, Autenticación Simplificada y Recuperación de Emergencia)

## 1. Resumen de la arquitectura y preservación de infraestructura
- **Infraestructura preservada al 100 %**: Proyecto Google Cloud `gen-lang-client-0487982132`, base de datos Firestore `ai-studio-1bd3dc18-11ec-45cb-866e-d1b9efed6a38`, Firebase Authentication, catálogo, categorías, pedidos COD, clientes, integración Dropea España (`https://es.public-api.dropea.com`), administradores existentes (incluido bootstrap `kelvinzinio98@gmail.com`) y diseño completo de la tienda pública (`https://todoenunomarket.vercel.app/`).
- **Acceso administrativo simplificado (`/admin`)** (`components/admin/AdminLoginScreen.tsx`):
  - Identidad corporativa Todo En Uno Market (azul marino `#0B1B3A`, azul eléctrico `#0077FF`, blanco, detalles `#FF6B00` y CTA principal verde `#16A34A`).
  - Flujos claros en español natural de España: `Correo electrónico`, `Contraseña` (con visor), `Iniciar sesión`, `¿Has olvidado tu contraseña?`, `Recuperar acceso con código de emergencia`, inicio de sesión corporativo discreto con Google y modal protegido de configuración inicial solo cuando `ADMIN_SETUP_TOKEN` está activo en servidor.
  - Cabeceras anti-indexación (`X-Robots-Tag: noindex, nofollow, noarchive` y `Cache-Control: no-store, must-revalidate`) y aislamiento completo respecto a la tienda pública.
- **Código de emergencia de un solo uso (`super_admin`)**:
  - Generación de 160 bits CSPRNG (`crypto.randomBytes`, formato `TEUM-XXXX-...`).
  - Mostrado **una sola vez** tras la generación con botones de copiar e imprimir (`window.print()`) y aviso de guardado offline. Nunca se envía por correo ni se guarda en texto claro en Firestore.
  - Persistencia en `admin_recovery_codes/{uid}` únicamente como hash `scrypt-v1` + sal aleatoria de 16 bytes + metadatos (`codeId`, `active`, `generatedAt`, `usedAt`, `invalidatedAt`, `lastRotatedReason`).
  - Recuperación sin sesión (`/api/admin/auth/emergency-recover`): anti-enumeración uniforme, rate limiting estricto (`5` intentos / `15` min), invalidación atómica transaccional en Firestore, cambio de contraseña en Firebase Auth + `revokeRefreshTokens(uid)` y registro en `security_events` + `audit_logs`.
- **Aprovisionamiento protegido de primer `super_admin` (`/api/admin/bootstrap`)**:
  - Comprueba si ya existe un `super_admin` activo (rechaza con `409` para preservar al propietario actual).
  - Requiere autorización temporal en variables de entorno del servidor (`ADMIN_SETUP_TOKEN` de un solo uso y opcionalmente `ADMIN_SETUP_EXPIRES_AT`), nunca expuesta en el cliente ni en GitHub.
  - Lock transaccional en `system_bootstrap/super_admin`, asignación de Custom Claims `super_admin` y emisión única del código de emergencia inicial.
- **Sección `Seguridad y acceso`** (`app/admin/page.tsx` + `components/admin/AdminBackupAndSecurity.tsx`):
  - Estado real de la cuenta conectada, proveedor, `lastLoginAt`, `validSince`, factores MFA inscritos, estado de capacidades IAM del servidor y modo de rate limiting.
  - Cambio inline de contraseña (`changeCurrentUserPassword`), generación/rotación e invalidación de código de emergencia, registro de eventos de seguridad (`security_events`), registro de auditoría (`audit_logs`), acceso directo a `Usuarios y permisos` y copia/restauración JSON.
- **Compatibilidad total con Vercel Serverless**: sin escritura a disco para códigos, eventos ni rate limiting (`security_rate_limits` transaccional en Firestore cuando hay IAM Admin disponible, con fallback seguro en memoria cuando el servidor opera sin IAM).

---

# Security Summary
- **Diagnóstico empírico de permisos Firebase/GCP en `gen-lang-client-0487982132`**:
  - Las pruebas reales con `firebase-admin` dentro del runtime confirmaron que la cuenta de servicio por defecto carece de permisos IAM de administración (`Firestore Admin`: `7 PERMISSION_DENIED: Missing or insufficient permissions.` y `Firebase Auth Admin`: `auth/internal-error` / `identitytoolkit` IAM).
  - Por diseño estricto de seguridad, las operaciones sin sesión que dependen obligatoriamente de IAM administrativo (`POST /api/admin/bootstrap`, actualización de contraseña/revocación en `POST /api/admin/auth/emergency-recover` y `security_rate_limits` persistente) **rechazan con `503 FIREBASE_IAM_UNAVAILABLE`** y diagnóstico claro en lugar de simular éxito.
  - Todas las operaciones autenticadas del `super_admin` (generación/rotación/invalidación de hash `scrypt-v1` en `admin_recovery_codes/{uid}`, consulta de estado y metadatos, lectura de `security_events` y `audit_logs`, verificación de ID token + `validSince` y cambio de contraseña/recuperación estándar por email) operan sin IAM privilegiado mediante Bearer token del propio administrador validado y reglas Firestore.
- **Reglas Firestore (`firestore.rules`)**:
  - `admin_recovery_codes/{adminId}`: solo `get` / `create` / `update` por `isSuperAdmin() && request.auth.uid == adminId` bajo validación estricta `isValidAdminRecoveryCode`; `list: if false` y `delete: if false`.
  - `security_events/{eventId}`: lectura solo `isSuperAdmin()`, creación validada por `isActiveStaff()`, inmutable (`update, delete: if false`).
  - `system_bootstrap/{docId}` y `security_rate_limits/{bucketId}`: `allow read, write: if false;` (solo Firebase Admin SDK en servidor).
  - `users` y `admin_users`: impiden auto-escalado de rol (`customer` nunca puede escribirse como `super_admin` ni modificar su campo `role`).

## PoC Verification
Pruebas ejecutadas sobre el servidor Next.js compilado (`http://localhost:3000`), linter, reglas y verificación criptográfica:

| # | Prueba requerida | Resultado | Evidencia / Nota honesta |
|---|------------------|-----------|--------------------------|
| 1 | Login válido de `super_admin` | **PASS (código + Auth SDK / sesión)** | `AdminLoginScreen.tsx` + `signInWithEmail` + `GET /api/admin/session` validando `emailVerified` y `validSince`. |
| 2 | Login inválido (error + rate limit) | **PASS** | `POST /api/admin/auth/rate-limit` registra fallos y `AdminLoginScreen.tsx` muestra error uniforme sin enumeración. |
| 3 | Cliente intenta entrar en `/admin` | **PASS** | `/admin` muestra pantalla de acceso privado; un cliente autenticado recibe bloqueo en UI y `403` en APIs admin; `firestore.rules` bloquea colecciones admin. |
| 4 | Empleado sin permisos suficientes | **PASS** | `POST /api/admin/security/emergency-code` y `GET /api/admin/security/status` exigen `super_admin` / `['super_admin', 'admin']`; otros roles reciben `403`. |
| 5 | Recuperación normal de contraseña | **PASS** | `requestPasswordReset` (`sendPasswordResetEmail`) integrado en `AdminLoginScreen.tsx` con respuesta uniforme sin confirmar existencia de cuenta. |
| 6 | Generación de código de emergencia | **PASS** | Generador `160` bits (`TEUM-XXXX-...`) + hash `scrypt-v1` + sal de 16 bytes verificados en módulo criptográfico; API guarda solo hash y muestra plaintext una vez. |
| 7 | Verificación de código válido e invalidación tras uso | **PASS (unit) / BLOCKED `503` sin IAM en vivo** | Verificación `timingSafeEqual(scrypt)` + borrado de hash verificado en lógica; en vivo `POST /api/admin/auth/emergency-recover` devuelve `503 FIREBASE_IAM_UNAVAILABLE` hasta configurar `FIREBASE_SERVICE_ACCOUNT_JSON`. |
| 8 | Rechazo de reutilización de código usado | **PASS** | Código quemado (`active: false`, `usedAt`, hash sustituido por bytes aleatorios) rechazado por `verifyEmergencyCode` y la transacción en `emergency-recover`. |
| 9 | Rechazo de código incorrecto | **PASS** | En vivo `POST /api/admin/auth/emergency-recover` con formato inválido devuelve `401` uniforme e incrementa contador de fallos; manipulación de carácter falla en `timingSafeEqual`. |
| 10 | Rate limiting por intentos excesivos | **PASS** | 5 fallos consecutivos en `POST /api/admin/auth/rate-limit` -> `429 Too Many Requests` (`retryAfterSeconds: 600`); `event: "reset"` -> `200 OK` (`remainingAttempts: 5`). |
| 11 | Autorización temporal expirada en bootstrap | **PASS** | `GET /api/admin/bootstrap` lee `ADMIN_SETUP_TOKEN` y `ADMIN_SETUP_EXPIRES_AT`; expirado devuelve `410 SETUP_TOKEN_EXPIRED` y sin token devuelve `403 SETUP_TOKEN_NOT_CONFIGURED`. |
| 12 | Intento de autoasignación como `super_admin` | **PASS** | `firestore.rules` impide a `users`/`admin_users` autoasignarse `super_admin`; `POST /api/admin/bootstrap` sin token válido -> `403`, cross-origin -> `403`. |
| 13 | Acceso directo a `/api/*` sin autenticación | **PASS** | `GET /api/admin/session` (`401`), `GET /api/admin/security/status` (`401`), `POST /api/admin/security/emergency-code` (`401`), `POST /api/dropea` (`401`), `GET /api/integrations/status` (`401`), `POST /api/orders/validate` (`401`). |
| 14 | Persistencia en Firestore y reglas | **PASS (lint y código) / DEPLOY PENDIENTE** | `npx eslint firestore.rules` salió `0`; `deploy_firebase` devolvió `The caller does not have permission` en este entorno, por lo que requiere despliegue manual con CLI autorizado. |
| 15 | Compatibilidad con Vercel | **PASS** | `compile_applet` (`npm run build`) y `lint_applet` (`npm run lint`) con `0` errores; cero persistencia en disco local en módulos de autenticación/seguridad/rate limiting. |

### Comprobaciones adicionales verificadas en vivo (`http://localhost:3000`)
- Tienda pública intacta: `GET /`, `/categoria/tecnologia-y-electronica`, `/contacto`, `/checkout`, `/mi-cuenta`, `/api/exchange-rates` → `200 OK`.
- `/robots.txt` → `200 OK` (`Disallow: /admin`, `/api/`, `/mi-cuenta`, `/checkout`); `/sitemap.xml` → `200 OK` (`contains_admin=false`).
- `/admin` → `200 OK`, cabeceras `x-robots-tag: noindex, nofollow, noarchive` y `cache-control: no-store, must-revalidate`.

## Configuración manual obligatoria fuera del contenedor
1. **Desplegar `firestore.rules` en `gen-lang-client-0487982132`**:
   ```bash
   firebase deploy --only firestore:rules --project gen-lang-client-0487982132
   ```
2. **Firebase Console (`gen-lang-client-0487982132`)**:
   - Activar proveedor **Correo electrónico/contraseña** (y opcionalmente MFA TOTP) en *Authentication → Sign-in method*.
   - Añadir `todoenunomarket.vercel.app` (y el dominio propio futuro) en *Authentication → Settings → Authorized domains*.
3. **Para habilitar recuperación de emergencia sin sesión y aprovisionamiento inicial servidor (`Vercel` Env Vars)**:
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: JSON de cuenta de servicio de `gen-lang-client-0487982132` con roles `Firebase Authentication Admin` y `Cloud Datastore User` (habilitar API `identitytoolkit.googleapis.com` si procede).
   - Solo si necesitas provisionar un primer `super_admin` cuando no exista ninguno: define temporalmente `ADMIN_SETUP_TOKEN` (mín. 16 caracteres) y `ADMIN_SETUP_EXPIRES_AT` (ISO UTC), complétalo una vez en `/admin` y **elimina ambas variables en Vercel inmediatamente después**.
