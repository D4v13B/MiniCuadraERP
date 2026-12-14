import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { qs } from '../lib/api';
import { formatDate, formatMoney, formatNumber, toNumber, todayIso } from '../lib/format';
import { useApiQuery } from '../lib/queries';
import type { AgingRow, BalanceSheet, IncomeStatement, StatementLine, TrialBalance } from '../lib/types';
import { Card, EmptyState, PageHeader, QueryView, TableWrap, TextInput, cx } from '../components/ui';
import { ACCOUNT_TYPE_LABEL } from './AccountingPages';

function firstOfYear() {
  return `${new Date().getFullYear()}-01-01`;
}

function DateRange({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <TextInput label="Desde" type="date" className="w-40" value={from} onChange={(e) => onFrom(e.target.value)} />
      <TextInput label="Hasta" type="date" className="w-40" value={to} onChange={(e) => onTo(e.target.value)} />
    </div>
  );
}

function BalancedFlag({ balanced, label }: { balanced: boolean; label: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium', balanced ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}>
      {balanced ? <CheckCircle2 className="size-3.5" aria-hidden /> : <AlertTriangle className="size-3.5" aria-hidden />}
      {label}
    </span>
  );
}

/* --------------------------- Balance de prueba --------------------------- */

export function TrialBalancePage() {
  const [from, setFrom] = useState(firstOfYear());
  const [to, setTo] = useState(todayIso());
  const q = useApiQuery<TrialBalance>(`/reports/trial-balance${qs({ from, to })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader title="Balance de prueba" subtitle="Sumas de débitos y créditos por cuenta (asientos posteados)" actions={<DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />} />
      <Card
        actions={q.data && <BalancedFlag balanced={q.data.totals.balanced} label={q.data.totals.balanced ? 'Cuadrado' : 'Descuadrado'} />}
        title={`Del ${formatDate(from)} al ${formatDate(to)}`}
      >
        <QueryView query={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="Sin movimientos en el rango" />}>
          {(d) => (
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Cuenta</th>
                    <th>Tipo</th>
                    <th className="num">Débitos</th>
                    <th className="num">Créditos</th>
                    <th className="num">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((r) => (
                    <tr key={r.code}>
                      <td className="font-mono text-xs">{r.code}</td>
                      <td>{r.name}</td>
                      <td className="text-slate-600">{r.type ? (ACCOUNT_TYPE_LABEL[r.type as keyof typeof ACCOUNT_TYPE_LABEL] ?? r.type) : ''}</td>
                      <td className="num">{formatMoney(r.debit)}</td>
                      <td className="num">{formatMoney(r.credit)}</td>
                      <td className="num">{formatMoney(toNumber(r.debit) - toNumber(r.credit))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>Totales</td>
                    <td className="num">{formatMoney(d.totals.debit)}</td>
                    <td className="num">{formatMoney(d.totals.credit)}</td>
                    <td className="num">{formatMoney(toNumber(d.totals.debit) - toNumber(d.totals.credit))}</td>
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

/* ------------------------- Estados financieros ------------------------- */

function StatementSection({ title, lines, total, totalLabel }: { title: string; lines: StatementLine[]; total: number; totalLabel: string }) {
  return (
    <>
      <tr>
        <th colSpan={3} scope="colgroup" className="bg-slate-50 px-3 pt-3 pb-1 text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
          {title}
        </th>
      </tr>
      {lines.length === 0 ? (
        <tr>
          <td colSpan={3} className="text-slate-400 italic">
            Sin movimientos
          </td>
        </tr>
      ) : (
        lines.map((l) => (
          <tr key={l.code}>
            <td className="w-28 font-mono text-xs">{l.code}</td>
            <td>{l.name}</td>
            <td className="num">{formatMoney(l.amount)}</td>
          </tr>
        ))
      )}
      <tr>
        <td />
        <td className="font-semibold text-slate-900">{totalLabel}</td>
        <td className="num border-t border-slate-300 font-semibold text-slate-900">{formatMoney(total)}</td>
      </tr>
    </>
  );
}

function StatementTable({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <TableWrap>
      <table className="table-erp">
        <thead className="sr-only">
          <tr>
            <th>Código</th>
            <th>Cuenta</th>
            <th>Monto</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </TableWrap>
  );
}

export function IncomeStatementPage() {
  const [from, setFrom] = useState(firstOfYear());
  const [to, setTo] = useState(todayIso());
  const q = useApiQuery<IncomeStatement>(`/reports/income-statement${qs({ from, to })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader title="Estado de resultados" actions={<DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />} />
      <Card title={`Del ${formatDate(from)} al ${formatDate(to)}`} className="max-w-3xl">
        <QueryView query={q}>
          {(d) => (
            <StatementTable
              footer={
                <tr>
                  <td />
                  <td>{toNumber(d.netIncome) >= 0 ? 'Utilidad neta' : 'Pérdida neta'}</td>
                  <td className={cx('num', toNumber(d.netIncome) < 0 && 'text-red-700')}>{formatMoney(d.netIncome)}</td>
                </tr>
              }
            >
              <StatementSection title="Ingresos" lines={d.income} total={d.totalIncome} totalLabel="Total ingresos" />
              <StatementSection title="Costos y gastos" lines={d.expenses} total={d.totalExpenses} totalLabel="Total costos y gastos" />
            </StatementTable>
          )}
        </QueryView>
      </Card>
    </>
  );
}

export function BalanceSheetPage() {
  const [asOf, setAsOf] = useState(todayIso());
  const q = useApiQuery<BalanceSheet>(`/reports/balance-sheet${qs({ asOf })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader title="Estado de situación financiera" actions={<TextInput label="Al" type="date" className="w-40" value={asOf} onChange={(e) => setAsOf(e.target.value)} />} />
      <QueryView query={q}>
        {(d) => (
          <div className="grid max-w-5xl grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title={`Activos al ${formatDate(d.asOf ?? asOf)}`}>
              <StatementTable>
                <StatementSection title="Activos" lines={d.assets} total={d.totals.assets} totalLabel="Total activos" />
              </StatementTable>
            </Card>
            <Card title="Pasivos y patrimonio" actions={<BalancedFlag balanced={d.totals.balanced} label={d.totals.balanced ? 'Activo = Pasivo + Patrimonio' : 'No cuadra'} />}>
              <StatementTable
                footer={
                  <tr>
                    <td />
                    <td>Total pasivo + patrimonio</td>
                    <td className="num">{formatMoney(toNumber(d.totals.liabilities) + toNumber(d.totals.equity))}</td>
                  </tr>
                }
              >
                <StatementSection title="Pasivos" lines={d.liabilities} total={d.totals.liabilities} totalLabel="Total pasivos" />
                <StatementSection title="Patrimonio" lines={d.equity} total={d.totals.equity} totalLabel="Total patrimonio" />
              </StatementTable>
            </Card>
          </div>
        )}
      </QueryView>
    </>
  );
}

/* --------------------------- Cartera por edades --------------------------- */

const BUCKETS: Array<{ k: keyof AgingRow; label: string }> = [
  { k: 'current', label: 'Por vencer' },
  { k: 'd1_30', label: '1–30 días' },
  { k: 'd31_60', label: '31–60 días' },
  { k: 'd61_90', label: '61–90 días' },
  { k: 'd90_plus', label: '+90 días' },
];

export function AgingPage() {
  const q = useApiQuery<{ data: AgingRow[]; total: number }>('/reports/receivables-aging');
  return (
    <>
      <PageHeader title="Cartera por edades" subtitle="Saldos de facturas por cobrar según días de vencimiento" />
      <Card>
        <QueryView query={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="No hay cuentas por cobrar pendientes" />}>
          {(d) => {
            const sum = (k: keyof AgingRow) => d.data.reduce((s, r) => s + toNumber(r[k]), 0);
            return (
              <TableWrap>
                <table className="table-erp">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      {BUCKETS.map((b) => (
                        <th key={b.k} className="num">
                          {b.label}
                        </th>
                      ))}
                      <th className="num">Vencido</th>
                      <th className="num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((r) => (
                      <tr key={r.customer}>
                        <td className="font-medium text-slate-900">{r.customer}</td>
                        {BUCKETS.map((b) => (
                          <td key={b.k} className={cx('num', b.k !== 'current' && toNumber(r[b.k]) > 0 && 'text-amber-800', b.k === 'd90_plus' && toNumber(r[b.k]) > 0 && 'font-medium text-red-700')}>
                            {toNumber(r[b.k]) ? formatMoney(r[b.k]) : '—'}
                          </td>
                        ))}
                        <td className={cx('num', toNumber(r.overdue) > 0 && 'font-medium text-red-700')}>{formatMoney(r.overdue)}</td>
                        <td className="num font-medium">{formatMoney(r.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      {BUCKETS.map((b) => (
                        <td key={b.k} className="num">
                          {formatMoney(sum(b.k))}
                        </td>
                      ))}
                      <td className="num">{formatMoney(sum('overdue'))}</td>
                      <td className="num">{formatMoney(d.total)}</td>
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

/* ---------------------------- Resumen de ventas ---------------------------- */

interface SalesSummary {
  from?: string;
  to?: string;
  total: number;
  byDay: Array<{ day: string; sales: number; invoices?: number }>;
  byCustomer: Array<{ name?: string; customer?: string; sales: number; invoices?: number }>;
  byProduct: Array<{ name: string; quantity: number; sales: number; margin: number }>;
}

export function SalesSummaryPage() {
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(todayIso());
  const q = useApiQuery<SalesSummary>(`/reports/sales-summary${qs({ from, to })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader title="Resumen de ventas" actions={<DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />} />
      <QueryView query={q}>
        {(d) => (
          <div className="space-y-4">
            <Card title="Ventas por día" actions={<span className="text-sm font-semibold text-slate-900">{formatMoney(d.total)}</span>}>
              <div className="h-56 px-2 py-3" role="img" aria-label={`Ventas por día, total ${formatMoney(d.total)}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.byDay.map((x) => ({ ...x, sales: toNumber(x.sales) }))} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="day" tickFormatter={(v: string) => v.slice(8, 10) + '/' + v.slice(5, 7)} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                    <YAxis tickFormatter={(v: number) => `$${formatNumber(v)}`} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={64} />
                    <Tooltip formatter={(v) => [formatMoney(v), 'Ventas']} labelFormatter={(l) => formatDate(String(l))} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                    <Bar dataKey="sales" fill="#14a394" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card title="Por cliente">
                {d.byCustomer.length === 0 ? (
                  <EmptyState title="Sin ventas en el rango" />
                ) : (
                  <TableWrap>
                    <table className="table-erp">
                      <thead>
                        <tr>
                          <th>Cliente</th>
                          <th className="num">Facturas</th>
                          <th className="num">Ventas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.byCustomer.map((c, i) => (
                          <tr key={i}>
                            <td>{c.name ?? c.customer}</td>
                            <td className="num">{c.invoices !== undefined ? formatNumber(c.invoices) : '—'}</td>
                            <td className="num">{formatMoney(c.sales)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </Card>
              <Card title="Por producto">
                {d.byProduct.length === 0 ? (
                  <EmptyState title="Sin ventas en el rango" />
                ) : (
                  <TableWrap>
                    <table className="table-erp">
                      <thead>
                        <tr>
                          <th>Producto</th>
                          <th className="num">Cantidad</th>
                          <th className="num">Ventas</th>
                          <th className="num">Margen</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.byProduct.map((p, i) => (
                          <tr key={i}>
                            <td>{p.name}</td>
                            <td className="num">{formatNumber(p.quantity)}</td>
                            <td className="num">{formatMoney(p.sales)}</td>
                            <td className="num">{formatMoney(p.margin)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </Card>
            </div>
          </div>
        )}
      </QueryView>
    </>
  );
}
