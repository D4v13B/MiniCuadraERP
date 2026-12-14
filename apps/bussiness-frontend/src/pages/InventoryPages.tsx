import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeftRight } from 'lucide-react';
import { InventoryMovementInput } from '@cuadra/shared';
import { useAuth } from '../auth/AuthContext';
import { api, qs } from '../lib/api';
import { blankToUndefined, fieldErrors } from '../lib/forms';
import { formatDateTime, formatMoney, formatNumber, toNumber } from '../lib/format';
import { INVALIDATES, useApiMutation, useApiQuery, useDebounced } from '../lib/queries';
import type { List, Movement, MovementResult, MovementType, Product, StockRow, ValuationRow, Warehouse } from '../lib/types';
import { Badge, Button, Card, EmptyState, InlineError, PageHeader, QueryView, SearchInput, SelectInput, TableWrap, TextInput } from '../components/ui';
import { Pager } from '../components/Pager';
import { useToast } from '../components/toast';

const TYPE_LABEL: Record<MovementType, string> = { in: 'Entrada', out: 'Salida', adjust: 'Ajuste' };
const TYPE_TONE = { in: 'green', out: 'red', adjust: 'amber' } as const;

export function StockPage() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const stock = useApiQuery<List<StockRow>>(`/inventory/stock${qs({ q: dq })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader
        title="Existencias"
        subtitle="Cantidad, costo promedio y valor por bodega"
        actions={
          can('inventory:write') && (
            <Link to="/inventario/movimiento" className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs hover:bg-brand-700">
              <ArrowLeftRight className="size-4" aria-hidden /> Registrar movimiento
            </Link>
          )
        }
      />
      <Card>
        <div className="border-b border-slate-200 p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar por SKU o nombre…" />
        </div>
        <QueryView query={stock} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="Sin existencias registradas" />}>
          {(d) => {
            const total = d.data.reduce((s, r) => s + toNumber(r.value), 0);
            return (
              <TableWrap>
                <table className="table-erp">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Producto</th>
                      <th>Bodega</th>
                      <th className="num">Cantidad</th>
                      <th className="num">Costo prom.</th>
                      <th className="num">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((r) => (
                      <tr key={`${r.product_id}-${r.warehouse_id}`}>
                        <td className="font-mono text-xs">{r.sku}</td>
                        <td>
                          <Link to={`/inventario/kardex?productId=${r.product_id}`} className="text-slate-900 hover:text-brand-700 hover:underline">
                            {r.name}
                          </Link>
                        </td>
                        <td>{r.warehouse}</td>
                        <td className="num">{toNumber(r.quantity) < 10 ? <Badge tone="amber">{formatNumber(r.quantity)}</Badge> : formatNumber(r.quantity)}</td>
                        <td className="num">{formatMoney(r.avg_cost)}</td>
                        <td className="num">{formatMoney(r.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5}>Total</td>
                      <td className="num">{formatMoney(total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </TableWrap>
            );
          }}
        </QueryView>
      </Card>
    </>
  );
}

const KARDEX_LIMIT = 100;

export function KardexPage() {
  const [params] = useSearchParams();
  const initialProduct = params.get('productId') ?? '';
  const [productId, setProductId] = useState(initialProduct);
  const [offset, setOffset] = useState(0);
  const products = useApiQuery<List<Product>>('/products?limit=200');
  const movements = useApiQuery<List<Movement>>(`/inventory/movements${qs({ productId, limit: KARDEX_LIMIT, offset })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader title="Kardex" subtitle="Historial de movimientos de inventario" />
      <Card>
        <div className="border-b border-slate-200 p-3">
          <SelectInput
            label="Producto"
            className="w-full sm:w-80"
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">Todos los productos</option>
            {products.data?.data.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </SelectInput>
        </div>
        <QueryView query={movements} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="Sin movimientos" />}>
          {(d) => (
            <>
              <TableWrap>
                <table className="table-erp">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Tipo</th>
                      <th>Producto</th>
                      <th>Bodega</th>
                      <th>Referencia</th>
                      <th className="num">Cantidad</th>
                      <th className="num">Costo unit.</th>
                      <th className="num">Importe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((m) => {
                      const signed = m.type === 'out' ? -Math.abs(toNumber(m.quantity)) : toNumber(m.quantity);
                      return (
                        <tr key={m.id}>
                          <td className="whitespace-nowrap">{formatDateTime(m.created_at)}</td>
                          <td>
                            <Badge tone={TYPE_TONE[m.type] ?? 'slate'}>{TYPE_LABEL[m.type] ?? m.type}</Badge>
                          </td>
                          <td>
                            <span className="font-mono text-xs text-slate-500">{m.sku}</span> {m.product}
                          </td>
                          <td>{m.warehouse}</td>
                          <td className="text-slate-600">{m.reference ?? '—'}</td>
                          <td className={`num ${signed < 0 ? 'text-red-700' : ''}`}>{formatNumber(signed)}</td>
                          <td className="num">{formatMoney(m.unit_cost)}</td>
                          <td className="num">{formatMoney(signed * toNumber(m.unit_cost))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
              <Pager offset={offset} limit={KARDEX_LIMIT} count={d.data.length} onChange={setOffset} />
            </>
          )}
        </QueryView>
      </Card>
    </>
  );
}

export function MovementPage() {
  const toast = useToast();
  const warehouses = useApiQuery<List<Warehouse>>('/warehouses');
  const products = useApiQuery<List<Product>>('/products?limit=200');
  const [form, setForm] = useState({ type: 'in' as MovementType, warehouseId: '', productId: '', quantity: '', unitCost: '', reference: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [last, setLast] = useState<(MovementResult & { label: string }) | null>(null);
  const product = useMemo(() => products.data?.data.find((p) => p.id === form.productId), [products.data, form.productId]);
  const warehouseId = form.warehouseId || (warehouses.data?.data.length === 1 ? warehouses.data.data[0].id : '');

  const save = useApiMutation(
    (body: unknown) => api.post<MovementResult>('/inventory/movements', body),
    [...INVALIDATES.inventory],
    (r) => {
      const label = `${TYPE_LABEL[form.type]} de ${product?.sku ?? 'producto'}`;
      toast.success(`${label} registrada. Nueva existencia: ${formatNumber(r.quantity)}`);
      setLast({ ...r, label });
      setForm((f) => ({ ...f, quantity: '', unitCost: '', reference: '' }));
    },
  );

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = InventoryMovementInput.safeParse(blankToUndefined({ ...form, warehouseId }));
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  const help: Record<MovementType, string> = {
    in: 'Aumenta la existencia y recalcula el costo promedio ponderado.',
    out: 'Disminuye la existencia al costo promedio vigente.',
    adjust: 'Corrige la existencia: use una cantidad positiva para sumar o negativa para restar.',
  };

  return (
    <>
      <PageHeader title="Registrar movimiento" subtitle="Entradas, salidas y ajustes de inventario. Cada movimiento genera su asiento contable." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <form onSubmit={onSubmit} className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2" noValidate>
            <fieldset className="sm:col-span-2">
              <legend className="mb-1 text-xs font-medium text-slate-600">Tipo de movimiento</legend>
              <div className="inline-flex rounded-md border border-slate-300 p-0.5" role="radiogroup">
                {(['in', 'out', 'adjust'] as const).map((t) => (
                  <label key={t} className={`cursor-pointer rounded px-3 py-1 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-600 ${form.type === t ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
                    <input type="radio" name="type" value={t} checked={form.type === t} onChange={() => setForm((f) => ({ ...f, type: t }))} className="sr-only" />
                    {TYPE_LABEL[t]}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-slate-500">{help[form.type]}</p>
            </fieldset>
            <SelectInput label="Bodega" value={warehouseId} onChange={set('warehouseId')} error={errors.warehouseId}>
              <option value="">Seleccione…</option>
              {warehouses.data?.data.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.branch ? ` — ${w.branch}` : ''}
                </option>
              ))}
            </SelectInput>
            <SelectInput label="Producto" value={form.productId} onChange={set('productId')} error={errors.productId}>
              <option value="">Seleccione…</option>
              {products.data?.data
                .filter((p) => p.isStockable)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
            </SelectInput>
            <TextInput
              label="Cantidad"
              type="number"
              step="any"
              inputMode="decimal"
              value={form.quantity}
              onChange={set('quantity')}
              error={errors.quantity}
              hint={product ? `Existencia actual: ${formatNumber(product.stock)}` : undefined}
              required
            />
            <TextInput
              label={form.type === 'in' ? 'Costo unitario (USD)' : 'Costo unitario (opcional)'}
              type="number"
              min={0}
              step="0.0001"
              inputMode="decimal"
              value={form.unitCost}
              onChange={set('unitCost')}
              error={errors.unitCost}
              hint={product ? `Costo promedio actual: ${formatMoney(product.avgCost)}` : undefined}
            />
            <TextInput label="Referencia" className="sm:col-span-2" placeholder="Ej.: Compra FAC-123, conteo físico…" value={form.reference} onChange={set('reference')} error={errors.reference} />
            <div className="sm:col-span-2">
              <InlineError error={save.error} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" loading={save.isPending}>
                Registrar {TYPE_LABEL[form.type].toLowerCase()}
              </Button>
            </div>
          </form>
        </Card>
        {last && (
          <Card title="Último movimiento">
            <dl className="grid grid-cols-2 gap-2 p-4 text-sm">
              <dt className="text-slate-500">Movimiento</dt>
              <dd>{last.label}</dd>
              <dt className="text-slate-500">Nueva existencia</dt>
              <dd className="num text-left">{formatNumber(last.quantity)}</dd>
              <dt className="text-slate-500">Costo promedio</dt>
              <dd className="num text-left">{formatMoney(last.avgCost)}</dd>
              <dt className="text-slate-500">Asiento</dt>
              <dd>{journalLabel(last.journalEntry)}</dd>
            </dl>
          </Card>
        )}
      </div>
    </>
  );
}

function journalLabel(je: unknown): string {
  if (!je || typeof je !== 'object') return '—';
  const j = je as { number?: number; id?: string };
  return j.number ? `N.º ${j.number}` : j.id ? 'Generado' : '—';
}

export function ValuationPage() {
  const q = useApiQuery<List<ValuationRow> & { total: number }>('/reports/inventory-valuation');
  return (
    <>
      <PageHeader title="Valorización de inventario" subtitle="Existencias valuadas al costo promedio ponderado" />
      <Card>
        <QueryView query={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="Sin inventario valorizado" />}>
          {(d) => (
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Producto</th>
                    <th className="num">Cantidad</th>
                    <th className="num">Costo prom.</th>
                    <th className="num">Valor</th>
                    <th className="num">% del total</th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((r) => (
                    <tr key={r.sku}>
                      <td className="font-mono text-xs">{r.sku}</td>
                      <td>{r.name}</td>
                      <td className="num">{formatNumber(r.quantity)}</td>
                      <td className="num">{formatMoney(r.avg_cost)}</td>
                      <td className="num">{formatMoney(r.value)}</td>
                      <td className="num text-slate-500">{d.total ? `${((toNumber(r.value) / toNumber(d.total)) * 100).toFixed(1)} %` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>Total</td>
                    <td className="num">{formatMoney(d.total)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </TableWrap>
          )}
        </QueryView>
      </Card>
    </>
  );
}
