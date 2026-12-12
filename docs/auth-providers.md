# Configurar el acceso a Marketing OS

Marketing OS prioriza en `/auth/login` y `/auth/register` los métodos de acceso que **no requieren crear aplicaciones en consolas de terceros ni pagar cuentas de desarrollador**, dejando los proveedores OAuth externos al final.

## Orden en la pantalla de acceso

1. **Métodos sin terceros** (controlados por `NEXT_PUBLIC_AUTH_METHODS`):
   - **Passkey / WebAuthn** (en inicio de sesión; huella, Face ID, Windows Hello o llave de seguridad).
   - **Correo electrónico**: contraseña, código OTP de 6 dígitos y enlace mágico.
   - **Invitado / anónimo** (`signInAnonymously`): acceso inmediato para probar la demo con aviso de conversión posterior (`updateUser` / `linkIdentity`).
   - **Cartera Web3** (opcional: `web3_ethereum` y `web3_solana`, nativos en Supabase sin consola externa).
2. **Proveedores OAuth activos** (configurados en `NEXT_PUBLIC_AUTH_PROVIDERS`, por ejemplo `github`).
3. **«Más opciones»**: resto de proveedores OAuth activos no destacados y, si `NEXT_PUBLIC_AUTH_SHOW_UPCOMING=1`, el catálogo OAuth no configurado mostrado deshabilitado con la etiqueta **«Próximamente»** (sin botones rotos). **Apple** queda siempre al final con la nota «Requiere cuenta Apple Developer».

## Variables públicas de configuración

Las variables se definen en el `.env` de la raíz (Next.js reenvía automáticamente todas las `NEXT_PUBLIC_*`) o en `apps/web/.env.local`. Se leen al compilar.

| Variable | Valor por defecto | Descripción |
|---|---|---|
| `NEXT_PUBLIC_AUTH_METHODS` | `passkey,password,email_otp,magic_link,anonymous` | Lista separada por comas de métodos sin terceros activos. Valores admitidos: `passkey`, `password`, `email_otp`, `magic_link`, `anonymous`, `web3_ethereum`, `web3_solana` (o el alias `web3` para ambos). Usa `none` para ocultarlos todos. |
| `NEXT_PUBLIC_AUTH_PROVIDERS` | *(vacío)* | Lista separada por comas de proveedores OAuth externos configurados en Supabase (por ejemplo `github` o `google,discord,github`). |
| `NEXT_PUBLIC_AUTH_SHOW_UPCOMING` | `0` (ocultos) | Con `1` (o `true`), muestra los proveedores OAuth no configurados dentro de «Más opciones», deshabilitados y etiquetados como «Próximamente», con Apple al final. |
| `NEXT_PUBLIC_AUTH_WORKOS_CONNECTION` | *(vacío)* | Identificador público de conexión SSO si activas `workos`. |

## Métodos sin consolas externas (ajustes exactos de Supabase)

Ninguno de estos métodos necesita registrar una app en Google, Meta, Apple u otro tercero. Solo requieren activar el ajuste correspondiente en el proyecto de Supabase (Dashboard o [Management API](https://supabase.com/docs/reference/api/v1-update-auth-service-config) `PATCH /v1/projects/{ref}/config/auth`).

| Método (`NEXT_PUBLIC_AUTH_METHODS`) | API en `@supabase/supabase-js` | Dashboard de Supabase | Clave(s) exactas en Management API (`PATCH /v1/projects/{ref}/config/auth`) | Notas |
|---|---|---|---|---|
| `passkey` | `auth.signInWithPasskey()` / `auth.registerPasskey()` | **Authentication → Passkeys → Enable Passkey authentication** | `passkey_enabled: true`, `webauthn_rp_id`, `webauthn_rp_display_name`, `webauthn_rp_origins` | Nativo desde `@supabase/supabase-js` ≥ 2.105 (activado por defecto en v2.120). `webauthn_rp_id` debe ser el dominio sin esquema ni puerto (p. ej. `localhost` o `app.tudominio.com`). Si además quieres WebAuthn como segundo factor MFA, activa `mfa_web_authn_enroll_enabled: true` y `mfa_web_authn_verify_enabled: true`. |
| `password` | `auth.signInWithPassword()` / `auth.signUp()` | **Authentication → Sign In / Providers → Email** | `external_email_enabled: true` | Activo por defecto en Supabase. |
| `email_otp` | `auth.signInWithOtp()` + `auth.verifyOtp({ email, token, type: "email" })` | **Authentication → Email Templates → Magic Link / Confirm signup** | `external_email_enabled: true`, `mailer_otp_length: 6`, `mailer_otp_exp: 3600`, `mailer_templates_magic_link_content` | Asegúrate de incluir `{{ .Token }}` en la plantilla de correo (puedes mantener también `{{ .ConfirmationURL }}` para que código y enlace funcionen a la vez). |
| `magic_link` | `auth.signInWithOtp({ options: { emailRedirectTo } })` | **Authentication → Sign In / Providers → Email** | `external_email_enabled: true`, `mailer_templates_magic_link_content` | Conserva `{{ .ConfirmationURL }}` en la plantilla y abre el enlace en el mismo navegador (flujo PKCE). |
| `anonymous` | `auth.signInAnonymously()` | **Authentication → Sign In / Providers → User Signups → Allow anonymous sign-ins** | `external_anonymous_users_enabled: true` | Crea una sesión real autenticada con el claim JWT `is_anonymous: true`. El usuario puede convertir la cuenta más adelante con `auth.updateUser({ email, password })` o `auth.linkIdentity({ provider })` sin perder sus datos. |
| `web3_ethereum` | `auth.signInWithWeb3({ chain: "ethereum" })` | **Authentication → Sign In / Providers → Web3 Wallet (Ethereum)** | `external_web3_ethereum_enabled: true` | Estándar EIP-4361 (SIWE) sin consola externa ni coste. Requiere extensión de cartera Ethereum en el navegador (MetaMask, Rabby, etc.). Opcional en `NEXT_PUBLIC_AUTH_METHODS`. |
| `web3_solana` | `auth.signInWithWeb3({ chain: "solana" })` | **Authentication → Sign In / Providers → Web3 Wallet (Solana)** | `external_web3_solana_enabled: true` | Estándar SIWS sin consola externa ni coste. Requiere extensión de cartera Solana (Phantom, Solflare, etc.). Opcional en `NEXT_PUBLIC_AUTH_METHODS`. |

### Ejemplo de activación vía Management API

```bash
curl -X PATCH "https://api.supabase.com/v1/projects/$PROJECT_REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "external_email_enabled": true,
    "mailer_otp_length": 6,
    "external_anonymous_users_enabled": true,
    "passkey_enabled": true,
    "webauthn_rp_display_name": "Marketing OS",
    "webauthn_rp_id": "tu-dominio.com",
    "webauthn_rp_origins": "https://tu-dominio.com",
    "external_web3_ethereum_enabled": true,
    "external_web3_solana_enabled": true
  }'
```

> En desarrollo local con `http://localhost:3000`, usa `"webauthn_rp_id": "localhost"` y `"webauthn_rp_origins": "http://localhost:3000"`. En producción, cambiar `webauthn_rp_id` después de registrar passkeys invalida las credenciales existentes.

Referencias oficiales de Supabase: [Passkeys](https://supabase.com/docs/guides/auth/passkeys) · [Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous) · [Email OTP / Magic Link](https://supabase.com/docs/guides/auth/auth-email-passwordless) · [Sign in with Web3](https://supabase.com/docs/guides/auth/auth-web3).

## Proveedores OAuth externos (requieren consola de terceros)

1. En Supabase, abre **Authentication → URL Configuration**. Establece la URL pública de Marketing OS como **Site URL**. En **Redirect URLs**, autoriza `https://<dominio-de-la-app>/auth/callback` y, para recuperación de contraseña, `https://<dominio-de-la-app>/auth/login?recovery=update`. Añade sus equivalentes de desarrollo cuando corresponda. Si tu configuración verifica también el query string del callback, autoriza `/auth/callback?**` en ese mismo origen para los parámetros `next` y `mode`.
2. En la consola de cada proveedor, registra el callback que muestra Supabase, normalmente `https://<proyecto>.supabase.co/auth/v1/callback`. La aplicación y el proveedor usan callbacks distintos.
3. En **Authentication → Sign In / Providers**, activa el proveedor, pega las credenciales de su consola y guarda. Los secretos del proveedor se guardan en Supabase.
4. Añade el identificador del proveedor a `NEXT_PUBLIC_AUTH_PROVIDERS` (por ejemplo `NEXT_PUBLIC_AUTH_PROVIDERS=github,google,discord`), reconstruye y vuelve a desplegar.

### Google

En [Google Auth Platform](https://console.cloud.google.com/auth/overview), configura **Branding**, **Audience** y, si usas modo de pruebas, los usuarios de prueba. En **Clients**, crea un cliente **Web application**, añade el origen de la aplicación a **Authorized JavaScript origins** y el callback de Supabase a **Authorized redirect URIs**. Pega **Client ID** y **Client secret** en Google dentro de Supabase. [Guía de Supabase para Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

### Discord

En [Discord Developer Portal](https://discord.com/developers/applications), crea una aplicación y abre **OAuth2**. Añade el callback de Supabase en **Redirects**. Copia **Client ID** y genera el **Client Secret**. Pega ambos en Discord dentro de Supabase. [Guía de Supabase para Discord](https://supabase.com/docs/guides/auth/social-sign-in/auth-discord).

### Catálogo de proveedores OAuth

| Variable | Dónde crear la aplicación | Qué pegar o configurar en Supabase |
|---|---|---|
| `github` | [GitHub Developer settings](https://github.com/settings/developers) → OAuth Apps → New OAuth App | Client ID y Client secret. Registra el callback de Supabase en Authorization callback URL. |
| `azure` | [Microsoft Entra](https://entra.microsoft.com/) → App registrations → New registration. Agrega el callback como plataforma Web y crea el secreto | Application (client) ID, **valor** del client secret y URL del tenant si restringes el acceso a una organización. |
| `bitbucket` | [Bitbucket](https://bitbucket.org/) → Workspace settings → OAuth consumers. Selecciona Account: Read y Email: Read | Key y Secret. |
| `facebook` | [Meta for Developers](https://developers.facebook.com/apps/) → crea una app con Facebook Login y añade el callback a Valid OAuth Redirect URIs | App ID y App Secret. Completa la revisión de Meta si el acceso va a salir del modo de desarrollo. |
| `figma` | [Figma Developer](https://www.figma.com/developers/apps) → Create new app → configura el callback y el permiso `current_user:read` | Client ID y Client Secret. Publica o limita el uso al equipo admitido por Figma. |
| `gitlab` | [GitLab Applications](https://gitlab.com/-/user_settings/applications) → Add new application. Marca `read_user` y configura el redirect | Application ID y Secret. En GitLab propio, indica también su URL. |
| `kakao` | [Kakao Developers](https://developers.kakao.com/console/app) → crea una aplicación y activa Kakao Login. Configura el callback y el consentimiento de correo | REST API Key y Client Secret de Kakao Login. |
| `keycloak` | Consola de Keycloak → realm → Clients → crea un cliente OpenID Connect con Client authentication y Standard flow. Registra el callback | Client ID, Client Secret y URL completa del realm. |
| `linkedin_oidc` | [LinkedIn Developers](https://www.linkedin.com/developers/apps) → crea una app y solicita **Sign In with LinkedIn using OpenID Connect** en Products. Añade el callback en Auth | Client ID y Client Secret en LinkedIn (OIDC). `linkedin` queda reservado a proyectos con el proveedor clásico aún habilitado. |
| `notion` | [Notion Integrations](https://www.notion.so/profile/integrations) → crea una integración pública y registra el redirect en su configuración OAuth | OAuth Client ID y OAuth Client Secret. |
| `slack_oidc` | [Slack API](https://api.slack.com/apps) → Create New App → OAuth & Permissions → Redirect URLs. Configura Sign in with Slack con `openid`, `email` y `profile` | Client ID y Client Secret de Basic Information en Slack (OIDC). Usa `slack` únicamente con una app clásica habilitada. |
| `spotify` | [Spotify Dashboard](https://developer.spotify.com/dashboard) → Create app → Redirect URIs. Añade usuarios de prueba si la app está en modo de desarrollo | Client ID y Client Secret. |
| `twitch` | [Twitch Developer Console](https://dev.twitch.tv/console/apps) → Register Your Application → OAuth Redirect URLs | Client ID y Client Secret. |
| `workos` | [WorkOS Dashboard](https://dashboard.workos.com/) → configura el redirect y crea la conexión SSO o social | Client ID y API Key. Define también el identificador público de la conexión en `NEXT_PUBLIC_AUTH_WORKOS_CONNECTION`. |
| `x` | [X Developer Console](https://developer.x.com/) → Project → App → User authentication settings → OAuth 2.0, aplicación web, callback de Supabase y permiso para solicitar el correo | OAuth 2.0 Client ID y Client Secret. |
| `twitter` | User authentication settings de X → OAuth 1.0a. Activa acceso de lectura y permiso para solicitar correo | API Key y API Key Secret en Twitter heredado. Para configuraciones nuevas usa `x`. |
| `zoom` | [Zoom App Marketplace](https://marketplace.zoom.us/) → Develop → Build App → General App, autorización gestionada por usuario. Registra y autoriza el callback en OAuth | Client ID y Client Secret. Configura permisos para leer el perfil del usuario. |
| `apple` *(al final; requiere cuenta Apple Developer de pago)* | [Apple Developer](https://developer.apple.com/account/resources/identifiers/list) → habilita Sign in with Apple en App ID, crea un Services ID y autoriza el dominio y Return URL | Services ID y JWT de cliente firmado con el Team ID, Key ID y la clave privada de Sign in with Apple. Renueva el JWT antes de su vencimiento. |

Para ajustes específicos del proveedor, consulta el [índice de guías de Supabase](https://supabase.com/docs/guides/auth/social-login).

### Servidores propios y proveedores personalizados

- **Snapchat** (`snapchat`). En [Snap Kit Developer Portal](https://kit.snapchat.com/), crea un proyecto de Login Kit, registra el callback y copia sus credenciales confidenciales. Configura Client ID y Secret con `GOTRUE_EXTERNAL_SNAPCHAT_*` en una instancia que admita ese proveedor. Comprueba los requisitos de correo de esa instancia.
- **Fly.io** (`fly`). Usa las credenciales OAuth de integración que proporcione Fly.io y habilita `GOTRUE_EXTERNAL_FLY_*` en el servidor propio que lo admita. Este identificador está en el SDK y en la configuración del servidor, fuera del catálogo social alojado.
- **OAuth/OIDC personalizado** (`custom:<slug>`). Crea la aplicación con tu proveedor y autoriza el callback de Supabase. Registra un Custom OAuth/OIDC Provider en Supabase con ese identificador, credenciales y URL de emisor o endpoints. Añade el identificador exacto a la lista pública de la aplicación. Supabase admite hasta 50 caracteres incluido el prefijo `custom:` y usa minúsculas, números, guiones y dos puntos.

[Configuración self-hosted de Supabase](https://supabase.com/docs/guides/self-hosting/self-hosted-oauth) · [Configuración de proveedores personalizados](https://supabase.com/docs/guides/auth/custom-oauth-providers)

## Correo y despliegue público

- Habilita **Email** en Supabase para contraseña, código OTP de 6 dígitos y enlaces mágicos. Conserva `{{ .Token }}` y `{{ .ConfirmationURL }}` en las plantillas correspondientes y configura SMTP para envíos a usuarios reales. Abre los enlaces en el mismo navegador que inició el flujo PKCE.
- En el despliegue público, configura `NEXT_PUBLIC_SITE_URL` con el origen canónico para el sitemap, Open Graph y las URLs canónicas. También se admite la URL de producción que proporciona Vercel.
- Completa los marcadores de [configuración legal](../apps/web/app/legal/config.ts). Puedes pasar `LEGAL_CONTROLLER_NAME`, `LEGAL_CONTROLLER_ADDRESS`, `LEGAL_CONTACT_EMAIL` y `LEGAL_STORAGE_REGION` durante el build.
- Las marcas de inicio de sesión se sirven desde SVG locales. Se obtuvieron de [Simple Icons](https://github.com/simple-icons/simple-icons) y [SVGL](https://github.com/pheralb/svgl). Los logotipos pertenecen a sus titulares.
