import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { useApiQuery } from '../lib/queries';
import { formatDate, formatMoney, formatNumber, formatPercent, toNumber } from '../lib/format';
import type { Kpis } from '../lib/types';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, TableWrap, cx } from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { ForecastAlertsCard } from './ForecastPage';

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: 'warn' }) {
  return (
    <div className={cx('rounded-lg border bg-white px-4 py-3 shadow-xs', tone === 'warn' ? 'border-amber-200' : 'border-slate-200')}>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="num mt-1 text-left text-xl font-semibold text-slate-900">{value}</p>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function Variation({ current, previous }: { current: number; previous: number }) {
  if (!previous) return <span>Sin ventas el mes anterior</span>;
  const v = (current - previous) / previous;
  const up = v >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cx('inline-flex items-center gap-0.5', up ? 'text-emerald-700' : 'text-red-700')}>
      <Icon className="size-3.5" aria-hidden />
      {formatPercent(Math.abs(v))} vs. mes anterior ({formatMoney(previous)})
    </span>
  );
}

const shortDay = (d: string) => {
  const [, m, day] = d.split('-');
  return `${day}/${m}`;
};

export function DashboardPage() {
  const { me, can } = useAuth();
  const q = useApiQuery<Kpis>('/dashboard/kpis');
  const company = me?.companies.find((c) => c.id === me.activeCompanyId);

  return (
    <>
      <PageHeader title="Tablero" subtitle={company ? `${company.name} · indicadores del mes en curso` : undefined} />
      {q.isPending ? (
        <LoadingState />
      ) : q.error || !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <DashboardBody k={q.data} canInvoices={can('sales:invoice:read')} />
      )}
    </>
  );
}

function DashboardBody({ k, canInvoices }: { k: Kpis; canInvoices: boolean }) {
  const sales = toNumber(k.sales_month);
  const margin = toNumber(k.gross_margin_month);
  const trend = k.salesTrend.map((d) => ({ day: d.day, sales: toNumber(d.sales) }));
  const trendTotal = trend.reduce((s, d) => s + d.sales, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Ventas del mes" value={formatMoney(sales)} sub={<Variation current={sales} previous={toNumber(k.sales_prev_month)} />} />
        <Kpi label="Margen bruto del mes" value={formatMoney(margin)} sub={sales ? `${formatPercent(margin / sales)} sobre ventas` : `${formatNumber(k.invoices_month)} facturas emitidas`} />
        <Kpi
          label="Cuentas por cobrar"
          value={formatMoney(k.receivables)}
          tone={toNumber(k.overdue) > 0 ? 'warn' : undefined}
          sub={toNumber(k.overdue) > 0 ? <span className="text-amber-800">{formatMoney(k.overdue)} vencido</span> : 'Sin saldo vencido'}
        />
        <Kpi label="Valor del inventario" value={formatMoney(k.inventory_value)} sub={`${formatNumber(k.open_orders)} pedidos abiertos`} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Ventas de los últimos 14 días" className="xl:col-span-2" actions={<span className="text-xs text-slate-500">Total {formatMoney(trendTotal)}</span>}>
          <div className="h-64 px-2 py-3" role="img" aria-label={`Gráfica de ventas diarias de los últimos 14 días. Total ${formatMoney(trendTotal)}.`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#14a394" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#14a394" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tickFormatter={shortDay} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
                <YAxis tickFormatter={(v: number) => `$${formatNumber(v)}`} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={64} />
                <Tooltip formatter={(v) => [formatMoney(v), 'Ventas']} labelFormatter={(l) => formatDate(String(l))} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                <Area type="monotone" dataKey="sales" stroke="#0d8478" strokeWidth={2} fill="url(#salesFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Stock bajo" actions={<Link to="/inventario" className="text-xs font-medium text-brand-700 hover:underline">Ver existencias</Link>}>
          {k.lowStock.length === 0 ? (
            <EmptyState title="Ningún producto bajo el mínimo" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {k.lowStock.map((p) => (
                <li key={p.sku} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate text-slate-800">{p.name}</p>
                    <p className="font-mono text-xs text-slate-500">{p.sku}</p>
                  </div>
                  <Badge tone={toNumber(p.quantity) <= 0 ? 'red' : 'amber'}>{formatNumber(p.quantity)} u.</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <ForecastAlertsCard />

      <Card title="Facturas recientes" actions={canInvoices ? <Link to="/ventas/facturas" className="text-xs font-medium text-brand-700 hover:underline">Ver todas</Link> : undefined}>
        {k.recentInvoices.length === 0 ? (
          <EmptyState title="Aún no hay facturas" />
        ) : (
          <TableWrap>
            <table className="table-erp">
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Cliente</th>
                  <th>Emisión</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {k.recentInvoices.map((i) => (
                  <tr key={i.id}>
                    <td className="font-mono">{canInvoices ? <Link className="text-brand-700 hover:underline" to={`/ventas/facturas/${i.id}`}>{i.number}</Link> : i.number}</td>
                    <td>{i.customer}</td>
                    <td>{formatDate(i.issue_date)}</td>
                    <td className="num">{formatMoney(i.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
