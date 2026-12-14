import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import type { Permission } from '@cuadra/shared';
import { RequireAuth, RequirePermission } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { DashboardPage } from './pages/DashboardPage';
import { ThirdPartiesPage } from './pages/ThirdPartiesPage';
import { ProductsPage } from './pages/ProductsPage';
import { KardexPage, MovementPage, StockPage, ValuationPage } from './pages/InventoryPages';
import { EditOrderPage, InvoiceDetailPage, InvoicesPage, NewOrderPage, OrderDetailPage, OrdersPage } from './pages/SalesPages';
import { AccountsPage, JournalEntryPage, JournalPage, NewJournalEntryPage, PeriodsPage } from './pages/AccountingPages';
import { AgingPage, BalanceSheetPage, IncomeStatementPage, SalesSummaryPage, TrialBalancePage } from './pages/ReportsPages';
import { ForecastPage } from './pages/ForecastPage';
import { FORECAST_PERMISSIONS } from './lib/menu';
import { ApiKeysPage, AuditPage, ComingSoonPage, NotFoundPage } from './pages/AdminPages';

const guard = (permission: Permission | readonly Permission[], el: ReactNode) => <RequirePermission permission={permission}>{el}</RequirePermission>;

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route element={<RequireAuth />}>
        <Route index element={guard('dashboard:read', <DashboardPage />)} />
        <Route path="terceros" element={guard('third_parties:read', <ThirdPartiesPage />)} />
        <Route path="productos" element={guard('products:read', <ProductsPage />)} />

        <Route path="inventario" element={guard('inventory:read', <StockPage />)} />
        <Route path="inventario/kardex" element={guard('inventory:read', <KardexPage />)} />
        <Route path="inventario/movimiento" element={guard('inventory:write', <MovementPage />)} />
        <Route path="inventario/valorizacion" element={guard('inventory:read', <ValuationPage />)} />

        <Route path="ventas/pedidos" element={guard('sales:order:read', <OrdersPage />)} />
        <Route path="ventas/pedidos/nuevo" element={guard('sales:order:write', <NewOrderPage />)} />
        <Route path="ventas/pedidos/:id" element={guard('sales:order:read', <OrderDetailPage />)} />
        <Route path="ventas/pedidos/:id/editar" element={guard('sales:order:write', <EditOrderPage />)} />
        <Route path="ventas/facturas" element={guard('sales:invoice:read', <InvoicesPage />)} />
        <Route path="ventas/facturas/:id" element={guard('sales:invoice:read', <InvoiceDetailPage />)} />

        <Route path="contabilidad/cuentas" element={guard('accounting:read', <AccountsPage />)} />
        <Route path="contabilidad/diario" element={guard('accounting:read', <JournalPage />)} />
        <Route path="contabilidad/diario/:id" element={guard('accounting:read', <JournalEntryPage />)} />
        <Route path="contabilidad/asientos/nuevo" element={guard('accounting:journal:write', <NewJournalEntryPage />)} />
        <Route path="contabilidad/periodos" element={guard('accounting:read', <PeriodsPage />)} />

        <Route path="reportes/balance-prueba" element={guard('reports:read', <TrialBalancePage />)} />
        <Route path="reportes/estado-resultados" element={guard('reports:read', <IncomeStatementPage />)} />
        <Route path="reportes/estado-situacion" element={guard('reports:read', <BalanceSheetPage />)} />
        <Route path="reportes/cartera" element={guard('reports:read', <AgingPage />)} />
        <Route path="reportes/ventas" element={guard('reports:sales', <SalesSummaryPage />)} />
        <Route path="reportes/predicciones" element={guard(FORECAST_PERMISSIONS, <ForecastPage />)} />

        <Route path="admin/api-keys" element={guard('admin:api_keys', <ApiKeysPage />)} />
        <Route path="admin/auditoria" element={guard('audit:read', <AuditPage />)} />
        <Route path="modulos/:module" element={<ComingSoonPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
