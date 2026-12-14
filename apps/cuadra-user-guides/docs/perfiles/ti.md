# Guía para TI y administración

## Seguridad
- Cada usuario tiene un rol por empresa. Los datos de una empresa no son visibles desde otra: la base de datos lo garantiza con Row Level Security.
- Las contraseñas se guardan con argon2id. El token de acceso dura 15 minutos y se renueva automáticamente con un refresh token rotativo de 7 días; cerrar sesión lo revoca.
- El inicio de sesión corporativo (SSO) usa OIDC.

## API keys
En Administración → API keys cree una clave para una integración. Elija solo los permisos necesarios; nunca puede delegar permisos que usted no tiene. El secreto se muestra **una sola vez**. Revoque las claves que ya no se usen.

## Auditoría
Administración → Auditoría muestra cada cambio con su usuario, acción, entidad y **canal**: `ui` (pantalla), `api_key` (integración), `mcp` (servidor MCP de CuadraERP) o `ai` (asistente, con su confirmación). Un agente externo conectado por stdio con una API key queda auditado como `api_key`, que es la credencial que realmente usa.
