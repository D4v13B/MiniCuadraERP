import { ingest } from './rag.js';
import { env } from './env.js';
import { getProvider } from './llm.js';

const dir = process.argv[2] ?? env.guidesDir;
console.log(`Indexando ${dir} con el proveedor "${getProvider().name}"…`);
const stats = await ingest(dir);
console.log(`✓ ${stats.documents} documentos, ${stats.chunks} fragmentos (${stats.skipped} sin cambios)`);
process.exit(0);
