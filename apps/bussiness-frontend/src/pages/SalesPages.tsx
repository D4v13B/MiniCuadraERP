import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, CheckCircle2, FileText, Mail, Pencil, Plus, Trash2 } from 'lucide-react';
import { SalesOrderInput } from '@cuadra/shared';
import { useAuth } from '../auth/AuthContext';
import { api, qs } from '../lib/api';
import { fieldErrors } from '../lib/forms';
import { formatDate, formatDateTime, formatMoney, formatNumber, formatPercent, toNumber } from '../lib/format';
import { calcOrderTotals } from '../lib/order-totals';
import { INVALIDATES, useApiMutation, useApiQuery, useDebounced } from '../lib/queries';
import type { Invoice, InvoiceDetail, InvoiceResult, List, OrderStatus, Product, SalesOrder, SalesOrderDetail, ThirdParty, Warehouse } from '../lib/types';
import { Button, Card, EmptyState, ErrorState, InlineError, LoadingState, Modal, PageHeader, QueryView, SearchInput, SelectInput, StatusBadge, TableWrap, TextArea, cx } from '../components/ui';
import { useToast } from '../components/toast';

const linkBtn = 'inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs hover:bg-brand-700';

/* ------------------------------ Pedidos ------------------------------ */

const STATUS_FILTERS: Array<{ v: '' | OrderStatus; label: string }> = [
  { v: '', label: 'Todos' },
  { v: 'draft', label: 'Borrador' },
  { v: 'confirmed', label: 'Confirmados' },
  { v: 'invoiced', label: 'Facturados' },
  { v: 'cancelled', label: 'Cancelados' },
];

export function OrdersPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | OrderStatus>('');
  const dq = useDebounced(q);
  const list = useApiQuery<List<SalesOrder>>(`/sales/orders${qs({ q: dq, status, limit: 100 })}`, { keepPrevious: true });

  return (
    <>
      <PageHeader
        title="Pedidos de venta"
        actions={
          can('sales:order:write') && (
            <Link to="/ventas/pedidos/nuevo" className={linkBtn}>
              <Plus className="size-4" aria-hidden /> Nuevo pedido
            </Link>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar por cliente…" />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por estado">
            {STATUS_FILTERS.map((s) => (
              <button
                key={s.v}
                type="button"
                aria-pressed={status === s.v}
                onClick={() => setStatus(s.v)}
                className={cx('rounded-full px-2.5 py-1 text-xs font-medium', status === s.v ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <QueryView query={list} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="No hay pedidos con estos filtros" />}>
          {(d) => (
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Cliente</th>
                    <th>Estado</th>
                    <th>Factura</th>
                    <th className="num">Subtotal</th>
                    <th className="num">ITBMS</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((o) => (
                    <tr key={o.id} className="cursor-pointer" onClick={() => navigate(`/ventas/pedidos/${o.id}`)}>
                      <td className="whitespace-nowrap">
                        <Link to={`/ventas/pedidos/${o.id}`} className="text-brand-700 hover:underline" onClick={(e) => e.stopPropagation()}>
                          {formatDateTime(o.created_at)}
                        </Link>
                      </td>
                      <td className="font-medium text-slate-900">{o.customer_name}</td>
                      <td>
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="font-mono text-xs">{o.invoice_number ?? '—'}</td>
                      <td className="num">{formatMoney(o.subtotal)}</td>
                      <td className="num">{formatMoney(o.tax)}</td>
                      <td className="num font-medium">{formatMoney(o.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </QueryView>
      </Card>
    </>
  );
}

/* ---------------------- Pedido nuevo / edición (BR-SALES-006) ---------------------- */

interface LineForm {
  key: number;
  productId: string;
  quantity: string;
  unitPrice: string;
}
let lineSeq = 0;
const emptyLine = (): LineForm => ({ key: ++lineSeq, productId: '', quantity: '1', unitPrice: '' });

export function NewOrderPage() {
  return <OrderForm />;
}

/** Edición: solo pedidos en borrador. Confirmados, facturados o cancelados son de solo lectura. */
export function EditOrderPage() {
  const { id = '' } = useParams();
  const q = useApiQuery<SalesOrderDetail>(`/sales/orders/${id}`);
  if (q.isPending) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.status !== 'draft')
    return (
      <>
        <PageHeader title="Editar pedido" />
        <Card>
          <div className="space-y-3 p-4 text-sm text-slate-600">
            <p role="status">
              Este pedido está <StatusBadge status={q.data.status} /> y no se puede editar. Solo los pedidos en borrador son editables.
            </p>
            <Link to={`/ventas/pedidos/${id}`} className="inline-flex items-center gap-1 text-brand-700 hover:underline">
              <ArrowLeft className="size-4" aria-hidden /> Volver al pedido
            </Link>
          </div>
        </Card>
      </>
    );
  return <OrderForm key={q.data.id} order={q.data} />;
}

function OrderForm({ order }: { order?: SalesOrderDetail }) {
  const navigate = useNavigate();
  const toast = useToast();
  const customers = useApiQuery<List<ThirdParty>>('/third-parties?limit=200');
  const warehouses = useApiQuery<List<Warehouse>>('/warehouses');
  const products = useApiQuery<List<Product>>('/products?limit=200');
  const [customerId, setCustomerId] = useState(order?.customer_id ?? '');
  const [warehouseId, setWarehouseId] = useState(order?.warehouse_id ?? '');
  const [notes, setNotes] = useState(order?.notes ?? '');
  // Al editar se precarga el precio guardado; al enviar solo viaja si difiere del precio de lista.
  const [lines, setLines] = useState<LineForm[]>(() =>
    order?.lines.length
      ? order.lines.map((l) => ({ key: ++lineSeq, productId: l.product_id, quantity: String(l.qty), unitPrice: String(toNumber(l.unit_price)) }))
      : [emptyLine()],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const productMap = useMemo(() => new Map((products.data?.data ?? []).map((p) => [p.id, p])), [products.data]);
  const customerOptions = (customers.data?.data ?? []).filter((c) => c.kind !== 'supplier');
  const effectiveWarehouse = warehouseId || (warehouses.data?.data.length === 1 ? warehouses.data.data[0].id : '');

  const priceOf = (l: LineForm) => (l.unitPrice !== '' ? Number(l.unitPrice) : (productMap.get(l.productId)?.unitPrice ?? 0));
  const totals = calcOrderTotals(lines.map((l) => ({ quantity: Number(l.quantity), unitPrice: priceOf(l), taxRate: productMap.get(l.productId)?.taxRate ?? 0 })));

  const create = useApiMutation(
    (body: unknown) => (order ? api.patch<SalesOrderDetail>(`/sales/orders/${order.id}`, body) : api.post<SalesOrderDetail>('/sales/orders', body)),
    [...INVALIDATES.orders],
    (r) => {
      toast.success(order ? `Pedido actualizado: ${formatMoney(r.total)}` : `Pedido creado por ${formatMoney(r.total)}`);
      navigate(`/ventas/pedidos/${r.id}`);
    },
  );

  const updateLine = (key: number, patch: Partial<LineForm>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const payload = {
      customerId,
      warehouseId: effectiveWarehouse,
      notes: notes.trim() || undefined,
      lines: lines
        .filter((l) => l.productId)
        .map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          // Solo se envía el precio si el usuario lo cambió; si no, la API usa el precio de lista.
          unitPrice: l.unitPrice !== '' && Number(l.unitPrice) !== productMap.get(l.productId)?.unitPrice ? l.unitPrice : undefined,
        })),
    };
    const parsed = SalesOrderInput.safeParse(payload);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    create.mutate(parsed.data);
  }

  if (customers.isPending || warehouses.isPending || products.isPending) return <LoadingState />;
  const loadError = customers.error ?? warehouses.error ?? products.error;
  if (loadError) return <ErrorState error={loadError} />;

  return (
    <>
      <PageHeader
        title={order ? `Editar pedido de ${order.customer_name}` : 'Nuevo pedido'}
        subtitle={order ? 'Al guardar se reemplazan las líneas y la API recalcula los totales.' : 'Los totales se calculan como vista previa; la API confirma los montos al guardar.'}
      />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Card>
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
            <SelectInput label="Cliente" value={customerId} onChange={(e) => setCustomerId(e.target.value)} error={errors.customerId} required>
              <option value="">Seleccione un cliente…</option>
              {customerOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.taxId ? ` (${c.taxId})` : ''}
                </option>
              ))}
            </SelectInput>
            <SelectInput label="Bodega de despacho" value={effectiveWarehouse} onChange={(e) => setWarehouseId(e.target.value)} error={errors.warehouseId} required>
              <option value="">Seleccione…</option>
              {warehouses.data?.data.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.branch ? ` — ${w.branch}` : ''}
                </option>
              ))}
            </SelectInput>
          </div>
        </Card>

        <Card title="Líneas" actions={<Button size="sm" onClick={() => setLines((ls) => [...ls, emptyLine()])} icon={<Plus className="size-3.5" aria-hidden />}>Agregar línea</Button>}>
          {errors.lines && (
            <p role="alert" className="px-4 pt-3 text-sm text-red-600">
              {errors.lines}
            </p>
          )}
          <TableWrap>
            <table className="table-erp">
              <thead>
                <tr>
                  <th className="min-w-[16rem]">Producto</th>
                  <th className="num w-28">Cantidad</th>
                  <th className="num w-36">Precio unit.</th>
                  <th className="num">ITBMS</th>
                  <th className="num">Subtotal</th>
                  <th className="num">Impuesto</th>
                  <th className="num">Total</th>
                  <th className="w-10">
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const p = productMap.get(l.productId);
                  const t = totals.lines[idx];
                  const lineErr = (f: string) => errors[`lines.${lines.filter((x) => x.productId).indexOf(l)}.${f}`];
                  const overStock = p?.isStockable && Number(l.quantity) > p.stock;
                  return (
                    <tr key={l.key}>
                      <td>
                        <label className="sr-only" htmlFor={`line-${l.key}-product`}>
                          Producto de la línea {idx + 1}
                        </label>
                        <select
                          id={`line-${l.key}-product`}
                          className="input-erp"
                          value={l.productId}
                          onChange={(e) => updateLine(l.key, { productId: e.target.value, unitPrice: '' })}
                        >
                          <option value="">Seleccione…</option>
                          {products.data?.data.map((pr) => (
                            <option key={pr.id} value={pr.id}>
                              {pr.sku} · {pr.name}
                            </option>
                          ))}
                        </select>
                        {p?.isStockable && (
                          <p className={cx('mt-0.5 text-xs', overStock ? 'text-amber-700' : 'text-slate-500')}>
                            Existencia: {formatNumber(p.stock)}
                            {overStock && ' · cantidad mayor a la existencia'}
                          </p>
                        )}
                      </td>
                      <td>
                        <label className="sr-only" htmlFor={`line-${l.key}-qty`}>
                          Cantidad de la línea {idx + 1}
                        </label>
                        <input
                          id={`line-${l.key}-qty`}
                          className="input-erp text-right"
                          type="number"
                          min={0}
                          step="any"
                          inputMode="decimal"
                          value={l.quantity}
                          aria-invalid={lineErr('quantity') ? true : undefined}
                          onChange={(e) => updateLine(l.key, { quantity: e.target.value })}
                        />
                        {lineErr('quantity') && <p className="mt-0.5 text-xs text-red-600">{lineErr('quantity')}</p>}
                      </td>
                      <td>
                        <label className="sr-only" htmlFor={`line-${l.key}-price`}>
                          Precio unitario de la línea {idx + 1}
                        </label>
                        <input
                          id={`line-${l.key}-price`}
                          className="input-erp text-right"
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          placeholder={p ? String(p.unitPrice) : ''}
                          value={l.unitPrice}
                          onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })}
                        />
                      </td>
                      <td className="num text-slate-500">{p ? formatPercent(p.taxRate) : '—'}</td>
                      <td className="num">{formatMoney(t?.subtotal)}</td>
                      <td className="num">{formatMoney(t?.tax)}</td>
                      <td className="num font-medium">{formatMoney(t?.total)}</td>
                      <td>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={lines.length === 1}
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                          aria-label={`Quitar línea ${idx + 1}`}
                          icon={<Trash2 className="size-3.5" aria-hidden />}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
          <div className="flex flex-col gap-4 border-t border-slate-200 p-4 sm:flex-row sm:items-start sm:justify-between">
            <TextArea label="Notas (opcional)" className="w-full sm:max-w-md" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <dl className="grid w-full grid-cols-2 gap-x-6 gap-y-1 text-sm sm:w-72" aria-live="polite">
              <dt className="text-slate-500">Subtotal</dt>
              <dd className="num">{formatMoney(totals.subtotal)}</dd>
              <dt className="text-slate-500">ITBMS</dt>
              <dd className="num">{formatMoney(totals.tax)}</dd>
              <dt className="border-t border-slate-200 pt-1 font-semibold text-slate-900">Total</dt>
              <dd className="num border-t border-slate-200 pt-1 text-base font-semibold text-slate-900">{formatMoney(totals.total)}</dd>
            </dl>
          </div>
        </Card>

        <InlineError error={create.error} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" loading={create.isPending}>
            {order ? 'Guardar cambios' : 'Guardar pedido'}
          </Button>
          <Button onClick={() => navigate(order ? `/ventas/pedidos/${order.id}` : '/ventas/pedidos')}>Cancelar</Button>
        </div>
      </form>
    </>
  );
}

/* --------------------------- Detalle de pedido --------------------------- */

type Action = 'confirm' | 'cancel' | 'invoice';
const ACTION_COPY: Record<Action, { title: string; body: string; button: string; variant: 'primary' | 'danger' }> = {
  confirm: { title: 'Confirmar pedido', body: 'El pedido quedará listo para facturar y ya no podrá editarse.', button: 'Confirmar', variant: 'primary' },
  cancel: { title: 'Cancelar pedido', body: 'El pedido quedará anulado. Esta acción no se puede deshacer.', button: 'Cancelar pedido', variant: 'danger' },
  invoice: {
    title: 'Facturar pedido',
    body: 'Se emitirá la factura con el siguiente consecutivo, se descargará el inventario y se registrarán los asientos contables. Esta acción no se puede deshacer.',
    button: 'Emitir factura',
    variant: 'primary',
  },
};

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [pending, setPending] = useState<Action | null>(null);
  const q = useApiQuery<SalesOrderDetail>(`/sales/orders/${id}`);
  const order = q.data;
  // La factura del pedido se ubica por cliente en el listado de pedidos (trae el número).
  const listRow = useApiQuery<List<SalesOrder>>(order?.status === 'invoiced' ? `/sales/orders${qs({ q: order.customer_name, status: 'invoiced', limit: 200 })}` : null);
  const invoiceNumber = listRow.data?.data.find((o) => o.id === id)?.invoice_number;
  const invoice = useApiQuery<List<Invoice>>(invoiceNumber && can('sales:invoice:read') ? `/invoices${qs({ q: String(invoiceNumber) })}` : null);
  const invoiceId = invoice.data?.data.find((i) => String(i.number) === String(invoiceNumber))?.id;

  const act = useApiMutation(
    (a: Action) => api.post<SalesOrderDetail | InvoiceResult>(`/sales/orders/${id}/${a}`),
    [...INVALIDATES.invoices],
    (r, a) => {
      setPending(null);
      if (a === 'invoice') {
        const inv = r as InvoiceResult;
        toast.success(`Factura ${inv.number} emitida por ${formatMoney(inv.total)}`);
        if (can('sales:invoice:read')) navigate(`/ventas/facturas/${inv.id}`);
      } else toast.success(a === 'confirm' ? 'Pedido confirmado' : 'Pedido cancelado');
    },
  );

  if (q.isPending) return <LoadingState />;
  if (q.error || !order) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const canWrite = can('sales:order:write');
  const actions: Action[] = [];
  if (order.status === 'draft' && canWrite) actions.push('confirm');
  if (order.status === 'confirmed' && can('sales:invoice:create')) actions.push('invoice');
  if ((order.status === 'draft' || order.status === 'confirmed') && canWrite) actions.push('cancel');

  return (
    <>
      <Link to="/ventas/pedidos" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> Pedidos
      </Link>
      <PageHeader
        title={`Pedido de ${order.customer_name}`}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge status={order.status} /> Creado el {formatDateTime(order.created_at)}
            {invoiceNumber && (
              <>
                · Factura{' '}
                {invoiceId ? (
                  <Link to={`/ventas/facturas/${invoiceId}`} className="font-mono text-brand-700 hover:underline">
                    {invoiceNumber}
                  </Link>
                ) : (
                  <span className="font-mono">{invoiceNumber}</span>
                )}
              </>
            )}
          </span>
        }
        actions={
          <>
            {order.status === 'draft' && canWrite && (
              <Link
                to={`/ventas/pedidos/${order.id}/editar`}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50"
              >
                <Pencil className="size-4" aria-hidden /> Editar
              </Link>
            )}
            {actions.map((a) => (
              <Button
                key={a}
                variant={a === 'cancel' ? 'secondary' : 'primary'}
                onClick={() => setPending(a)}
                icon={a === 'confirm' ? <CheckCircle2 className="size-4" aria-hidden /> : a === 'invoice' ? <FileText className="size-4" aria-hidden /> : <Ban className="size-4" aria-hidden />}
              >
                {a === 'confirm' ? 'Confirmar' : a === 'invoice' ? 'Facturar' : 'Cancelar'}
              </Button>
            ))}
          </>
        }
      />
      {order.status !== 'draft' && canWrite && <p className="mb-3 text-sm text-slate-500">Los pedidos confirmados, facturados o cancelados no se pueden editar.</p>}
      <Card>
        <TableWrap>
          <table className="table-erp">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Producto</th>
                <th className="num">Cantidad</th>
                <th className="num">Precio unit.</th>
                <th className="num">Subtotal</th>
                <th className="num">ITBMS</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((l, i) => (
                <tr key={i}>
                  <td className="font-mono text-xs">{l.sku}</td>
                  <td>{l.product_name}</td>
                  <td className="num">{formatNumber(l.qty)}</td>
                  <td className="num">{formatMoney(l.unit_price)}</td>
                  <td className="num">{formatMoney(l.line_subtotal)}</td>
                  <td className="num">{formatMoney(l.line_tax)}</td>
                  <td className="num">{formatMoney(toNumber(l.line_subtotal) + toNumber(l.line_tax))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>Totales</td>
                <td className="num">{formatMoney(order.subtotal)}</td>
                <td className="num">{formatMoney(order.tax)}</td>
                <td className="num">{formatMoney(order.total)}</td>
              </tr>
            </tfoot>
          </table>
        </TableWrap>
        {order.notes && <p className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600">Notas: {order.notes}</p>}
      </Card>

      {pending && (
        <Modal
          open
          onClose={() => !act.isPending && setPending(null)}
          title={ACTION_COPY[pending].title}
          footer={
            <>
              <Button onClick={() => setPending(null)} disabled={act.isPending}>
                Volver
              </Button>
              <Button variant={ACTION_COPY[pending].variant} loading={act.isPending} onClick={() => act.mutate(pending)}>
                {ACTION_COPY[pending].button}
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700">{ACTION_COPY[pending].body}</p>
          <p className="mt-2 text-sm">
            Total del pedido: <strong>{formatMoney(order.total)}</strong>
          </p>
          <div className="mt-3">
            <InlineError error={act.error} />
          </div>
        </Modal>
      )}
    </>
  );
}

/* ------------------------------ Facturas ------------------------------ */

export function InvoicesPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const list = useApiQuery<List<Invoice>>(`/invoices${qs({ q: dq, limit: 100 })}`, { keepPrevious: true });
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Facturas" subtitle="Facturas emitidas a clientes" />
      <Card>
        <div className="border-b border-slate-200 p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar por número o cliente…" />
        </div>
        <QueryView query={list} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title={dq ? 'Sin resultados' : 'Aún no hay facturas'}>Las facturas se emiten desde un pedido confirmado.</EmptyState>}>
          {(d) => (
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th>Número</th>
                    <th>Cliente</th>
                    <th>Emisión</th>
                    <th>Vencimiento</th>
                    <th>Estado</th>
                    <th className="num">Subtotal</th>
                    <th className="num">ITBMS</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((i) => (
                    <tr key={i.id} className="cursor-pointer" onClick={() => navigate(`/ventas/facturas/${i.id}`)}>
                      <td className="font-mono">
                        <Link to={`/ventas/facturas/${i.id}`} className="text-brand-700 hover:underline" onClick={(e) => e.stopPropagation()}>
                          {i.number}
                        </Link>
                      </td>
                      <td className="font-medium text-slate-900">{i.customer_name}</td>
                      <td>{formatDate(i.issue_date)}</td>
                      <td className={i.status === 'issued' && i.due_date < today ? 'font-medium text-red-700' : ''}>{formatDate(i.due_date)}</td>
                      <td>
                        <StatusBadge status={i.status} />
                      </td>
                      <td className="num">{formatMoney(i.subtotal)}</td>
                      <td className="num">{formatMoney(i.tax)}</td>
                      <td className="num font-medium">{formatMoney(i.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </QueryView>
      </Card>
    </>
  );
}

export function InvoiceDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const q = useApiQuery<InvoiceDetail>(`/invoices/${id}`);
  const send = useApiMutation(
    () => api.post<{ sent: boolean; to: string }>(`/invoices/${id}/send`),
    ['/audit-log'],
    (r) => toast.success(`Factura enviada a ${r.to}`),
  );

  if (q.isPending) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const inv = q.data;

  return (
    <>
      <Link to="/ventas/facturas" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> Facturas
      </Link>
      <PageHeader
        title={`Factura ${inv.number}`}
        subtitle={
          <span className="inline-flex items-center gap-2">
            <StatusBadge status={inv.status} /> {inv.customer_name}
          </span>
        }
        actions={
          can('sales:invoice:create') && (
            <Button
              variant="primary"
              loading={send.isPending}
              disabled={!inv.customer_email}
              title={inv.customer_email ? `Enviar a ${inv.customer_email}` : 'El cliente no tiene correo registrado'}
              onClick={() => send.mutate(undefined)}
              icon={<Mail className="size-4" aria-hidden />}
            >
              Enviar por correo
            </Button>
          )
        }
      />
      {send.error ? (
        <div className="mb-3">
          <InlineError error={send.error} />
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <Card title="Datos" className="lg:col-span-1">
          <dl className="space-y-2 p-4 text-sm">
            {inv.company_name && (
              <div>
                <dt className="text-xs text-slate-500">Emisor</dt>
                <dd>{inv.company_name}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-slate-500">Cliente</dt>
              <dd>
                {inv.customer_name}
                {inv.customer_tax_id && <span className="block font-mono text-xs text-slate-500">RUC {inv.customer_tax_id}</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Correo</dt>
              <dd>{inv.customer_email ?? <span className="text-amber-700">Sin correo registrado</span>}</dd>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <dt className="text-xs text-slate-500">Emisión</dt>
                <dd>{formatDate(inv.issue_date)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Vencimiento</dt>
                <dd>{formatDate(inv.due_date)}</dd>
              </div>
            </div>
          </dl>
        </Card>
        <Card title="Detalle" className="lg:col-span-3">
          <TableWrap>
            <table className="table-erp">
              <thead>
                <tr>
                  <th>Descripción</th>
                  <th className="num">Cantidad</th>
                  <th className="num">Precio unit.</th>
                  <th className="num">ITBMS</th>
                  <th className="num">Subtotal</th>
                  <th className="num">Impuesto</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l, i) => (
                  <tr key={i}>
                    <td>{l.description}</td>
                    <td className="num">{formatNumber(l.quantity)}</td>
                    <td className="num">{formatMoney(l.unit_price)}</td>
                    <td className="num text-slate-500">{formatPercent(l.tax_rate)}</td>
                    <td className="num">{formatMoney(l.line_subtotal)}</td>
                    <td className="num">{formatMoney(l.line_tax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-x-6 gap-y-1 border-t border-slate-200 p-4 text-sm">
            <dt className="text-slate-500">Subtotal</dt>
            <dd className="num">{formatMoney(inv.subtotal)}</dd>
            <dt className="text-slate-500">ITBMS</dt>
            <dd className="num">{formatMoney(inv.tax)}</dd>
            <dt className="font-semibold text-slate-900">Total</dt>
            <dd className="num text-base font-semibold text-slate-900">{formatMoney(inv.total)}</dd>
          </dl>
        </Card>
      </div>
    </>
  );
}
