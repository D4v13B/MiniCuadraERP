# SPEC-07 — Seguridad

| ID | Control | Implementación |
|---|---|---|
| SEC-01 | Contraseñas | `argon2id` (`@node-rs/argon2`) |
| SEC-02 | Tokens | JWT HS256 de acceso (15 min) con `sub, tid, email`; refresh opaco de 7 días, almacenado como hash SHA-256 y rotado en cada uso |
| SEC-03 | API keys | `ck_<prefijo8>_<secreto32>`; solo se guarda el SHA-256; permisos ⊆ los del creador; acotada a una empresa |
| SEC-04 | SSO | OIDC Authorization Code + PKCE (`openid-client`); el usuario se vincula por email verificado y debe existir en el tenant (sin auto-registro) |
| SEC-05 | Aislamiento | RLS (ver SPEC-04) + validación de `X-Company-Id` contra `user_company_roles` |
| SEC-06 | Validación | Zod en todas las entradas; los errores no exponen stack traces |
| SEC-07 | Cabeceras | `helmet`, CORS restringido a `FRONTEND_URL`, límite de body de 1 MB |
| SEC-08 | Rate limiting | Login: 10 intentos/min por IP; IA: BR-AI-004 |
| SEC-09 | Secretos | `.env` gitignored; `.env.example` solo con valores de desarrollo no sensibles (sin claves de terceros); CI sin claves reales (las pruebas de IA usan un LLM simulado) |
| SEC-10 | Auditoría | BR-AUD-001/002 |

## Fuera de alcance (MVP)
SAML 2.0: queda documentado como siguiente paso (el diagrama original lo incluye). En el MVP, el IdP corporativo se integra por OIDC; Keycloak, Entra ID y Okta exponen OIDC además de SAML.
