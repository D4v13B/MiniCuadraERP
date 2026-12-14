-- SPEC-04 · Permisos del rol de aplicación y Row Level Security

GRANT USAGE ON SCHEMA public TO cuadra_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cuadra_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cuadra_app;
-- BR-INV-002 / BR-AUD-002: append-only
REVOKE UPDATE, DELETE ON audit_log, stock_movements FROM cuadra_app;
-- Datos de autenticación: solo vía funciones SECURITY DEFINER
REVOKE ALL ON refresh_tokens FROM cuadra_app;
REVOKE ALL ON schema_migrations FROM cuadra_app;

-- Tablas a nivel tenant
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['companies','users','user_company_roles','ai_usage'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON tenants USING (id = app_tenant_id());

-- Tablas a nivel empresa (BR-TEN-001/003)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['branches','api_keys','third_parties','products','warehouses','stock_levels','stock_movements',
    'accounts','fiscal_periods','journal_entries','journal_lines','sales_orders','sales_order_lines','invoices','invoice_lines',
    'audit_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY company_isolation ON %I USING (tenant_id = app_tenant_id() AND company_id = app_company_id()) WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id())', t);
  END LOOP;
END $$;

-- Conversaciones IA: empresa + usuario dueño (SPEC-04)
ALTER TABLE ai_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON ai_conversations
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id() AND user_id = app_user_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id() AND user_id = app_user_id());
ALTER TABLE ai_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON ai_messages
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id() AND conversation_id IN (SELECT id FROM ai_conversations))
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id() AND conversation_id IN (SELECT id FROM ai_conversations));

-- Tool calls: además, solo el usuario dueño
ALTER TABLE ai_tool_calls ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON ai_tool_calls
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id() AND user_id = app_user_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id() AND user_id = app_user_id());

-- RAG: documentos globales (tenant_id NULL) + del tenant. Escritura solo por el owner (ingesta).
ALTER TABLE ai_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY rag_read ON ai_documents FOR SELECT USING (tenant_id IS NULL OR tenant_id = app_tenant_id());
CREATE POLICY rag_read ON ai_chunks FOR SELECT USING (tenant_id IS NULL OR tenant_id = app_tenant_id());

-- ===== Funciones de pre-autenticación (SECURITY DEFINER) =====
CREATE OR REPLACE FUNCTION auth_find_user(p_email text)
RETURNS TABLE (id uuid, tenant_id uuid, name text, password_hash text, active boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT id, tenant_id, name, password_hash, active FROM users WHERE lower(email) = lower(p_email) LIMIT 1 $$;

CREATE OR REPLACE FUNCTION auth_find_api_key(p_prefix text)
RETURNS TABLE (id uuid, tenant_id uuid, company_id uuid, user_id uuid, key_hash text, permissions text[], revoked boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RETURN QUERY SELECT k.id, k.tenant_id, k.company_id, k.user_id, k.key_hash, k.permissions, k.revoked_at IS NOT NULL
    FROM api_keys k WHERE k.prefix = p_prefix;
END $$;

-- Se llama tras verificar el hash en la aplicación
CREATE OR REPLACE FUNCTION auth_touch_api_key(p_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$ UPDATE api_keys SET last_used_at = now() WHERE id = p_id $$;

-- Solo emite tokens para usuarios activos del tenant indicado
CREATE OR REPLACE FUNCTION auth_issue_refresh_token(p_user uuid, p_tenant uuid, p_hash text, p_days integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user AND tenant_id = p_tenant AND active) THEN
    RETURN false;
  END IF;
  INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (p_user, p_hash, now() + make_interval(days => p_days));
  RETURN true;
END $$;

-- Consume (revoca) el token y devuelve el usuario si era válido
CREATE OR REPLACE FUNCTION auth_consume_refresh_token(p_hash text)
RETURNS TABLE (user_id uuid, tenant_id uuid, email text)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH t AS (
    UPDATE refresh_tokens SET revoked_at = now()
    WHERE token_hash = p_hash AND revoked_at IS NULL AND expires_at > now()
    RETURNING refresh_tokens.user_id
  )
  SELECT u.id, u.tenant_id, u.email FROM t JOIN users u ON u.id = t.user_id WHERE u.active
$$;

CREATE OR REPLACE FUNCTION auth_revoke_refresh_token(p_hash text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$ UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = p_hash AND revoked_at IS NULL $$;

REVOKE ALL ON FUNCTION auth_find_user, auth_find_api_key, auth_touch_api_key, auth_issue_refresh_token, auth_consume_refresh_token, auth_revoke_refresh_token FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user, auth_find_api_key, auth_touch_api_key, auth_issue_refresh_token, auth_consume_refresh_token, auth_revoke_refresh_token TO cuadra_app;
