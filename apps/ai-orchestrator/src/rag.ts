import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { DATABASE_URL_OWNER, withTenantTx, sql } from '@cuadra/db';
import { getProvider } from './llm.js';

export interface Chunk {
  heading: string;
  content: string;
}

const MAX = 3200;
const OVERLAP = 400;

/** Divide markdown por encabezados ##/### y luego por tamaño (SPEC-06 §RAG). */
export function chunkMarkdown(md: string, title: string): Chunk[] {
  const out: Chunk[] = [];
  const sections = md.split(/^(?=#{2,3} )/m);
  for (const sec of sections) {
    const m = /^(#{2,3}) (.+)$/m.exec(sec);
    const heading = m && sec.startsWith(m[0]) ? `${title} › ${m[2].trim()}` : title;
    const body = sec.trim();
    if (!body || /^#\s/.test(body) && body.split('\n').length < 2) continue;
    for (let i = 0; i < body.length; i += MAX - OVERLAP) {
      out.push({ heading, content: body.slice(i, i + MAX) });
      if (i + MAX >= body.length) break;
    }
  }
  return out;
}

function listMarkdown(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name.startsWith('.') ? [] : listMarkdown(p);
    return e.name.endsWith('.md') ? [p] : [];
  });
}

/** Ingesta idempotente (hash por documento). Corre con el rol owner: solo él escribe el corpus global. */
export async function ingest(dir: string, tenantId: string | null = null) {
  const db = new pg.Client({ connectionString: DATABASE_URL_OWNER });
  await db.connect();
  const stats = { documents: 0, chunks: 0, skipped: 0 };
  try {
    for (const file of listMarkdown(dir)) {
      const md = fs.readFileSync(file, 'utf8');
      const source = path.relative(dir, file);
      const title = /^# (.+)$/m.exec(md)?.[1]?.trim() ?? source;
      const hash = crypto.createHash('sha256').update(md).digest('hex');
      const prev = await db.query('SELECT id, content_hash FROM ai_documents WHERE tenant_id IS NOT DISTINCT FROM $1 AND source = $2', [tenantId, source]);
      if (prev.rows[0]?.content_hash === hash) {
        stats.skipped++;
        continue;
      }
      const chunks = chunkMarkdown(md, title);
      const vectors = await getProvider().embed(chunks.map((c) => `${c.heading}\n${c.content}`));
      await db.query('BEGIN');
      if (prev.rows[0]) await db.query('DELETE FROM ai_documents WHERE id = $1', [prev.rows[0].id]);
      const d = await db.query('INSERT INTO ai_documents (tenant_id, source, title, content_hash) VALUES ($1,$2,$3,$4) RETURNING id', [tenantId, source, title, hash]);
      for (let i = 0; i < chunks.length; i++) {
        await db.query('INSERT INTO ai_chunks (document_id, tenant_id, heading, content, embedding) VALUES ($1,$2,$3,$4,$5::vector)', [
          d.rows[0].id, tenantId, chunks[i].heading, chunks[i].content, `[${vectors[i].join(',')}]`,
        ]);
      }
      await db.query('COMMIT');
      stats.documents++;
      stats.chunks += chunks.length;
    }
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await db.end();
  }
  return stats;
}

export interface Citation {
  n: number;
  source: string;
  title: string;
  heading: string;
  score: number;
  excerpt: string;
}

/** Recuperación top-k por coseno con RLS (globales + del tenant). */
export async function retrieve(query: string, tenantId: string, k = 5, minScore = Number(process.env.AI_RAG_MIN_SCORE ?? (getProvider().name === 'openai' ? 0.45 : 0.3))): Promise<Array<Citation & { content: string }>> {
  const [v] = await getProvider().embed([query]);
  const rows = await withTenantTx({ tenantId }, (t) =>
    t.execute(sql`
      SELECT d.source, d.title, c.heading, c.content, 1 - (c.embedding <=> ${`[${v.join(',')}]`}::vector) AS score
      FROM ai_chunks c JOIN ai_documents d ON d.id = c.document_id
      ORDER BY c.embedding <=> ${`[${v.join(',')}]`}::vector LIMIT ${k}`),
  );
  return rows.rows
    .filter((r) => Number(r.score) >= minScore)
    .map((r, i) => ({
      n: i + 1,
      source: String(r.source),
      title: String(r.title),
      heading: String(r.heading),
      score: Math.round(Number(r.score) * 1000) / 1000,
      content: String(r.content),
      excerpt: String(r.content).replace(/\s+/g, ' ').slice(0, 220),
    }));
}
