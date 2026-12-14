import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, CheckCircle2, Lock, Plus, Trash2, Undo2 } from 'lucide-react';
import { JournalEntryInput, round2 } from '@cuadra/shared';
import { useAuth } from '../auth/AuthContext';
import { api, qs } from '../lib/api';
import { fieldErrors } from '../lib/forms';
import { formatDate, formatDateTime, formatMoney, toNumber, todayIso } from '../lib/format';
import { INVALIDATES, useApiMutation, useApiQuery, useDebounced } from '../lib/queries';
import type { Account, AccountType, JournalEntry, JournalEntryDetail, List, Period } from '../lib/types';
import { Badge, Button, Card, EmptyState, ErrorState, InlineError, LoadingState, Modal, PageHeader, QueryView, SearchInput, SelectInput, StatusBadge, TableWrap, TextInput, cx } from '../components/ui';
import { useToast } from '../components/toast';

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = { asset: 'Activo', liability: 'Pasivo', equity: 'Patrimonio', income: 'Ingreso', expense: 'Gasto' };
const SOURCE_LABEL: Record<string, string> = { manual: 'Manual', invoice: 'Factura', inventory: 'Inventario', reversal: 'Reversa' };
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/* --------------------------- Plan de cuentas --------------------------- */

export function AccountsPage() {
  const q = useApiQuery<List<Account>>('/accounting/accounts');
  const [filter, setFilter] = useState('');
  const [hideEmpty, setHideEmpty] = useState(false);
  return (
    <>
      <PageHeader title="Plan de cuentas" subtitle="Catálogo con saldos acumulados de asientos posteados" />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-3">
          <SearchInput value={filter} onChange={setFilter} placeholder="Filtrar por código o nombre…" label="Filtrar cuentas" />
          <label className="inline-flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="size-4 accent-brand-600" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
            Ocultar cuentas sin movimiento
          </label>
        </div>
        <QueryView query={q} isEmpty={(d) => d.data.length === 0}>
          {(d) => {
            const f = filter.trim().toLowerCase();
            const rows = d.data.filter((a) => (!f || a.code.startsWith(f) || a.name.toLowerCase().includes(f)) && (!hideEmpty || toNumber(a.debit) || toNumber(a.credit) || !a.is_postable));
            return rows.length === 0 ? (
              <EmptyState title="Ninguna cuenta coincide" />
            ) : (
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
                    {rows.map((a) => {
                      const depth = a.code.split('.').length - 1;
                      return (
                        <tr key={a.id} className={a.is_postable ? '' : 'bg-slate-50/60'}>
                          <td className="font-mono text-xs">{a.code}</td>
                          <td className={a.is_postable ? '' : 'font-semibold text-slate-900'} style={{ paddingLeft: `${0.75 + depth * 1}rem` }}>
                            {a.name}
                            {a.system_role && (
                              <span className="ml-2">
                                <Badge tone="brand">{a.system_role}</Badge>
                              </span>
                            )}
                          </td>
                          <td className="text-slate-600">{ACCOUNT_TYPE_LABEL[a.type] ?? a.type}</td>
                          <td className="num">{a.is_postable ? formatMoney(a.debit) : ''}</td>
                          <td className="num">{a.is_postable ? formatMoney(a.credit) : ''}</td>
                          <td className={cx('num', a.is_postable && 'font-medium')}>{a.is_postable ? formatMoney(a.balance) : ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            );
          }}
        </QueryView>
      </Card>
    </>
  );
}

/* ----------------------------- Libro diario ----------------------------- */

export function JournalPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('');
  const dq = useDebounced(q);
  const list = useApiQuery<List<JournalEntry>>(`/accounting/journal-entries${qs({ q: dq, source, status, limit: 200 })}`, { keepPrevious: true });
  return (
    <>
      <PageHeader
        title="Libro diario"
        actions={
          can('accounting:journal:write') && (
            <Link to="/contabilidad/asientos/nuevo" className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs hover:bg-brand-700">
              <Plus className="size-4" aria-hidden /> Asiento manual
            </Link>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar en la descripción…" />
          <SelectInput label="Origen" className="w-40" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(SOURCE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Estado" className="w-36" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos</option>
            <option value="draft">Borrador</option>
            <option value="posted">Posteado</option>
          </SelectInput>
        </div>
        <QueryView query={list} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="Sin asientos con estos filtros" />}>
          {(d) => (
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th className="w-20">N.º</th>
                    <th>Fecha</th>
                    <th>Descripción</th>
                    <th>Origen</th>
                    <th>Estado</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((e) => (
                    <tr key={e.id} className="cursor-pointer" onClick={() => navigate(`/contabilidad/diario/${e.id}`)}>
                      <td className="font-mono">
                        <Link to={`/contabilidad/diario/${e.id}`} className="text-brand-700 hover:underline" onClick={(ev) => ev.stopPropagation()}>
                          {e.number ?? 'Borrador'}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap">{formatDate(e.date)}</td>
                      <td>{e.description}</td>
                      <td>{SOURCE_LABEL[e.source] ?? e.source}</td>
                      <td>
                        <StatusBadge status={e.status} />
                      </td>
                      <td className="num">{formatMoney(e.total)}</td>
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

export function JournalEntryPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<'post' | 'reverse' | null>(null);
  const q = useApiQuery<JournalEntryDetail>(`/accounting/journal-entries/${id}`);
  const act = useApiMutation(
    (a: 'post' | 'reverse') => api.post<{ id?: string; number?: number; reversal?: { id: string } }>(`/accounting/journal-entries/${id}/${a}`),
    [...INVALIDATES.accounting],
    (r, a) => {
      setConfirm(null);
      if (a === 'post') toast.success(`Asiento posteado${r?.number ? ` con el N.º ${r.number}` : ''}`);
      else {
        toast.success('Asiento reversado');
        const revId = r?.reversal?.id ?? (r?.id && r.id !== id ? r.id : undefined);
        if (revId) navigate(`/contabilidad/diario/${revId}`);
      }
    },
  );

  if (q.isPending) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const e = q.data;
  const totals = e.lines.reduce((s, l) => ({ debit: s.debit + toNumber(l.debit), credit: s.credit + toNumber(l.credit) }), { debit: 0, credit: 0 });
  const canPost = can('accounting:journal:post');

  return (
    <>
      <Link to="/contabilidad/diario" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> Libro diario
      </Link>
      <PageHeader
        title={e.number ? `Asiento N.º ${e.number}` : 'Asiento en borrador'}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge status={e.status} /> {formatDate(e.date)} · {SOURCE_LABEL[e.source] ?? e.source}
            {e.posted_at && ` · posteado ${formatDateTime(e.posted_at)}`}
            {e.reversal_of && (
              <Link className="text-brand-700 hover:underline" to={`/contabilidad/diario/${e.reversal_of}`}>
                · reversa de otro asiento
              </Link>
            )}
          </span>
        }
        actions={
          canPost && (
            <>
              {e.status === 'draft' && (
                <Button variant="primary" onClick={() => setConfirm('post')} icon={<CheckCircle2 className="size-4" aria-hidden />}>
                  Postear
                </Button>
              )}
              {e.status === 'posted' && (
                <Button onClick={() => setConfirm('reverse')} icon={<Undo2 className="size-4" aria-hidden />}>
                  Reversar
                </Button>
              )}
            </>
          )
        }
      />
      <Card title={e.description}>
        <TableWrap>
          <table className="table-erp">
            <thead>
              <tr>
                <th>Código</th>
                <th>Cuenta</th>
                <th>Detalle</th>
                <th className="num">Débito</th>
                <th className="num">Crédito</th>
              </tr>
            </thead>
            <tbody>
              {e.lines.map((l, i) => (
                <tr key={i}>
                  <td className="font-mono text-xs">{l.code}</td>
                  <td className={toNumber(l.credit) > 0 ? 'pl-8' : ''}>{l.name}</td>
                  <td className="text-slate-500">{l.description ?? ''}</td>
                  <td className="num">{toNumber(l.debit) ? formatMoney(l.debit) : ''}</td>
                  <td className="num">{toNumber(l.credit) ? formatMoney(l.credit) : ''}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Totales</td>
                <td className="num">{formatMoney(totals.debit)}</td>
                <td className="num">{formatMoney(totals.credit)}</td>
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      </Card>
      {confirm && (
        <Modal
          open
          onClose={() => !act.isPending && setConfirm(null)}
          title={confirm === 'post' ? 'Postear asiento' : 'Reversar asiento'}
          footer={
            <>
              <Button onClick={() => setConfirm(null)} disabled={act.isPending}>
                Volver
              </Button>
              <Button variant="primary" loading={act.isPending} onClick={() => act.mutate(confirm)}>
                {confirm === 'post' ? 'Postear' : 'Reversar'}
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700">
            {confirm === 'post'
              ? 'El asiento recibirá su número consecutivo y afectará los saldos. Un asiento posteado no se edita: solo puede reversarse.'
              : 'Se creará un asiento nuevo con los débitos y créditos invertidos. El asiento original se conserva.'}
          </p>
          <div className="mt-3">
            <InlineError error={act.error} />
          </div>
        </Modal>
      )}
    </>
  );
}

/* ---------------------------- Asiento manual ---------------------------- */

interface EntryLine {
  key: number;
  accountCode: string;
  debit: string;
  credit: string;
  description: string;
}
let entrySeq = 0;
const blankLine = (): EntryLine => ({ key: ++entrySeq, accountCode: '', debit: '', credit: '', description: '' });

export function NewJournalEntryPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const accounts = useApiQuery<List<Account>>('/accounting/accounts');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<EntryLine[]>(() => [blankLine(), blankLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const postable = useMemo(() => (accounts.data?.data ?? []).filter((a) => a.is_postable), [accounts.data]);
  const totalDebit = round2(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const totalCredit = round2(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
  const diff = round2(totalDebit - totalCredit);
  const balanced = diff === 0 && totalDebit > 0;

  const save = useApiMutation(
    (body: unknown) => api.post<JournalEntryDetail>('/accounting/journal-entries', body),
    [...INVALIDATES.accounting],
    (r) => {
      toast.success('Borrador guardado. Revíselo y postéelo para afectar los saldos.');
      navigate(`/contabilidad/diario/${r.id}`);
    },
  );

  const update = (key: number, patch: Partial<EntryLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const payload = {
      date,
      description,
      lines: lines
        .filter((l) => l.accountCode || l.debit || l.credit)
        .map((l) => ({ accountCode: l.accountCode, debit: l.debit || 0, credit: l.credit || 0, description: l.description.trim() || undefined })),
    };
    const parsed = JournalEntryInput.safeParse(payload);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  if (accounts.isPending) return <LoadingState />;
  if (accounts.error) return <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />;

  return (
    <>
      <PageHeader title="Asiento manual" subtitle="Se guarda como borrador; el posteo se hace desde el detalle del asiento." />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Card>
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-4">
            <TextInput label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} error={errors.date} required />
            <TextInput label="Descripción" className="sm:col-span-3" value={description} onChange={(e) => setDescription(e.target.value)} error={errors.description} required maxLength={300} />
          </div>
        </Card>
        <Card title="Líneas" actions={<Button size="sm" onClick={() => setLines((ls) => [...ls, blankLine()])} icon={<Plus className="size-3.5" aria-hidden />}>Agregar línea</Button>}>
          {errors.lines && (
            <p role="alert" className="px-4 pt-3 text-sm text-red-600">
              {errors.lines === 'Agregue al menos 2' ? 'El asiento necesita al menos 2 líneas' : errors.lines}
            </p>
          )}
          <TableWrap>
            <table className="table-erp">
              <thead>
                <tr>
                  <th className="min-w-[16rem]">Cuenta</th>
                  <th className="min-w-[10rem]">Detalle</th>
                  <th className="num w-36">Débito</th>
                  <th className="num w-36">Crédito</th>
                  <th className="w-10">
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const n = idx + 1;
                  return (
                    <tr key={l.key}>
                      <td>
                        <label htmlFor={`je-${l.key}-acc`} className="sr-only">
                          Cuenta de la línea {n}
                        </label>
                        <select id={`je-${l.key}-acc`} className="input-erp" value={l.accountCode} onChange={(e) => update(l.key, { accountCode: e.target.value })}>
                          <option value="">Seleccione…</option>
                          {postable.map((a) => (
                            <option key={a.id} value={a.code}>
                              {a.code} · {a.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <label htmlFor={`je-${l.key}-desc`} className="sr-only">
                          Detalle de la línea {n}
                        </label>
                        <input id={`je-${l.key}-desc`} className="input-erp" value={l.description} maxLength={200} onChange={(e) => update(l.key, { description: e.target.value })} />
                      </td>
                      <td>
                        <label htmlFor={`je-${l.key}-d`} className="sr-only">
                          Débito de la línea {n}
                        </label>
                        <input
                          id={`je-${l.key}-d`}
                          className="input-erp text-right"
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          value={l.debit}
                          onChange={(e) => update(l.key, { debit: e.target.value, credit: e.target.value ? '' : l.credit })}
                        />
                      </td>
                      <td>
                        <label htmlFor={`je-${l.key}-c`} className="sr-only">
                          Crédito de la línea {n}
                        </label>
                        <input
                          id={`je-${l.key}-c`}
                          className="input-erp text-right"
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          value={l.credit}
                          onChange={(e) => update(l.key, { credit: e.target.value, debit: e.target.value ? '' : l.debit })}
                        />
                      </td>
                      <td>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={lines.length <= 2}
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                          aria-label={`Quitar línea ${n}`}
                          icon={<Trash2 className="size-3.5" aria-hidden />}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>
                    <span role="status" aria-live="polite" className={cx('inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium', balanced ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800')}>
                      {balanced ? 'Cuadrado' : totalDebit === 0 && totalCredit === 0 ? 'Ingrese montos' : `Descuadre de ${formatMoney(Math.abs(diff))} ${diff > 0 ? '(faltan créditos)' : '(faltan débitos)'}`}
                    </span>
                  </td>
                  <td className="num">{formatMoney(totalDebit)}</td>
                  <td className="num">{formatMoney(totalCredit)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </TableWrap>
        </Card>
        <InlineError error={save.error} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" loading={save.isPending}>
            Guardar borrador
          </Button>
          <Button onClick={() => navigate('/contabilidad/diario')}>Cancelar</Button>
        </div>
      </form>
    </>
  );
}

/* ------------------------------- Periodos ------------------------------- */

export function PeriodsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const q = useApiQuery<List<Period>>('/accounting/periods');
  const [closing, setClosing] = useState<Period | null>(null);
  const close = useApiMutation(
    (p: Period) => api.post(`/accounting/periods/${p.id}/close`),
    [...INVALIDATES.accounting],
    (_r, p) => {
      toast.success(`Periodo ${MONTHS[p.month - 1]} ${p.year} cerrado`);
      setClosing(null);
    },
  );
  return (
    <>
      <PageHeader title="Periodos contables" subtitle="Un periodo cerrado no admite nuevos asientos con fecha dentro de él." />
      <Card>
        <QueryView query={q} isEmpty={(d) => d.data.length === 0}>
          {(d) => (
            <TableWrap>
              <table className="table-erp">
                <thead>
                  <tr>
                    <th>Periodo</th>
                    <th>Estado</th>
                    <th>Cerrado el</th>
                    {can('accounting:period:close') && (
                      <th className="w-32">
                        <span className="sr-only">Acciones</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((p) => (
                    <tr key={p.id}>
                      <td className="capitalize">
                        {MONTHS[p.month - 1]} {p.year}
                      </td>
                      <td>
                        <StatusBadge status={p.status} />
                      </td>
                      <td>{p.closed_at ? formatDateTime(p.closed_at) : '—'}</td>
                      {can('accounting:period:close') && (
                        <td>
                          {p.status === 'open' && (
                            <Button size="sm" onClick={() => setClosing(p)} icon={<Lock className="size-3.5" aria-hidden />}>
                              Cerrar
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </QueryView>
      </Card>
      {closing && (
        <Modal
          open
          onClose={() => !close.isPending && setClosing(null)}
          title={`Cerrar ${MONTHS[closing.month - 1]} ${closing.year}`}
          footer={
            <>
              <Button onClick={() => setClosing(null)} disabled={close.isPending}>
                Volver
              </Button>
              <Button variant="danger" loading={close.isPending} onClick={() => close.mutate(closing)}>
                Cerrar periodo
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700">Después del cierre no se podrán registrar ni postear asientos con fecha en este periodo.</p>
          <div className="mt-3">
            <InlineError error={close.error} />
          </div>
        </Modal>
      )}
    </>
  );
}
