import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Info } from 'lucide-react';
import { qs } from '../lib/api';
import { formatDate, formatMoney, formatNumber, formatPercent } from '../lib/format';
import { useApiQuery } from '../lib/queries';
import type { CashflowForecast, ForecastHorizon, List, Product, SalesForecast, StockForecastStatus, StockoutForecast, StockoutItem } from '../lib/types';
import { Badge, Card, EmptyState, PageHeader, QueryView, SelectInput, TableWrap, cx } from '../components/ui';
import { useAuth } from '../auth/AuthContext';

/**
 * SPEC-08 — Predicciones operativas. Los cálculos los hace la API (services/forecast.ts);
 * esta página solo los muestra. Cada pestaña se muestra según el permiso y el módulo que exige
 * su endpoint (BR-FC-004); ocultar no es seguridad: la API responde 403 igualmente.
 */

export type ForecastTab = 'ventas' | 'stock' | 'cobranza';

/** Qué pestañas puede ver el usuario (refleja permisos y módulos del plan; la API decide). */
export function useForecastAccess(): Record<ForecastTab, boolean> {
  const { me, can } = useAuth();
  const mods = me?.modules ?? [];
  return {
    ventas: can('reports:sales') && mods.includes('sales'),
    stock: can('inventory:read') && mods.includes('inventory'),
    cobranza: can('reports:read') && mods.includes('sales'),
  };
}

const TAB_LABEL: Record<ForecastTab, string> = { ventas: 'Ventas', stock: 'Stock', cobranza: 'Cobranza' };
const TAB_ORDER: ForecastTab[] = ['ventas', 'stock', 'cobranza'];

export const STOCK_STATUS: Record<StockForecastStatus, { label: string; tone: 'red' | 'amber' | 'green'; rank: number }> = {
  critical: { label: 'Crítico', tone: 'red', rank: 0 },
  warning: { label: 'Atención', tone: 'amber', rank: 1 },
  ok: { label: 'OK', tone: 'green', rank: 2 },
};

const shortDay = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export function ForecastPage() {
  const access = useForecastAccess();
  const tabs = TAB_ORDER.filter((t) => access[t]);
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab') as ForecastTab | null;
  const active: ForecastTab | undefined = requested && tabs.includes(requested) ? requested : tabs[0];
  const baseId = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const select = (t: ForecastTab) => {
    const next = new URLSearchParams(params);
    next.set('tab', t);
    setParams(next, { replace: true });
  };

  // Patrón WAI-ARIA de pestañas: flechas, Inicio y Fin mueven el foco y la selección.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!active) return;
    const i = tabs.indexOf(active);
    const to =
      e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length] : e.key === 'ArrowLeft' ? tabs[(i - 1 + tabs.length) % tabs.length] : e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1] : null;
    if (!to) return;
    e.preventDefault();
    select(to);
    refs.current[to]?.focus();
  };

  return (
    <>
      <PageHeader title="Predicciones" subtitle="Proyecciones calculadas con los datos reales de la empresa activa" />
      {!active ? (
        <Card>
          <EmptyState title="No hay predicciones disponibles para su rol o plan" />
        </Card>
      ) : (
        <>
          <div role="tablist" aria-label="Tipo de predicción" className="mb-4 flex gap-1 border-b border-slate-200">
            {tabs.map((t) => (
              <button
                key={t}
                ref={(el) => {
                  refs.current[t] = el;
                }}
                type="button"
                role="tab"
                id={`${baseId}-tab-${t}`}
                aria-controls={`${baseId}-panel-${t}`}
                aria-selected={t === active}
                tabIndex={t === active ? 0 : -1}
                onClick={() => select(t)}
                onKeyDown={onKeyDown}
                className={cx(
                  '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                  t === active ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900',
                )}
              >
                {TAB_LABEL[t]}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`${baseId}-panel-${active}`} aria-labelledby={`${baseId}-tab-${active}`}>
            {active === 'ventas' && <SalesTab />}
            {active === 'stock' && <StockTab />}
            {active === 'cobranza' && <CashflowTab />}
          </div>
        </>
      )}
    </>
  );
}

/* --------------------------------- Ventas --------------------------------- */

/** Días de histórico que se dibujan junto a la proyección (la API devuelve ~180). */
const HISTORY_SHOWN = 90;

function SalesTab() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const horizon = (['30', '60', '90'].includes(params.get('horizon') ?? '') ? Number(params.get('horizon')) : 30) as ForecastHorizon;
  const productId = params.get('productId') ?? '';
  const products = useApiQuery<List<Product>>(can('products:read') ? '/products?limit=200' : null);
  const q = useApiQuery<SalesForecast>(`/reports/forecast/sales${qs({ horizon, productId: productId || undefined })}`, { keepPrevious: true });

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SelectInput label="Horizonte" className="w-36" value={String(horizon)} onChange={(e) => setParam('horizon', e.target.value)}>
          <option value="30">30 días</option>
          <option value="60">60 días</option>
          <option value="90">90 días</option>
        </SelectInput>
        {can('products:read') && (
          <SelectInput label="Producto (opcional)" className="w-72" value={productId} onChange={(e) => setParam('productId', e.target.value)} disabled={products.isPending}>
            <option value="">Todas las ventas (monto)</option>
            {products.data?.data.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </SelectInput>
        )}
      </div>
      <QueryView query={q}>{(d) => <SalesForecastView d={d} />}</QueryView>
    </div>
  );
}

export function SalesForecastView({ d }: { d: SalesForecast }) {
  const isAmount = d.metric === 'amount';
  const fmt = (v: unknown) => (isAmount ? formatMoney(v) : `${formatNumber(v)} u.`);
  const subject = isAmount ? 'ventas (monto antes de impuestos)' : 'demanda del producto (unidades)';

  if (d.insufficientData) {
    const salesDays = d.history.filter((p) => p.value > 0).length;
    return (
      <Card>
        <EmptyState title="Datos insuficientes para proyectar">
          <p>
            Hay {formatNumber(salesDays)} {salesDays === 1 ? 'día' : 'días'} con ventas en el historial analizado. Hacen falta más días con ventas para calcular una tendencia confiable de {subject}.
          </p>
          <p className="mt-1">Registre y emita facturas y vuelva a consultar.</p>
        </EmptyState>
      </Card>
    );
  }

  const history = d.history.slice(-HISTORY_SHOWN);
  const last = history[history.length - 1];
  type Row = { date: string; actual?: number; value?: number; band?: [number, number] };
  const data: Row[] = [
    ...history.map((p, i): Row => (i === history.length - 1 ? { date: p.date, actual: p.value, value: p.value, band: [p.value, p.value] } : { date: p.date, actual: p.value })),
    ...d.forecast.map((p): Row => ({ date: p.date, value: p.value, band: [p.low, p.high] })),
  ];
  const label = `Histórico de ${subject} de los últimos ${history.length} días y proyección a ${d.horizon} días: ${fmt(d.totals.value)} (rango ${fmt(d.totals.low)} a ${fmt(d.totals.high)}).`;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={`Proyección a ${d.horizon} días`} value={fmt(d.totals.value)} />
        <Stat label={`Escenario bajo (${formatPercent(d.confidence)} de confianza)`} value={fmt(d.totals.low)} />
        <Stat label={`Escenario alto (${formatPercent(d.confidence)} de confianza)`} value={fmt(d.totals.high)} />
      </div>
      <Card title={isAmount ? 'Ventas diarias: histórico y proyección' : 'Demanda diaria: histórico y proyección'} actions={<span className="text-xs text-slate-500">Calculado al {formatDate(d.asOf)}</span>}>
        <div className="h-80 px-2 py-3" role="img" aria-label={label}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="date" tickFormatter={shortDay} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={24} />
              <YAxis tickFormatter={(v: number) => (isAmount ? `$${formatNumber(v)}` : formatNumber(v))} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={64} />
              <Tooltip
                formatter={(v, name) => [Array.isArray(v) ? `${fmt(v[0])} – ${fmt(v[1])}` : fmt(v), name]}
                labelFormatter={(l) => formatDate(String(l))}
                contentStyle={{ fontSize: 12, borderRadius: 6 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="band" name={`Banda ${formatPercent(d.confidence)}`} stroke="none" fill="#14a394" fillOpacity={0.15} isAnimationActive={false} />
              <Line type="monotone" dataKey="actual" name="Histórico" stroke="#475569" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="value" name="Proyección" stroke="#0d8478" strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          Tendencia lineal con estacionalidad por día de la semana. La proyección empieza el {formatDate(d.forecast[0]?.date ?? last?.date)}.
        </p>
      </Card>
    </div>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="num mt-1 text-left text-xl font-semibold text-slate-900">{value}</p>
      {children && <div className="mt-0.5 text-xs text-slate-500">{children}</div>}
    </div>
  );
}

/* ---------------------------------- Stock ---------------------------------- */

/** Orden de presentación: crítico → atención → ok; dentro de cada estado se conserva el orden de la API (cobertura). */
export function sortByStatus(items: readonly StockoutItem[]): StockoutItem[] {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => STOCK_STATUS[a.it.status].rank - STOCK_STATUS[b.it.status].rank || a.i - b.i)
    .map((x) => x.it);
}

function StockTab() {
  const q = useApiQuery<StockoutForecast>('/reports/forecast/stockout');
  return <QueryView query={q}>{(d) => <StockoutView d={d} />}</QueryView>;
}

export function StockoutView({ d }: { d: StockoutForecast }) {
  const items = sortByStatus(d.items);
  const count = (s: StockForecastStatus) => d.items.filter((i) => i.status === s).length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Críticos" value={formatNumber(count('critical'))}>Sin stock o cobertura menor a {d.safetyDays} días</Stat>
        <Stat label="En atención" value={formatNumber(count('warning'))}>Cobertura menor a {d.leadTimeDays + d.safetyDays} días</Stat>
        <Stat label="OK" value={formatNumber(count('ok'))} />
      </div>
      <Card title="Riesgo de quiebre de stock" actions={<span className="text-xs text-slate-500">Consumo de los últimos {d.windowDays} días · al {formatDate(d.asOf)}</span>}>
        {items.length === 0 ? (
          <EmptyState title="No hay productos inventariables" />
        ) : (
          <TableWrap label="Riesgo de quiebre por producto">
            <table className="table-erp">
              <thead>
                <tr>
                  <th>Estado</th>
                  <th>SKU</th>
                  <th>Producto</th>
                  <th className="num">Stock</th>
                  <th className="num">Consumo diario</th>
                  <th className="num">Cobertura</th>
                  <th>Fecha de quiebre</th>
                  <th className="num">Sugerido</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.productId}>
                    <td>
                      <Badge tone={STOCK_STATUS[p.status].tone}>{STOCK_STATUS[p.status].label}</Badge>
                    </td>
                    <td className="font-mono text-xs">{p.sku}</td>
                    <td>{p.name}</td>
                    <td className="num">{formatNumber(p.stock)}</td>
                    <td className="num">{formatNumber(p.avgDailyConsumption)}</td>
                    <td className="num">{p.coverageDays === null ? 'Sin consumo' : `${formatNumber(p.coverageDays)} días`}</td>
                    <td>{p.stockoutDate ? formatDate(p.stockoutDate) : '—'}</td>
                    <td className="num">{p.reorderQty > 0 ? <span className="font-medium text-slate-900">Reponer {formatNumber(p.reorderQty)}</span> : <span className="text-slate-400">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          Sugerido para cubrir {d.leadTimeDays} días de reposición y {d.safetyDays} de seguridad.
        </p>
      </Card>
    </div>
  );
}

/* -------------------------------- Cobranza -------------------------------- */

export function EstimatedNote({ note }: { note?: string }) {
  return (
    <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        <strong>Estimado:</strong> {note?.replace(/^estimado:\s*/i, '') ?? 'no hay registro de pagos'}. Montos ponderados por la probabilidad de cobro según la antigüedad.
      </span>
    </p>
  );
}

function CashflowTab() {
  const q = useApiQuery<CashflowForecast>('/reports/forecast/cashflow');
  return <QueryView query={q}>{(d) => <CashflowView d={d} />}</QueryView>;
}

const weekLabel = (w: { weekStart: string; weekEnd: string }) => `${shortDay(w.weekStart)}–${shortDay(w.weekEnd)}`;

export function CashflowView({ d }: { d: CashflowForecast }) {
  const data = d.weeks.map((w) => ({ week: weekLabel(w), expected: w.expected, amount: w.amount, count: w.count }));
  const weeksExpected = d.weeks.reduce((s, w) => s + w.expected, 0);
  return (
    <div className="space-y-4">
      <EstimatedNote note={d.note} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Esperado en 8 semanas" value={formatMoney(weeksExpected)}>Más {formatMoney(d.beyond.expected)} después</Stat>
        <Stat label="Vencido pendiente" value={formatMoney(d.overdue.amount)}>Esperado {formatMoney(d.overdue.expected)}</Stat>
        <Stat label="Total esperado" value={formatMoney(d.totals.expected)}>De {formatMoney(d.totals.amount)} por cobrar</Stat>
      </div>
      {d.totals.amount === 0 ? (
        <Card>
          <EmptyState title="No hay facturas pendientes de cobro" />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card title="Cobro esperado por semana" className="xl:col-span-2">
            <div className="h-72 px-2 py-3" role="img" aria-label={`Cobro esperado por semana en las próximas 8 semanas: ${formatMoney(weeksExpected)} en total (estimado).`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                  <YAxis tickFormatter={(v: number) => `$${formatNumber(v)}`} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={64} />
                  <Tooltip formatter={(v, name) => [formatMoney(v), name]} labelFormatter={(l) => `Semana ${String(l)}`} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="amount" name="Por vencer" fill="#cbd5e1" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="expected" name="Esperado" fill="#14a394" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card title="Facturas vencidas por tramo">
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th>Días vencida</th>
                    <th className="num">Facturas</th>
                    <th className="num">Monto</th>
                    <th className="num">Prob.</th>
                    <th className="num">Esperado</th>
                  </tr>
                </thead>
                <tbody>
                  {d.overdue.buckets.map((b) => (
                    <tr key={b.range}>
                      <td>{b.range}</td>
                      <td className="num">{formatNumber(b.count)}</td>
                      <td className="num">{formatMoney(b.amount)}</td>
                      <td className="num">{formatPercent(b.probability)}</td>
                      <td className="num">{formatMoney(b.expected)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="num">{formatNumber(d.overdue.count)}</td>
                    <td className="num">{formatMoney(d.overdue.amount)}</td>
                    <td />
                    <td className="num">{formatMoney(d.overdue.expected)}</td>
                  </tr>
                </tfoot>
              </table>
            </TableWrap>
          </Card>
        </div>
      )}
    </div>
  );
}

/* ------------------------ Tarjeta del tablero ------------------------ */

/** "Alertas de predicción" del tablero: críticos de stock y cobro esperado de la semana. Oculta sin permisos. */
export function ForecastAlertsCard() {
  const access = useForecastAccess();
  const stock = useApiQuery<StockoutForecast>(access.stock ? '/reports/forecast/stockout' : null);
  const cash = useApiQuery<CashflowForecast>(access.cobranza ? '/reports/forecast/cashflow' : null);
  if (!access.stock && !access.cobranza) return null;

  const critical = stock.data?.items.filter((i) => i.status === 'critical') ?? [];
  const week = cash.data?.weeks[0];
  const link = (tab: ForecastTab, text: string) => (
    <Link to={`/reportes/predicciones?tab=${tab}`} className="text-xs font-medium text-brand-700 hover:underline">
      {text}
    </Link>
  );

  return (
    <Card title="Alertas de predicción" actions={link(access.stock ? 'stock' : 'cobranza', 'Ver predicciones')}>
      <div className={cx('grid grid-cols-1 divide-y divide-slate-100', access.stock && access.cobranza && 'md:grid-cols-2 md:divide-x md:divide-y-0')}>
        {access.stock && (
          <section aria-label="Productos en riesgo crítico de quiebre" className="px-4 py-3">
            <h3 className="text-xs font-medium text-slate-500">Productos críticos</h3>
            <QueryView query={stock}>
              {() =>
                critical.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-600">Ningún producto en riesgo crítico de quiebre.</p>
                ) : (
                  <ul className="mt-1 divide-y divide-slate-100">
                    {critical.slice(0, 5).map((p) => (
                      <li key={p.productId} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                        <div className="min-w-0">
                          <p className="truncate text-slate-800">{p.name}</p>
                          <p className="text-xs text-slate-500">
                            {p.stockoutDate ? `Se agota el ${formatDate(p.stockoutDate)}` : 'Sin stock'}
                            {p.reorderQty > 0 && ` · Reponer ${formatNumber(p.reorderQty)}`}
                          </p>
                        </div>
                        <Badge tone="red">{p.coverageDays === null ? 'Crítico' : `${formatNumber(p.coverageDays)} d`}</Badge>
                      </li>
                    ))}
                    {critical.length > 5 && <li className="py-1.5 text-xs text-slate-500">y {critical.length - 5} más</li>}
                  </ul>
                )
              }
            </QueryView>
          </section>
        )}
        {access.cobranza && (
          <section aria-label="Cobro esperado de esta semana" className="px-4 py-3">
            <h3 className="text-xs font-medium text-slate-500">Cobro esperado esta semana</h3>
            <QueryView query={cash}>
              {() => (
                <>
                  <p className="num mt-1 text-left text-xl font-semibold text-slate-900">{formatMoney(week?.expected ?? 0)}</p>
                  <p className="text-xs text-slate-500">
                    {week ? `${formatNumber(week.count)} ${week.count === 1 ? 'factura vence' : 'facturas vencen'} del ${formatDate(week.weekStart)} al ${formatDate(week.weekEnd)}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-amber-800">Estimado: no hay registro de pagos.</p>
                </>
              )}
            </QueryView>
          </section>
        )}
      </div>
    </Card>
  );
}
