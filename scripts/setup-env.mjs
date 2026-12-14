// Crea/completa .env a partir de .env.example generando secretos aleatorios para desarrollo.
import fs from 'node:fs';
import crypto from 'node:crypto';

const GENERATED = ['DB_OWNER_PASSWORD', 'KEYCLOAK_ADMIN_PASSWORD', 'DB_APP_PASSWORD', 'JWT_SECRET', 'INTERNAL_SERVICE_TOKEN', 'KEYCLOAK_DEMO_PASSWORD'];
const example = fs.readFileSync('.env.example', 'utf8');
const current = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '';
const have = Object.fromEntries(current.split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

const out = example
  .split('\n')
  .map((line) => {
    const m = /^([A-Z_]+)=(.*)$/.exec(line);
    if (!m) return line;
    const [, k, v] = m;
    if (have[k]) return `${k}=${have[k]}`;
    if (GENERATED.includes(k) && !v) return `${k}=${crypto.randomBytes(24).toString('hex')}`;
    return line;
  })
  .join('\n');
// Conserva variables extra que existían en .env
const extra = Object.keys(have).filter((k) => !new RegExp(`^${k}=`, 'm').test(example)).map((k) => `${k}=${have[k]}`);
fs.writeFileSync('.env', out + (extra.length ? `\n# Variables locales adicionales\n${extra.join('\n')}\n` : ''), { mode: 0o600 });
console.log('✓ .env listo (secretos de desarrollo generados; .env está en .gitignore)');
