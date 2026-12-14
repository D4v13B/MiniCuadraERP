import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CashflowForecast, SalesForecast, StockoutForecast } from '../lib/types';

// La UI solo refleja permisos: se simula el contexto de auth y las respuestas de la API.
const auth = vi.hoisted(() => ({ permissions: [] as string[], modules: ['sales', 'inventory'] }));
const get = vi.hoisted(() => vi.fn());

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    companyId: 'company-a',
    me: { permissions: auth.permissions, modules: auth.modules },
    can: (p: string) => auth.permissions.includes(p),
  }),
}));
vi.mock('../lib/api', async (orig) => ({ ...(await orig<typeof import('../lib/api')>()), api: { get } }));

// recharts (ResponsiveContainer) usa ResizeObserver, que jsdom no implementa.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const { ForecastAlertsCard, ForecastPage, SalesForecastView, sortByStatus } = await import('./ForecastPage');

const SALES_INSUFFICIENT: SalesForecast = {
  horizon: 30,
  productId: null,
  metric: 'amount',
  method: 'linear_trend_weekday',
  confidence: 0.8,
  asOf: '2026-12-14',
  insufficientData: true,
  history: [
    { date: '2026-12-13', value: 120 },
    { date: '2026-12-14', value: 0 },
  ],
  forecast: [],
  totals: { value: 0, low: 0, high: 0 },
};

const item = (sku: string, status: 'critical' | 'warning' | 'ok', coverageDays: number | null, reorderQty: number) => ({
  productId: `p-${sku}`,
  sku,
  name: `Producto ${sku}`,
  stock: 6,
  avgDailyConsumption: 1.25,
  coverageDays,
  stockoutDate: coverageDays === null ? null : '2026-12-18',
  reorderQty,
  status,
});

const STOCKOUT: StockoutForecast = {
  asOf: '2026-12-14',
  windowDays: 28,
  leadTimeDays: 14,
  safetyDays: 7,
  // Orden de la API: por cobertura ascendente, null al final
  items: [item('W-1', 'warning', 10, 20), item('C-1', 'critical', 4.8, 21), item('OK-1', 'ok', null, 0), item('C-0', 'critical', null, 5)],
};

const CASHFLOW: CashflowForecast = {
  asOf: '2026-12-14',
  estimated: true,
  note: 'estimado: no hay registro de pagos',
  probabilityTable: [{ fromDays: 0, toDays: 30, probability: 0.9 }],
  weeks: Array.from({ length: 8 }, (_, i) => ({ weekStart: '2026-12-14', weekEnd: '2026-12-20', count: i === 0 ? 2 : 0, amount: i === 0 ? 1000 : 0, expected: i === 0 ? 900 : 0 })),
  beyond: { count: 0, amount: 0, expected: 0 },
  overdue: {
    count: 1,
    amount: 100,
    expected: 90,
    buckets: [{ range: '1-30', count: 1, amount: 100, probability: 0.9, expected: 90 }],
  },
  totals: { amount: 1100, expected: 990 },
};

function renderAt(ui: ReactNode, path = '/reportes/predicciones') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  get.mockImplementation(async (path: string) => {
    if (path.startsWith('/reports/forecast/sales')) return SALES_INSUFFICIENT;
    if (path === '/reports/forecast/stockout') return STOCKOUT;
    if (path === '/reports/forecast/cashflow') return CASHFLOW;
    if (path.startsWith('/products')) return { data: [] };
    throw new Error(`ruta inesperada ${path}`);
  });
});
afterEach(() => {
  get.mockReset();
  auth.permissions = [];
  auth.modules = ['sales', 'inventory'];
});

describe('ForecastPage', () => {
  it('muestra solo las pestañas permitidas (operador: Stock)', async () => {
    auth.permissions = ['inventory:read', 'products:read'];
    renderAt(<ForecastPage />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Stock']);
    expect(await screen.findByText('Producto C-1')).toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith(expect.stringContaining('/reports/forecast/sales'), expect.anything());
  });

  it('ventas con datos insuficientes muestra el estado vacío explicativo', async () => {
    auth.permissions = ['reports:sales', 'inventory:read', 'reports:read'];
    renderAt(<ForecastPage />);
    expect(screen.getByRole('tab', { name: 'Ventas' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Datos insuficientes para proyectar')).toBeInTheDocument();
    expect(screen.getByText(/Hay 1 día con ventas/)).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/reports/forecast/sales?horizon=30', expect.anything());
  });

  it('stock: ordena crítico → atención → ok y muestra "Reponer N"', async () => {
    auth.permissions = ['inventory:read'];
    renderAt(<ForecastPage />, '/reportes/predicciones?tab=stock');
    const table = await screen.findByRole('region', { name: 'Riesgo de quiebre por producto' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[1].textContent)).toEqual(['C-1', 'C-0', 'W-1', 'OK-1']);
    expect(within(rows[0]).getByText('Crítico')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Reponer 21')).toBeInTheDocument();
    expect(within(rows[3]).getByText('Sin consumo')).toBeInTheDocument();
  });

  it('cobranza: nota de estimado visible y tramos de vencidas; las pestañas se recorren con flechas', async () => {
    const user = userEvent.setup();
    auth.permissions = ['inventory:read', 'reports:read'];
    renderAt(<ForecastPage />, '/reportes/predicciones?tab=stock');
    screen.getByRole('tab', { name: 'Stock' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Cobranza' })).toHaveFocus();
    expect(await screen.findByText(/no hay registro de pagos/)).toBeInTheDocument();
    expect(screen.getByText('Facturas vencidas por tramo')).toBeInTheDocument();
    expect(screen.getByText('1-30')).toBeInTheDocument();
  });

  it('ventas con proyección: totales del horizonte y banda con la confianza de la API', () => {
    const d: SalesForecast = {
      ...SALES_INSUFFICIENT,
      productId: 'p-1',
      metric: 'quantity',
      insufficientData: false,
      forecast: [{ date: '2026-12-15', value: 10, low: 6, high: 14 }],
      totals: { value: 300, low: 180, high: 420 },
    };
    renderAt(<SalesForecastView d={d} />);
    expect(screen.getByText('Proyección a 30 días').nextSibling).toHaveTextContent('300 u.');
    expect(screen.getByText(/Escenario bajo \(80\s?%/).nextSibling).toHaveTextContent('180 u.');
    expect(screen.getByRole('img', { name: /proyección a 30 días: 300 u\./ })).toBeInTheDocument();
  });

  it('sortByStatus conserva el orden de la API dentro de cada estado', () => {
    expect(sortByStatus(STOCKOUT.items).map((i) => i.sku)).toEqual(['C-1', 'C-0', 'W-1', 'OK-1']);
  });
});

describe('ForecastAlertsCard', () => {
  it('se oculta sin permisos y no consulta la API', () => {
    auth.permissions = ['dashboard:read', 'reports:sales'];
    const { container } = renderAt(<ForecastAlertsCard />, '/');
    expect(container).toBeEmptyDOMElement();
    expect(get).not.toHaveBeenCalled();
  });

  it('muestra productos críticos y el cobro esperado de la semana con enlace a la página', async () => {
    auth.permissions = ['dashboard:read', 'inventory:read', 'reports:read'];
    renderAt(<ForecastAlertsCard />, '/');
    expect(await screen.findByText('Producto C-1')).toBeInTheDocument();
    expect(screen.getByText('Producto C-0')).toBeInTheDocument();
    expect(screen.queryByText('Producto W-1')).not.toBeInTheDocument();
    expect(await screen.findByText(/900/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver predicciones' })).toHaveAttribute('href', '/reportes/predicciones?tab=stock');
  });
});
