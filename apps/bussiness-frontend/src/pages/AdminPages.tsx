import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Copy, KeyRound, Plus, ShieldOff, Sparkles } from 'lucide-react';
import { ApiKeyInput } from '@cuadra/shared';
import { useAuth } from '../auth/AuthContext';
import { api, qs } from '../lib/api';
import { fieldErrors } from '../lib/forms';
import { formatDateTime } from '../lib/format';
import { INVALIDATES, useApiMutation, useApiQuery } from '../lib/queries';
import { OPTIONAL_MODULE_LABELS } from '../lib/menu';
import type { ApiKey, ApiKeyCreated, AuditRow, List } from '../lib/types';
import { Badge, Button, Card, EmptyState, InlineError, Modal, PageHeader, QueryView, SelectInput, TableWrap, TextInput, cx } from '../components/ui';
import { Pager } from '../components/Pager';
import { useToast } from '../components/toast';

/* -------------------------------- API keys -------------------------------- */

export function ApiKeysPage() {
  const toast = useToast();
  const list = useApiQuery<List<ApiKey>>('/admin/api-keys');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const revoke = useApiMutation(
    (k: ApiKey) => api.del<ApiKey>(`/admin/api-keys/${k.id}`),
    [...INVALIDATES.apiKeys],
    (_r, k) => {
      toast.success(`API key "${k.name}" revocada`);
      setRevoking(null);
    },
  );

  return (
    <>
      <PageHeader
        title="API keys"
        subtitle="Credenciales para integraciones (encabezado X-API-Key). Solo pueden tener permisos que usted ya tiene."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)} icon={<Plus className="size-4" aria-hidden />}>
            Nueva API key
          </Button>
        }
      />
      <Card>
        <QueryView query={list} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="Aún no hay API keys" />}>
          {(d) => (
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Prefijo</th>
                    <th>Permisos</th>
                    <th>Creada</th>
                    <th>Último uso</th>
                    <th>Estado</th>
                    <th className="w-24">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((k) => (
                    <tr key={k.id} className={k.revokedAt ? 'text-slate-400' : ''}>
                      <td className="font-medium">{k.name}</td>
                      <td className="font-mono text-xs">ck_{k.prefix}_…</td>
                      <td>
                        <div className="flex max-w-md flex-wrap gap-1">
                          {k.permissions.map((p) => (
                            <Badge key={p}>{p}</Badge>
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">{formatDateTime(k.createdAt)}</td>
                      <td className="whitespace-nowrap">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : 'Nunca'}</td>
                      <td>{k.revokedAt ? <Badge tone="red">Revocada</Badge> : <Badge tone="green">Activa</Badge>}</td>
                      <td>
                        {!k.revokedAt && (
                          <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setRevoking(k)} icon={<ShieldOff className="size-3.5" aria-hidden />}>
                            Revocar
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </QueryView>
      </Card>

      {creating && (
        <CreateKeyModal
          onClose={() => setCreating(false)}
          onCreated={(k) => {
            setCreating(false);
            setCreated(k);
          }}
        />
      )}
      {created && <SecretModal created={created} onClose={() => setCreated(null)} />}
      {revoking && (
        <Modal
          open
          onClose={() => !revoke.isPending && setRevoking(null)}
          title="Revocar API key"
          footer={
            <>
              <Button onClick={() => setRevoking(null)} disabled={revoke.isPending}>
                Volver
              </Button>
              <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate(revoking)}>
                Revocar
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700">
            Las integraciones que usen <strong>{revoking.name}</strong> (<span className="font-mono">ck_{revoking.prefix}_…</span>) dejarán de funcionar de inmediato.
          </p>
          <div className="mt-3">
            <InlineError error={revoke.error} />
          </div>
        </Modal>
      )}
    </>
  );
}

function CreateKeyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (k: ApiKeyCreated) => void }) {
  const { me } = useAuth();
  // Solo se ofrecen los permisos que el usuario tiene (la API valida igual BR-RBAC-003).
  const available = (me?.permissions ?? []).filter((p) => p !== 'admin:api_keys' && p !== 'admin:users');
  const [name, setName] = useState('');
  const [perms, setPerms] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useApiMutation((body: unknown) => api.post<ApiKeyCreated>('/admin/api-keys', body), [...INVALIDATES.apiKeys], onCreated);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = ApiKeyInput.safeParse({ name, permissions: perms });
    if (!parsed.success) {
      const f = fieldErrors(parsed.error);
      if (f.permissions) f.permissions = 'Seleccione al menos un permiso';
      return setErrors(f);
    }
    setErrors({});
    create.mutate(parsed.data);
  }

  const toggle = (p: string) => setPerms((ps) => (ps.includes(p) ? ps.filter((x) => x !== p) : [...ps, p]));
  const readOnly = available.filter((p) => p.endsWith(':read'));

  return (
    <Modal
      open
      onClose={onClose}
      title="Nueva API key"
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" form="api-key-form" loading={create.isPending}>
            Crear
          </Button>
        </>
      }
    >
      <form id="api-key-form" onSubmit={onSubmit} className="space-y-3" noValidate>
        <TextInput label="Nombre" placeholder="Ej.: Integración e-commerce" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} required />
        <fieldset>
          <legend className="mb-1 flex w-full items-center justify-between text-xs font-medium text-slate-600">
            Permisos
            <span className="flex gap-2">
              <button type="button" className="text-brand-700 hover:underline" onClick={() => setPerms(readOnly)}>
                Solo lectura
              </button>
              <button type="button" className="text-brand-700 hover:underline" onClick={() => setPerms([])}>
                Ninguno
              </button>
            </span>
          </legend>
          <div className="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto rounded-md border border-slate-200 p-2 sm:grid-cols-2">
            {available.map((p) => (
              <label key={p} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" className="size-4 accent-brand-600" checked={perms.includes(p)} onChange={() => toggle(p)} />
                <span className="font-mono text-xs">{p}</span>
              </label>
            ))}
          </div>
          {errors.permissions && (
            <p role="alert" className="mt-1 text-xs text-red-600">
              {errors.permissions}
            </p>
          )}
        </fieldset>
        <InlineError error={create.error} />
      </form>
    </Modal>
  );
}

function SecretModal({ created, onClose }: { created: ApiKeyCreated; onClose: () => void }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(created.secret);
      setCopied(true);
      toast.success('Secreto copiado al portapapeles');
    } catch {
      toast.info('No se pudo copiar automáticamente: seleccione el texto y cópielo.');
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`API key "${created.name}" creada`}
      footer={
        <Button variant="primary" onClick={onClose}>
          Ya lo guardé
        </Button>
      }
    >
      <div className="mb-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
        <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
        Copie el secreto ahora. Por seguridad no se volverá a mostrar.
      </div>
      <label htmlFor="api-key-secret" className="text-xs font-medium text-slate-600">
        Secreto
      </label>
      <div className="mt-1 flex gap-2">
        <input id="api-key-secret" readOnly value={created.secret} onFocus={(e) => e.currentTarget.select()} className="input-erp font-mono text-xs" />
        <Button onClick={() => void copy()} icon={<Copy className="size-4" aria-hidden />}>
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
    </Modal>
  );
}

/* ------------------------------- Auditoría ------------------------------- */

const CHANNELS: Record<string, { label: string; tone: 'slate' | 'brand' | 'violet' | 'amber' | 'blue' }> = {
  ui: { label: 'UI', tone: 'slate' },
  api_key: { label: 'API key', tone: 'blue' },
  mcp: { label: 'MCP', tone: 'violet' },
  ai: { label: 'IA', tone: 'brand' },
  system: { label: 'Sistema', tone: 'amber' },
};
const ENTITIES = ['third_party', 'product', 'inventory_movement', 'sales_order', 'invoice', 'journal_entry', 'period', 'api_key'];
const ACTIONS: Record<string, string> = {
  create: 'Crear',
  update: 'Actualizar',
  confirm: 'Confirmar',
  cancel: 'Cancelar',
  invoice: 'Facturar',
  send: 'Enviar',
  post: 'Postear',
  reverse: 'Reversar',
  close: 'Cerrar',
  revoke: 'Revocar',
};
const AUDIT_LIMIT = 50;

export function AuditPage() {
  const [entity, setEntity] = useState('');
  const [channel, setChannel] = useState('');
  const [offset, setOffset] = useState(0);
  const q = useApiQuery<List<AuditRow>>(`/audit-log${qs({ entity, channel, limit: AUDIT_LIMIT, offset })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader title="Bitácora de auditoría" subtitle="Cada cambio registra quién, cuándo y por qué canal (UI, API key, MCP o IA)" />
      <Card>
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
          <SelectInput
            label="Canal"
            className="w-40"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">Todos</option>
            {Object.entries(CHANNELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            label="Entidad"
            className="w-48"
            value={entity}
            onChange={(e) => {
              setEntity(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">Todas</option>
            {ENTITIES.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </SelectInput>
        </div>
        <QueryView query={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="Sin registros con estos filtros" />}>
          {(d) => (
            <>
              <TableWrap>
                <table className="table-erp">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Canal</th>
                      <th>Acción</th>
                      <th>Entidad</th>
                      <th>ID entidad</th>
                      <th>Usuario</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((r) => {
                      const ch = CHANNELS[r.channel] ?? { label: r.channel, tone: 'slate' as const };
                      return (
                        <tr key={r.id}>
                          <td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                          <td>
                            <Badge tone={ch.tone}>{ch.label}</Badge>
                          </td>
                          <td>{ACTIONS[r.action] ?? r.action}</td>
                          <td className="font-mono text-xs">{r.entity}</td>
                          <td className="font-mono text-xs text-slate-500" title={r.entityId ?? undefined}>
                            {r.entityId ? `${r.entityId.slice(0, 8)}…` : '—'}
                          </td>
                          <td className="font-mono text-xs text-slate-500" title={r.userId ?? undefined}>
                            {r.userId ? `${r.userId.slice(0, 8)}…` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
              <Pager offset={offset} limit={AUDIT_LIMIT} total={d.total} count={d.data.length} onChange={setOffset} />
            </>
          )}
        </QueryView>
      </Card>
    </>
  );
}

/* --------------------------- Módulos opcionales --------------------------- */

export function ComingSoonPage() {
  const { module = '' } = useParams();
  const label = OPTIONAL_MODULE_LABELS[module] ?? module;
  return (
    <div className="mx-auto max-w-lg pt-10 text-center">
      <Sparkles className="mx-auto size-10 text-brand-500" aria-hidden />
      <h1 className="mt-3 text-xl font-semibold text-slate-900">{label}: próximamente</h1>
      <p className="mt-2 text-sm text-slate-600">El módulo está incluido en su plan, pero aún no está disponible en esta versión de CuadraERP. Le avisaremos cuando se habilite.</p>
      <div className="mt-4">
        <Badge tone="brand">Próximamente</Badge>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className={cx('mx-auto max-w-lg pt-10 text-center')}>
      <h1 className="text-xl font-semibold text-slate-900">Página no encontrada</h1>
      <p className="mt-2 text-sm text-slate-600">La dirección no existe o fue movida.</p>
      <Link to="/" className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">
        Volver al tablero
      </Link>
    </div>
  );
}
