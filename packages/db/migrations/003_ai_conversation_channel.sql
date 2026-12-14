-- SPEC-08 · Canal de la conversación del asistente (BR-AI-007 d): 'chat' (texto) o 'voice' (modo llamada).
-- Las conversaciones existentes quedan como 'chat'. RLS y GRANTs de ai_conversations (002_rls.sql) no cambian.

ALTER TABLE ai_conversations
  ADD COLUMN channel text NOT NULL DEFAULT 'chat'
  CONSTRAINT ai_conversations_channel_check CHECK (channel IN ('chat', 'voice'));
