# Guía para TI y administración

## Seguridad
- Cada usuario tiene un rol por empresa. Los datos de una empresa no son visibles desde otra: la base de datos lo garantiza con Row Level Security.
- Las contraseñas se guardan con argon2id. Las sesiones duran 15 minutos y se renuevan con un refresh token rotativo.
- El inicio de sesión corporativo (SSO) usa OIDC.

## API keys
En Administración → API keys cree una clave para una integración. Elija solo los permisos necesarios; nunca puede delegar permisos que usted no tiene. El secreto se muestra **una sola vez**. Revoque las claves que ya no se usen.

## Auditoría
Administración → Auditoría muestra cada cambio con su usuario, acción, entidad y **canal**: `ui` (pantalla), `api_key` (integración), `mcp` (agente externo vía MCP) o `ai` (asistente, con su confirmación).
