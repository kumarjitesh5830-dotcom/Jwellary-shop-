/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { ShopSetupWizard } from './components/ShopSetupWizard';
import { LayoutShell } from './components/LayoutShell';
import { DashboardView } from './components/DashboardView';
import { RatesCenterView } from './components/RatesCenterView';
import { InventoryView } from './components/InventoryView';
import { BillingPOSView } from './components/BillingPOSView';
import { OldGoldExchangeView } from './components/OldGoldExchangeView';
import { CustomersCRMView } from './components/CustomersCRMView';
import { CustomOrdersView } from './components/CustomOrdersView';
import { RepairsView } from './components/RepairsView';
import { KarigarView } from './components/KarigarView';
import { SuppliersPurchasesView } from './components/SuppliersPurchasesView';
import { ExpensesView } from './components/ExpensesView';
import { AnalyticsView } from './components/AnalyticsView';
import { BrandingStudioView } from './components/BrandingStudioView';
import { SettingsView } from './components/SettingsView';
import type { ModuleKey } from './types/erp';

const AppRouter: React.FC = () => {
  const { authReady, user, shop, shopLoading, permissions } = useApp();
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');

  if (!authReady || shopLoading) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0E0D] flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="h-8 w-48 rounded-lg bg-[#E7E1D6] dark:bg-[#23201C] animate-pulse mx-auto" />
          <div className="h-40 rounded-2xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] animate-pulse" />
        </div>
      </div>
    );
  }

  if (!user || !user.emailVerified) {
    return <AuthScreen />;
  }

  if (!shop) {
    return <ShopSetupWizard />;
  }

  const renderModule = () => {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardView onNavigate={setActiveModule} />;
      case 'rates':
        return <RatesCenterView />;
      case 'inventory':
        return <InventoryView />;
      case 'billing':
        return <BillingPOSView />;
      case 'old_gold':
        return <OldGoldExchangeView />;
      case 'customers':
        return <CustomersCRMView />;
      case 'custom_orders':
        return <CustomOrdersView />;
      case 'repairs':
        return <RepairsView />;
      case 'karigars':
        return <KarigarView />;
      case 'suppliers':
        return <SuppliersPurchasesView />;
      case 'expenses':
        return permissions.canManageExpenses || permissions.canViewProfit ? (
          <ExpensesView />
        ) : (
          <DashboardView onNavigate={setActiveModule} />
        );
      case 'analytics':
        return permissions.canViewProfit ? (
          <AnalyticsView />
        ) : (
          <DashboardView onNavigate={setActiveModule} />
        );
      case 'branding':
        return permissions.canManageBranding ? (
          <BrandingStudioView />
        ) : (
          <DashboardView onNavigate={setActiveModule} />
        );
      case 'settings':
        return <SettingsView />;
      default:
        return <DashboardView onNavigate={setActiveModule} />;
    }
  };

  return (
    <LayoutShell activeModule={activeModule} onNavigate={setActiveModule}>
      {renderModule()}
    </LayoutShell>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
