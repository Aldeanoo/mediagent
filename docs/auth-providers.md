# Configurar el acceso a Marketing OS

1. En Supabase, abre **Authentication → URL Configuration**. Establece la URL pública de Marketing OS como **Site URL**. En **Redirect URLs**, autoriza `https://<dominio-de-la-app>/auth/callback` y, para recuperación de contraseña, `https://<dominio-de-la-app>/auth/login?recovery=update`. Añade sus equivalentes de desarrollo cuando corresponda. Si tu configuración verifica también el query string del callback, autoriza `/auth/callback?**` en ese mismo origen para los parámetros `next` y `mode`.
2. En la consola de cada proveedor, registra el callback que muestra Supabase, normalmente `https://<proyecto>.supabase.co/auth/v1/callback`. La aplicación y el proveedor usan callbacks distintos.
3. En **Authentication → Sign In / Providers**, activa el proveedor, pega las credenciales de su consola y guarda. Los secretos del proveedor se guardan en Supabase.
4. En el entorno de Next.js o en `apps/web/.env.local`, define las variables públicas de Supabase que utiliza el repo y, por ejemplo, `NEXT_PUBLIC_AUTH_PROVIDERS=google,discord`. Reconstruye y vuelve a desplegar. La lista se lee al compilar. Con la lista vacía se ofrecen correo y contraseña o enlace mágico.

## Google

En [Google Auth Platform](https://console.cloud.google.com/auth/overview), configura **Branding**, **Audience** y, si usas modo de pruebas, los usuarios de prueba. En **Clients**, crea un cliente **Web application**, añade el origen de la aplicación a **Authorized JavaScript origins** y el callback de Supabase a **Authorized redirect URIs**. Pega **Client ID** y **Client secret** en Google dentro de Supabase. [Guía de Supabase para Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## Discord

En [Discord Developer Portal](https://discord.com/developers/applications), crea una aplicación y abre **OAuth2**. Añade el callback de Supabase en **Redirects**. Copia **Client ID** y genera el **Client Secret**. Pega ambos en Discord dentro de Supabase. [Guía de Supabase para Discord](https://supabase.com/docs/guides/auth/social-sign-in/auth-discord).

## Otros proveedores

| Variable | Dónde crear la aplicación | Qué pegar o configurar en Supabase |
|---|---|---|
| `github` | [GitHub Developer settings](https://github.com/settings/developers) → OAuth Apps → New OAuth App | Client ID y Client secret. Registra el callback de Supabase en Authorization callback URL. |
| `apple` | [Apple Developer](https://developer.apple.com/account/resources/identifiers/list) → habilita Sign in with Apple en App ID, crea un Services ID y autoriza el dominio y Return URL | Services ID y JWT de cliente firmado con el Team ID, Key ID y la clave privada de Sign in with Apple. Renueva el JWT antes de su vencimiento. |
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

Para ajustes específicos del proveedor, consulta el [índice de guías de Supabase](https://supabase.com/docs/guides/auth/social-login).

### Servidores propios y proveedores personalizados

- **Snapchat** (`snapchat`). En [Snap Kit Developer Portal](https://kit.snapchat.com/), crea un proyecto de Login Kit, registra el callback y copia sus credenciales confidenciales. Configura Client ID y Secret con `GOTRUE_EXTERNAL_SNAPCHAT_*` en una instancia que admita ese proveedor. Comprueba los requisitos de correo de esa instancia.
- **Fly.io** (`fly`). Usa las credenciales OAuth de integración que proporcione Fly.io y habilita `GOTRUE_EXTERNAL_FLY_*` en el servidor propio que lo admita. Este identificador está en el SDK y en la configuración del servidor, fuera del catálogo social alojado.
- **OAuth/OIDC personalizado** (`custom:<slug>`). Crea la aplicación con tu proveedor y autoriza el callback de Supabase. Registra un Custom OAuth/OIDC Provider en Supabase con ese identificador, credenciales y URL de emisor o endpoints. Añade el identificador exacto a la lista pública de la aplicación. Supabase admite hasta 50 caracteres incluido el prefijo `custom:` y usa minúsculas, números, guiones y dos puntos.

[Configuración self-hosted de Supabase](https://supabase.com/docs/guides/self-hosting/self-hosted-oauth) · [Configuración de proveedores personalizados](https://supabase.com/docs/guides/auth/custom-oauth-providers)

## Correo y despliegue público

- Habilita **Email** en Supabase para contraseña y enlaces mágicos. Conserva `{{ .ConfirmationURL }}` en las plantillas correspondientes y configura SMTP para envíos a usuarios reales. Abre los enlaces en el mismo navegador que inició el flujo PKCE.
- En el despliegue público, configura `NEXT_PUBLIC_SITE_URL` con el origen canónico para el sitemap, Open Graph y las URLs canónicas. También se admite la URL de producción que proporciona Vercel.
- Completa los marcadores de [configuración legal](../apps/web/app/legal/config.ts). Puedes pasar `LEGAL_CONTROLLER_NAME`, `LEGAL_CONTROLLER_ADDRESS`, `LEGAL_CONTACT_EMAIL` y `LEGAL_STORAGE_REGION` durante el build.
- Las marcas de inicio de sesión se sirven desde SVG locales. Se obtuvieron de [Simple Icons](https://github.com/simple-icons/simple-icons) y [SVGL](https://github.com/pheralb/svgl). Los logotipos pertenecen a sus titulares.
