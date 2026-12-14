import { useState, type FormEvent } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { ThirdPartyInput } from '@cuadra/shared';
import { useAuth } from '../auth/AuthContext';
import { api, qs } from '../lib/api';
import { blankToUndefined, fieldErrors } from '../lib/forms';
import { formatMoney, formatNumber } from '../lib/format';
import { INVALIDATES, useApiMutation, useApiQuery, useDebounced } from '../lib/queries';
import type { List, ThirdParty, ThirdPartyDetail, ThirdPartyKind } from '../lib/types';
import { Badge, Button, Card, EmptyState, InlineError, Modal, PageHeader, QueryView, SearchInput, SelectInput, TableWrap, TextInput } from '../components/ui';
import { Pager } from '../components/Pager';
import { useToast } from '../components/toast';

const KIND_LABEL: Record<ThirdPartyKind, string> = { customer: 'Cliente', supplier: 'Proveedor', both: 'Cliente y proveedor' };
const LIMIT = 50;

export function ThirdPartiesPage() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<ThirdParty | 'new' | null>(null);
  const dq = useDebounced(q);
  const list = useApiQuery<List<ThirdParty>>(`/third-parties${qs({ q: dq, kind, limit: LIMIT, offset })}`, { keepPrevious: true });
  const canWrite = can('third_parties:write');

  return (
    <>
      <PageHeader
        title="Terceros"
        subtitle="Clientes y proveedores"
        actions={
          canWrite && (
            <Button variant="primary" onClick={() => setEditing('new')} icon={<Plus className="size-4" aria-hidden />}>
              Nuevo tercero
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setOffset(0);
            }}
            placeholder="Buscar por nombre o RUC…"
          />
          <SelectInput
            label="Tipo"
            className="w-44"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">Todos</option>
            <option value="customer">Clientes</option>
            <option value="supplier">Proveedores</option>
            <option value="both">Ambos</option>
          </SelectInput>
        </div>
        <QueryView query={list} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title={dq ? 'Sin resultados para la búsqueda' : 'Aún no hay terceros'} />}>
          {(d) => (
            <>
              <TableWrap>
                <table className="table-erp">
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Tipo</th>
                      <th>RUC</th>
                      <th>Correo</th>
                      <th>Teléfono</th>
                      <th className="num">Crédito</th>
                      {canWrite && <th className="w-10"><span className="sr-only">Acciones</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((t) => (
                      <tr key={t.id}>
                        <td className="font-medium text-slate-900">{t.name}</td>
                        <td>
                          <Badge tone={t.kind === 'supplier' ? 'violet' : t.kind === 'both' ? 'blue' : 'brand'}>{KIND_LABEL[t.kind] ?? t.kind}</Badge>
                        </td>
                        <td className="font-mono text-xs">{t.taxId ?? '—'}</td>
                        <td>{t.email ?? '—'}</td>
                        <td>{t.phone ?? '—'}</td>
                        <td className="num">{formatNumber(t.paymentTermsDays)} días</td>
                        {canWrite && (
                          <td>
                            <Button size="sm" variant="ghost" onClick={() => setEditing(t)} aria-label={`Editar ${t.name}`} icon={<Pencil className="size-3.5" aria-hidden />} />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
              <Pager offset={offset} limit={LIMIT} total={d.total} count={d.data.length} onChange={setOffset} />
            </>
          )}
        </QueryView>
      </Card>
      {editing && <ThirdPartyModal key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ThirdPartyModal({ initial, onClose }: { initial: ThirdParty | null; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    kind: initial?.kind ?? 'customer',
    name: initial?.name ?? '',
    taxId: initial?.taxId ?? '',
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    address: initial?.address ?? '',
    paymentTermsDays: String(initial?.paymentTermsDays ?? 30),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const detail = useApiQuery<ThirdPartyDetail>(initial ? `/third-parties/${initial.id}` : null);
  const save = useApiMutation(
    (body: unknown) => (initial ? api.patch<ThirdParty>(`/third-parties/${initial.id}`, body) : api.post<ThirdParty>('/third-parties', body)),
    [...INVALIDATES.thirdParties],
    (r) => {
      toast.success(initial ? `Tercero "${r.name}" actualizado` : `Tercero "${r.name}" creado`);
      onClose();
    },
  );

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = ThirdPartyInput.safeParse(blankToUndefined(form));
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? `Editar ${initial.name}` : 'Nuevo tercero'}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" form="third-party-form" loading={save.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      {detail.data && (
        <p className="mb-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Saldo por cobrar: <strong className="text-slate-900">{formatMoney(detail.data.receivable)}</strong> · Facturas: {formatNumber(detail.data.invoices)}
        </p>
      )}
      <form id="third-party-form" onSubmit={onSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
        <TextInput label="Nombre o razón social" className="sm:col-span-2" value={form.name} onChange={set('name')} error={errors.name} required />
        <SelectInput label="Tipo" value={form.kind} onChange={set('kind')} error={errors.kind}>
          <option value="customer">Cliente</option>
          <option value="supplier">Proveedor</option>
          <option value="both">Cliente y proveedor</option>
        </SelectInput>
        <TextInput label="RUC" value={form.taxId} onChange={set('taxId')} error={errors.taxId} />
        <TextInput label="Correo" type="email" value={form.email} onChange={set('email')} error={errors.email} />
        <TextInput label="Teléfono" type="tel" value={form.phone} onChange={set('phone')} error={errors.phone} />
        <TextInput label="Dirección" className="sm:col-span-2" value={form.address} onChange={set('address')} error={errors.address} />
        <TextInput label="Días de crédito" type="number" min={0} max={365} value={form.paymentTermsDays} onChange={set('paymentTermsDays')} error={errors.paymentTermsDays} />
        <div className="sm:col-span-2">
          <InlineError error={save.error} />
        </div>
      </form>
    </Modal>
  );
}
