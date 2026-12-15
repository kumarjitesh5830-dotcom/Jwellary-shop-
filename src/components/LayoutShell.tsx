import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  Coins,
  FileText,
  Gem,
  Hammer,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Palette,
  Receipt,
  RefreshCw,
  Scale,
  Search,
  Settings,
  Sparkles,
  Sun,
  Truck,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatCurrency, generateSafeId } from '../lib/math';
import { useApp } from '../context/AppContext';
import type { ModuleKey } from '../types/erp';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

interface LayoutShellProps {
  activeModule: ModuleKey;
  onNavigate: (mod: ModuleKey) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  key: ModuleKey;
  icon: React.ComponentType<{ className?: string }>;
  requires?: 'profit' | 'branding' | 'expenses';
}> = [
  { key: 'dashboard', icon: LayoutDashboard },
  { key: 'billing', icon: Receipt },
  { key: 'inventory', icon: Package },
  { key: 'rates', icon: Coins },
  { key: 'old_gold', icon: Scale },
  { key: 'customers', icon: Users },
  { key: 'custom_orders', icon: Sparkles },
  { key: 'repairs', icon: Wrench },
  { key: 'karigars', icon: Hammer },
  { key: 'suppliers', icon: Truck },
  { key: 'expenses', icon: Wallet, requires: 'expenses' },
  { key: 'analytics', icon: BarChart3, requires: 'profit' },
  { key: 'branding', icon: Palette, requires: 'branding' },
  { key: 'settings', icon: Settings },
];

export const LayoutShell: React.FC<LayoutShellProps> = ({
  activeModule,
  onNavigate,
  children,
}) => {
  const {
    shop,
    user,
    userProfile,
    role,
    permissions,
    language,
    theme,
    setLanguage,
    setTheme,
    t,
    logout,
    products,
    customers,
    invoices,
    repairs,
    karigarJobs,
    customOrders,
    notifications,
    offlineQueue,
    syncOfflineQueue,
    isOnline,
    toasts,
    dismissToast,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);

  const visibleNav = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (item.requires === 'profit' && !permissions.canViewProfit) return false;
      if (item.requires === 'expenses' && !permissions.canManageExpenses && !permissions.canViewProfit)
        return false;
      if (item.requires === 'branding' && !permissions.canManageBranding) return false;
      return true;
    });
  }, [permissions]);

  // Compute real-time actionable alerts alongside stored dismissible notifications
  const smartAlerts = useMemo(() => {
    const dismissedIds = new Set(
      notifications.filter((n) => n.isDismissed).map((n) => n.id)
    );
    const list: Array<{
      id: string;
      title: string;
      message: string;
      severity: 'info' | 'warning' | 'critical';
      targetModule: ModuleKey;
    }> = [];

    if (shop?.notificationsConfig?.lowStockAlerts !== false) {
      const lowStock = products.filter(
        (p) =>
          p.status !== 'archived' &&
          p.quantity <= (p.minStockAlert ?? 1)
      );
      if (lowStock.length > 0) {
        const id = `sys_low_stock_${lowStock.length}`;
        if (!dismissedIds.has(id)) {
          list.push({
            id,
            title: `${lowStock.length} Low-Stock Item${lowStock.length > 1 ? 's' : ''}`,
            message: `${lowStock[0].name} (${lowStock[0].sku}) needs replenishment.`,
            severity: 'warning',
            targetModule: 'inventory',
          });
        }
      }
    }

    if (shop?.notificationsConfig?.paymentReminders !== false) {
      const unpaid = invoices.filter(
        (i) => i.docType === 'invoice' && i.status !== 'cancelled' && i.balanceDue > 0
      );
      if (unpaid.length > 0) {
        const totalDue = unpaid.reduce((s, i) => s + i.balanceDue, 0);
        const id = `sys_due_${unpaid.length}`;
        if (!dismissedIds.has(id)) {
          list.push({
            id,
            title: `${unpaid.length} Pending Customer Payment${unpaid.length > 1 ? 's' : ''}`,
            message: `Total receivable: ${formatCurrency(totalDue, shop?.currency)}`,
            severity: 'info',
            targetModule: 'customers',
          });
        }
      }
    }

    if (shop?.notificationsConfig?.repairDueAlerts !== false) {
      const pendingRepairs = repairs.filter(
        (r) => r.status !== 'delivered' && r.status !== 'ready'
      );
      if (pendingRepairs.length > 0) {
        const id = `sys_repairs_${pendingRepairs.length}`;
        if (!dismissedIds.has(id)) {
          list.push({
            id,
            title: `${pendingRepairs.length} Active Repair Job${pendingRepairs.length > 1 ? 's' : ''}`,
            message: `${pendingRepairs[0].jobId} · ${pendingRepairs[0].customerName}`,
            severity: 'info',
            targetModule: 'repairs',
          });
        }
      }
    }

    const discrepancies = karigarJobs.filter(
      (j) => j.status === 'discrepancy_review'
    );
    if (discrepancies.length > 0) {
      const id = `sys_karigar_disc_${discrepancies.length}`;
      if (!dismissedIds.has(id)) {
        list.push({
          id,
          title: `${discrepancies.length} Karigar Weight Discrepancy`,
          message: `Review required for ${discrepancies[0].karigarName} (${discrepancies[0].jobRef}).`,
          severity: 'critical',
          targetModule: 'karigars',
        });
      }
    }

    if (shop?.activeRates) {
      const hoursSince =
        (Date.now() - new Date(shop.activeRates.updatedAtIso || 0).getTime()) /
        3600000;
      const limitH = shop.notificationsConfig?.rateUpdateReminderHours ?? 24;
      if (!shop.activeRates.gold24kShop || hoursSince > limitH) {
        const id = 'sys_rate_stale';
        if (!dismissedIds.has(id)) {
          list.push({
            id,
            title:
              shop.activeRates.gold24kShop === 0
                ? 'Set Initial Metal Rates'
                : 'Metal Rates Need Review',
            message:
              shop.activeRates.gold24kShop === 0
                ? 'Enter today’s 24K/22K gold & silver rates before billing.'
                : `Last updated ${Math.round(hoursSince)}h ago.`,
            severity: 'warning',
            targetModule: 'rates',
          });
        }
      }
    }

    return list;
  }, [notifications, products, invoices, repairs, karigarJobs, shop]);

  const dismissAlert = async (alert: {
    id: string;
    title: string;
    message: string;
    severity: 'info' | 'warning' | 'critical';
    targetModule: ModuleKey;
  }) => {
    if (!shop?.id) return;
    const existing = notifications.find((n) => n.id === alert.id);
    if (existing) {
      await updateDoc(doc(db, 'shops', shop.id, 'notifications', alert.id), {
        isDismissed: true,
      });
    } else {
      const safeId = alert.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      await setDoc(doc(db, 'shops', shop.id, 'notifications', safeId), {
        id: safeId,
        shopId: shop.id,
        type: 'system_alert',
        title: alert.title,
        message: alert.message,
        severity: alert.severity,
        isDismissed: true,
        targetModule: alert.targetModule,
        createdAt: serverTimestamp(),
      });
    }
  };

  const searchResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{
      id: string;
      label: string;
      sub: string;
      module: ModuleKey;
    }> = [];

    products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          (p.huid || '').toLowerCase().includes(q)
      )
      .slice(0, 5)
      .forEach((p) =>
        results.push({
          id: p.id,
          label: p.name,
          sub: `Product · ${p.sku} · ${p.purity} · ${p.netWeight.toFixed(3)}g`,
          module: 'inventory',
        })
      );

    customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
      )
      .slice(0, 5)
      .forEach((c) =>
        results.push({
          id: c.id,
          label: c.name,
          sub: `Customer · ${c.phone} · Due ${formatCurrency(c.outstandingAmount, shop?.currency)}`,
          module: 'customers',
        })
      );

    invoices
      .filter(
        (i) =>
          i.invoiceNumber.toLowerCase().includes(q) ||
          i.customerName.toLowerCase().includes(q)
      )
      .slice(0, 5)
      .forEach((i) =>
        results.push({
          id: i.id,
          label: i.invoiceNumber,
          sub: `Invoice · ${i.customerName} · ${formatCurrency(i.grandTotal, shop?.currency)}`,
          module: 'billing',
        })
      );

    customOrders
      .filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .forEach((o) =>
        results.push({
          id: o.id,
          label: o.orderNumber,
          sub: `Custom Order · ${o.customerName}`,
          module: 'custom_orders',
        })
      );

    return results;
  }, [searchTerm, products, customers, invoices, customOrders, shop?.currency]);

  const brandName = shop?.appName || shop?.name || t.appNameDefault;

  return (
    <div className="min-h-screen flex bg-[#FAF8F4] dark:bg-[#0E0E0D] text-[#141311] dark:text-[#F5F1E8]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#141311] shrink-0 no-print">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[#E7E1D6] dark:border-[#2A2722]">
          {shop?.logoDataUrl ? (
            <img
              src={shop.logoDataUrl}
              alt={brandName}
              className="w-8 h-8 rounded object-contain shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-[#CFA75E] dark:text-[#141311] flex items-center justify-center shrink-0">
              <Gem className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold leading-tight truncate">
              {brandName}
            </p>
            <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92] truncate">
              {role.replace('_', ' ')}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-0.5">
          {visibleNav.map(({ key, icon: Icon }) => {
            const active = activeModule === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311] font-medium'
                    : 'text-[#57524A] dark:text-[#B4ADA2] hover:bg-[#FAF8F4] dark:hover:bg-[#1E1C19] hover:text-[#141311] dark:hover:text-[#F5F1E8]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.nav[key]}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E7E1D6] dark:border-[#2A2722] space-y-3">
          <div className="text-xs text-[#6F6A62] dark:text-[#A49D92] flex items-center justify-between">
            <span>{isOnline ? t.common.online : t.common.offline}</span>
            {offlineQueue.length > 0 && isOnline && (
              <button
                type="button"
                onClick={() => void syncOfflineQueue()}
                className="inline-flex items-center gap-1 text-[#9E7430] dark:text-[#CFA75E] hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Sync ({offlineQueue.length})
              </button>
            )}
          </div>
          <p className="text-[11px] text-[#8A8378] dark:text-[#787166]">
            {t.common.craftedBy}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#141311] h-full flex flex-col border-r border-[#E7E1D6] dark:border-[#2A2722]">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[#E7E1D6] dark:border-[#2A2722]">
              <span className="font-display text-lg font-semibold truncate">
                {brandName}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleNav.map(({ key, icon: Icon }) => {
                const active = activeModule === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      onNavigate(key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm cursor-pointer ${
                      active
                        ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311] font-medium'
                        : 'text-[#57524A] dark:text-[#B4ADA2]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{t.nav[key]}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#E7E1D6] dark:border-[#2A2722] text-[11px] text-[#8A8378]">
              {t.common.craftedBy}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="h-16 px-4 sm:px-6 border-b border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#141311] flex items-center justify-between gap-4 shrink-0 no-print">
          {/* Zone 1: Menu + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] truncate">
                {shop?.name} · {t.nav[activeModule]}
              </p>
            </div>
          </div>

          {/* Zone 2: Global Search Trigger */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden sm:flex items-center gap-2.5 px-3.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-[#FAF8F4] dark:bg-[#1B1917] text-xs text-[#6F6A62] dark:text-[#A49D92] hover:border-[#9E7430] transition w-64 md:w-80 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.common.searchPlaceholder}</span>
          </button>

          {/* Zone 3: Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search"
              className="sm:hidden p-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => void setLanguage(language === 'en' ? 'hi' : 'en')}
              title="Switch English / Hindi"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] text-xs font-medium hover:border-[#9E7430] transition cursor-pointer whitespace-nowrap"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{language === 'en' ? 'EN' : 'हिं'}</span>
            </button>

            <button
              type="button"
              onClick={() => void setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] hover:border-[#9E7430] transition cursor-pointer"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4 text-[#CFA75E]" />
              )}
            </button>

            {/* Notifications Drawer Toggle */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative p-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] hover:border-[#9E7430] transition cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {smartAlerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#9E7430] text-white text-[10px] font-mono flex items-center justify-center">
                    {smartAlerts.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E7E1D6] dark:border-[#2A2722] flex items-center justify-between">
                    <span className="text-xs font-semibold">Business Alerts</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-[#6F6A62] hover:text-[#141311] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                    {smartAlerts.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#6F6A62] dark:text-[#A49D92]">
                        All operations are running smoothly.
                      </div>
                    ) : (
                      smartAlerts.map((al) => (
                        <div key={al.id} className="p-3.5 flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate(al.targetModule);
                              setNotifOpen(false);
                            }}
                            className="text-left flex-1 cursor-pointer"
                          >
                            <p className="text-xs font-semibold text-[#141311] dark:text-[#F5F1E8]">
                              {al.title}
                            </p>
                            <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-0.5">
                              {al.message}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => void dismissAlert(al)}
                            aria-label="Dismiss alert"
                            className="p-1 text-[#8A8378] hover:text-[#141311] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              title={`${userProfile?.displayName || user?.email} · ${t.common.signOut}`}
              className="p-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] hover:border-red-500/50 text-[#57524A] dark:text-[#B4ADA2] hover:text-red-700 dark:hover:text-red-400 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        <footer className="px-6 py-4 border-t border-[#E7E1D6] dark:border-[#2A2722] text-xs text-[#8A8378] dark:text-[#787166] flex flex-wrap items-center justify-between gap-2 no-print">
          <span>
            {shop?.name} · {shop?.financialYear || 'Active Ledger'}
          </span>
          <span>{t.common.craftedBy}</span>
        </footer>
      </div>

      {/* Global Search Palette Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-20 p-4 no-print">
          <div className="w-full max-w-xl rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] shadow-2xl overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[#E7E1D6] dark:border-[#2A2722]">
              <Search className="w-4 h-4 text-[#8A8378]" />
              <input
                autoFocus
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t.common.searchPlaceholder}
                className="flex-1 bg-transparent text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchTerm('');
                }}
                className="p-1 text-[#8A8378] hover:text-[#141311] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
              {!searchTerm.trim() ? (
                <div className="p-6 text-center text-xs text-[#6F6A62] dark:text-[#A49D92]">
                  Type a product name, SKU, barcode, HUID, customer phone, or invoice number.
                </div>
              ) : searchResults.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#6F6A62] dark:text-[#A49D92]">
                  No matching records found.
                </div>
              ) : (
                searchResults.map((r) => (
                  <button
                    key={`${r.module}_${r.id}`}
                    type="button"
                    onClick={() => {
                      onNavigate(r.module);
                      setSearchOpen(false);
                      setSearchTerm('');
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-[#FAF8F4] dark:hover:bg-[#1E1C19] flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-medium">{r.label}</p>
                      <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{r.sub}</p>
                    </div>
                    <FileText className="w-4 h-4 text-[#9E7430] shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none no-print">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto rounded-xl bg-white dark:bg-[#1E1C19] border border-[#E7E1D6] dark:border-[#342F28] shadow-lg p-3.5 flex items-start justify-between gap-3"
          >
            <div>
              <p
                className={`text-xs font-semibold ${
                  toast.type === 'error'
                    ? 'text-red-700 dark:text-red-400'
                    : toast.type === 'success'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-[#9E7430] dark:text-[#CFA75E]'
                }`}
              >
                {toast.title}
              </p>
              {toast.description && (
                <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-0.5">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="p-0.5 text-[#8A8378] hover:text-[#141311] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      <OfflineIndicator pendingCount={offlineQueue.length} />
    </div>
  );
};
