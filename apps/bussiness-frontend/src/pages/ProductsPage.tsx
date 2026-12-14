import { useState, type FormEvent } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { ProductInput, TAX_RATES } from '@cuadra/shared';
import { useAuth } from '../auth/AuthContext';
import { api, qs } from '../lib/api';
import { fieldErrors } from '../lib/forms';
import { formatMoney, formatNumber, formatPercent } from '../lib/format';
import { INVALIDATES, useApiMutation, useApiQuery, useDebounced } from '../lib/queries';
import type { List, Product } from '../lib/types';
import { Badge, Button, Card, EmptyState, Field, InlineError, Modal, PageHeader, QueryView, SearchInput, SelectInput, TableWrap, TextInput } from '../components/ui';
import { Pager } from '../components/Pager';
import { useToast } from '../components/toast';

const LIMIT = 50;

export function ProductsPage() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const dq = useDebounced(q);
  const list = useApiQuery<List<Product>>(`/products${qs({ q: dq, limit: LIMIT, offset })}`, { keepPrevious: true });
  const canWrite = can('products:write');

  return (
    <>
      <PageHeader
        title="Productos"
        subtitle="Catálogo, precios e ITBMS"
        actions={
          canWrite && (
            <Button variant="primary" onClick={() => setEditing('new')} icon={<Plus className="size-4" aria-hidden />}>
              Nuevo producto
            </Button>
          )
        }
      />
      <Card>
        <div className="border-b border-slate-200 p-3">
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setOffset(0);
            }}
            placeholder="Buscar por SKU o nombre…"
          />
        </div>
        <QueryView query={list} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title={dq ? 'Sin resultados para la búsqueda' : 'Aún no hay productos'} />}>
          {(d) => (
            <>
              <TableWrap>
                <table className="table-erp">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Nombre</th>
                      <th className="num">Precio</th>
                      <th className="num">ITBMS</th>
                      <th className="num">Costo prom.</th>
                      <th className="num">Existencia</th>
                      {canWrite && <th className="w-10"><span className="sr-only">Acciones</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((p) => (
                      <tr key={p.id}>
                        <td className="font-mono text-xs">{p.sku}</td>
                        <td className="font-medium text-slate-900">{p.name}</td>
                        <td className="num">{formatMoney(p.unitPrice)}</td>
                        <td className="num">{formatPercent(p.taxRate)}</td>
                        <td className="num">{formatMoney(p.avgCost)}</td>
                        <td className="num">{p.isStockable ? formatNumber(p.stock) : <Badge>Servicio</Badge>}</td>
                        {canWrite && (
                          <td>
                            <Button size="sm" variant="ghost" onClick={() => setEditing(p)} aria-label={`Editar ${p.name}`} icon={<Pencil className="size-3.5" aria-hidden />} />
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
      {editing && <ProductModal key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ProductModal({ initial, onClose }: { initial: Product | null; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    sku: initial?.sku ?? '',
    name: initial?.name ?? '',
    unitPrice: initial ? String(initial.unitPrice) : '',
    taxRate: String(initial?.taxRate ?? 0.07),
    isStockable: initial?.isStockable ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useApiMutation(
    (body: unknown) => (initial ? api.patch<Product>(`/products/${initial.id}`, body) : api.post<Product>('/products', body)),
    [...INVALIDATES.products],
    (r) => {
      toast.success(initial ? `Producto ${r.sku} actualizado` : `Producto ${r.sku} creado`);
      onClose();
    },
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = ProductInput.safeParse({ ...form, unitPrice: form.unitPrice === '' ? undefined : form.unitPrice });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? `Editar ${initial.sku}` : 'Nuevo producto'}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" form="product-form" loading={save.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={onSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
        <TextInput label="SKU" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} error={errors.sku} required />
        <TextInput label="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} required />
        <TextInput label="Precio unitario (USD)" type="number" min={0} step="0.01" inputMode="decimal" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} error={errors.unitPrice} required />
        <SelectInput label="Tasa de ITBMS" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} error={errors.taxRate}>
          {TAX_RATES.map((r) => (
            <option key={r} value={String(r)}>
              {formatPercent(r)}
              {r === 0 ? ' (exento)' : ''}
            </option>
          ))}
        </SelectInput>
        <Field label="Inventario" htmlFor="product-stockable" className="sm:col-span-2">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700">
            <input id="product-stockable" type="checkbox" className="size-4 accent-brand-600" checked={form.isStockable} onChange={(e) => setForm({ ...form, isStockable: e.target.checked })} />
            Controla existencias (desmarque para servicios)
          </label>
        </Field>
        <div className="sm:col-span-2">
          <InlineError error={save.error} />
        </div>
      </form>
    </Modal>
  );
}
