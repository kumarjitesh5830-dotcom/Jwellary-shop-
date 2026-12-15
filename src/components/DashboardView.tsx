import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Coins,
  Download,
  Plus,
  Receipt,
  Scale,
  Wrench,
} from 'lucide-react';
import { formatCurrency, formatWeight, roundMoney, roundWeight } from '../lib/math';
import { generateBusinessReportPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { ModuleKey } from '../types/erp';

type DateRangePreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'this_month'
  | 'prev_month'
  | 'financial_year'
  | 'custom';

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function getRangeBounds(
  preset: DateRangePreset,
  customStart: string,
  customEnd: string
): { start: string; end: string } {
  const now = new Date();
  const today = toIsoDate(now);

  if (preset === 'today') return { start: today, end: today };
  if (preset === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const yd = toIsoDate(y);
    return { start: yd, end: yd };
  }
  if (preset === 'last7') {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    return { start: toIsoDate(s), end: today };
  }
  if (preset === 'this_month') {
    const s = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: toIsoDate(s), end: today };
  }
  if (preset === 'prev_month') {
    const s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const e = new Date(now.getFullYear(), now.getMonth(), 0);
    return { start: toIsoDate(s), end: toIsoDate(e) };
  }
  if (preset === 'financial_year') {
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return { start: `${fyStartYear}-04-01`, end: today };
  }
  return {
    start: customStart || today,
    end: customEnd || today,
  };
}

const CHART_COLORS = ['#9E7430', '#1C1917', '#6B7280', '#B45309', '#15803D', '#7C2D12'];

export const DashboardView: React.FC<{ onNavigate: (m: ModuleKey) => void }> = ({
  onNavigate,
}) => {
  const {
    shop,
    userProfile,
    permissions,
    t,
    products,
    invoices,
    customers,
    purchases,
    expenses,
    repairs,
    karigarJobs,
  } = useApp();

  const [preset, setPreset] = useState<DateRangePreset>('this_month');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toIsoDate(d);
  });
  const [customEnd, setCustomEnd] = useState(() => toIsoDate(new Date()));

  const bounds = useMemo(
    () => getRangeBounds(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const todayIso = toIsoDate(new Date());
  const currentMonthPrefix = todayIso.slice(0, 7);

  const validInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) => inv.docType === 'invoice' && inv.status !== 'cancelled'
      ),
    [invoices]
  );

  const rangeInvoices = useMemo(
    () =>
      validInvoices.filter(
        (inv) => inv.invoiceDate >= bounds.start && inv.invoiceDate <= bounds.end
      ),
    [validInvoices, bounds]
  );

  const rangePurchases = useMemo(
    () =>
      purchases.filter(
        (p) =>
          p.entryType === 'purchase' &&
          p.purchaseDate >= bounds.start &&
          p.purchaseDate <= bounds.end
      ),
    [purchases, bounds]
  );

  const rangeExpenses = useMemo(
    () =>
      expenses.filter(
        (e) => e.expenseDate >= bounds.start && e.expenseDate <= bounds.end
      ),
    [expenses, bounds]
  );

  // 8 Real KPI Calculations
  const kpis = useMemo(() => {
    const todaySalesList = validInvoices.filter((i) => i.invoiceDate === todayIso);
    const todaySales = roundMoney(
      todaySalesList.reduce((sum, i) => sum + i.grandTotal, 0)
    );
    const todayRevenue = roundMoney(
      todaySalesList.reduce((sum, i) => sum + i.amountPaid, 0)
    );

    const activeProducts = products.filter((p) => p.status !== 'archived');
    const totalGoldStock = roundWeight(
      activeProducts
        .filter((p) => p.metalType === 'gold')
        .reduce((sum, p) => sum + p.netWeight * p.quantity, 0)
    );
    const totalSilverStock = roundWeight(
      activeProducts
        .filter((p) => p.metalType === 'silver')
        .reduce((sum, p) => sum + p.netWeight * p.quantity, 0)
    );

    const totalOutstanding = roundMoney(
      customers.reduce((sum, c) => sum + Math.max(0, c.outstandingAmount), 0)
    );
    const totalAdvances = roundMoney(
      customers.reduce((sum, c) => sum + Math.max(0, c.advanceBalance), 0)
    );

    // Estimated Gross Profit = Range Sales (ex-GST) minus Purchase Cost Estimate of sold items
    const rangeSalesExTax = rangeInvoices.reduce(
      (sum, i) => sum + (i.taxableValue || i.grandTotal - i.totalTax),
      0
    );
    const rangeCogs = rangeInvoices.reduce(
      (sum, i) =>
        sum +
        i.items.reduce((itemSum, it) => itemSum + (it.purchaseCostEstimate || 0), 0),
      0
    );
    const estimatedGrossProfit = roundMoney(rangeSalesExTax - rangeCogs);

    const monthlySales = roundMoney(
      validInvoices
        .filter((i) => i.invoiceDate.startsWith(currentMonthPrefix))
        .reduce((sum, i) => sum + i.grandTotal, 0)
    );

    return {
      todaySales,
      todaySalesCount: todaySalesList.length,
      todayRevenue,
      totalGoldStock,
      totalSilverStock,
      totalOutstanding,
      totalAdvances,
      estimatedGrossProfit,
      monthlySales,
    };
  }, [
    validInvoices,
    todayIso,
    products,
    customers,
    rangeInvoices,
    currentMonthPrefix,
  ]);

  // Charts derived strictly from filtered range records
  const dailyTrendData = useMemo(() => {
    const byDate = new Map<string, { date: string; sales: number; collected: number }>();
    rangeInvoices.forEach((inv) => {
      const existing = byDate.get(inv.invoiceDate) || {
        date: inv.invoiceDate,
        sales: 0,
        collected: 0,
      };
      existing.sales = roundMoney(existing.sales + inv.grandTotal);
      existing.collected = roundMoney(existing.collected + inv.amountPaid);
      byDate.set(inv.invoiceDate, existing);
    });
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [rangeInvoices]);

  const metalSplitData = useMemo(() => {
    let gold = 0;
    let silver = 0;
    let other = 0;
    rangeInvoices.forEach((inv) => {
      inv.items.forEach((it) => {
        if (it.metalType === 'gold') gold += it.lineTotal;
        else if (it.metalType === 'silver') silver += it.lineTotal;
        else other += it.lineTotal;
      });
    });
    return [
      { name: 'Gold', value: roundMoney(gold) },
      { name: 'Silver', value: roundMoney(silver) },
      { name: 'Diamond / Other', value: roundMoney(other) },
    ].filter((d) => d.value > 0);
  }, [rangeInvoices]);

  const categorySalesData = useMemo(() => {
    const map = new Map<string, number>();
    rangeInvoices.forEach((inv) => {
      inv.items.forEach((it) => {
        const key = it.category.replace('_', ' ').toUpperCase();
        map.set(key, roundMoney((map.get(key) || 0) + it.lineTotal));
      });
    });
    return Array.from(map.entries()).map(([category, amount]) => ({
      category,
      amount,
    }));
  }, [rangeInvoices]);

  const paymentMethodData = useMemo(() => {
    const map = new Map<string, number>();
    rangeInvoices.forEach((inv) => {
      const mode = inv.paymentMode || 'Cash';
      map.set(mode, roundMoney((map.get(mode) || 0) + inv.amountPaid));
    });
    return Array.from(map.entries()).map(([method, amount]) => ({
      method,
      amount,
    }));
  }, [rangeInvoices]);

  const purchaseVsSalesData = useMemo(() => {
    const salesTotal = roundMoney(
      rangeInvoices.reduce((s, i) => s + i.grandTotal, 0)
    );
    const purchaseTotal = roundMoney(
      rangePurchases.reduce((s, p) => s + p.totalCost, 0)
    );
    const expenseTotal = roundMoney(
      rangeExpenses.reduce((s, e) => s + e.amount, 0)
    );
    return [
      { label: 'Sales', value: salesTotal },
      { label: 'Purchases', value: purchaseTotal },
      { label: 'Expenses', value: expenseTotal },
    ];
  }, [rangeInvoices, rangePurchases, rangeExpenses]);

  const lowStockProducts = useMemo(
    () =>
      products.filter(
        (p) => p.status !== 'archived' && p.quantity <= (p.minStockAlert ?? 1)
      ),
    [products]
  );

  const pendingRepairs = useMemo(
    () => repairs.filter((r) => r.status !== 'delivered'),
    [repairs]
  );

  const pendingKarigarJobs = useMemo(
    () =>
      karigarJobs.filter(
        (j) => j.status !== 'reconciled'
      ),
    [karigarJobs]
  );

  const unpaidInvoices = useMemo(
    () =>
      validInvoices
        .filter((i) => i.balanceDue > 0)
        .slice(0, 5),
    [validInvoices]
  );

  const inventoryValuation = useMemo(() => {
    const active = products.filter((p) => p.status !== 'archived');
    return roundMoney(
      active.reduce(
        (s, p) => s + (p.sellingPrice || p.purchaseCost || 0) * p.quantity,
        0
      )
    );
  }, [products]);

  const isBrandNewShop =
    products.length === 0 && invoices.length === 0 && customers.length === 0;

  const handleDownloadSummaryPdf = () => {
    if (!shop) return;
    const rows: string[][] = [
      ['KPI', "Today's Sales", `${formatCurrency(kpis.todaySales, shop.currency)} (${kpis.todaySalesCount} invoices)`],
      ['KPI', "Today's Cash Collected", formatCurrency(kpis.todayRevenue, shop.currency)],
      ['KPI', 'Monthly Sales (Current Month)', formatCurrency(kpis.monthlySales, shop.currency)],
      ['KPI', 'Total Gold Stock (Net Wt)', formatWeight(kpis.totalGoldStock)],
      ['KPI', 'Total Silver Stock (Net Wt)', formatWeight(kpis.totalSilverStock)],
      ['KPI', 'Inventory Valuation', formatCurrency(inventoryValuation, shop.currency)],
      ['KPI', 'Customer Receivables Due', formatCurrency(kpis.totalOutstanding, shop.currency)],
      ['KPI', 'Customer Advances Held', formatCurrency(kpis.totalAdvances, shop.currency)],
      [
        'KPI',
        'Estimated Gross Profit (Range)',
        permissions.canViewProfit ? formatCurrency(kpis.estimatedGrossProfit, shop.currency) : 'Restricted',
      ],
      ['Rates', '24K / 22K / 18K Gold (/g)', `${formatCurrency(shop.activeRates?.gold24kShop || 0, shop.currency)} / ${formatCurrency(shop.activeRates?.gold22kShop || 0, shop.currency)} / ${formatCurrency(shop.activeRates?.gold18kShop || 0, shop.currency)}`],
      ['Rates', 'Silver (/g)', formatCurrency(shop.activeRates?.silverShop || 0, shop.currency)],
      ...rangeInvoices.slice(0, 20).map((inv) => [
        `Invoice (${inv.invoiceDate})`,
        `${inv.invoiceNumber} — ${inv.customerName}`,
        `${formatCurrency(inv.grandTotal, shop.currency)} (Paid: ${formatCurrency(inv.amountPaid, shop.currency)}, Status: ${inv.status.toUpperCase()})`,
      ]),
    ];
    generateBusinessReportPdf(
      `Business Dashboard Report ${bounds.start} to ${bounds.end}`,
      ['Section', 'Metric / Record', 'Value / Summary'],
      rows,
      shop
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Greeting & Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
            {new Date().toLocaleDateString('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-0.5">
            Welcome back, {userProfile?.displayName || shop?.ownerName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadSummaryPdf}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] transition cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#9E7430] dark:text-[#CFA75E]" />
            Summary PDF
          </button>
          {permissions.canCreateSale && (
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium hover:opacity-90 transition cursor-pointer whitespace-nowrap"
            >
              <Receipt className="w-3.5 h-3.5" />
              New GST Bill
            </button>
          )}
          {permissions.canManageInventory && (
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Jewellery
            </button>
          )}
          {permissions.canEditRates && (
            <button
              type="button"
              onClick={() => onNavigate('rates')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] transition cursor-pointer whitespace-nowrap"
            >
              <Coins className="w-3.5 h-3.5 text-[#9E7430] dark:text-[#CFA75E]" />
              Update Rates
            </button>
          )}
        </div>
      </div>

      {/* Date Range Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['today', 'Today'],
              ['yesterday', 'Yesterday'],
              ['last7', 'Last 7 Days'],
              ['this_month', 'This Month'],
              ['prev_month', 'Previous Month'],
              ['financial_year', 'Financial Year'],
              ['custom', 'Custom'],
            ] as Array<[DateRangePreset, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                preset === key
                  ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311]'
                  : 'text-[#57524A] dark:text-[#B4ADA2] hover:bg-[#FAF8F4] dark:hover:bg-[#1E1C19]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-[#6F6A62] dark:text-[#A49D92]">
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          {preset === 'custom' ? (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono text-xs"
              />
              <span>to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono text-xs"
              />
            </div>
          ) : (
            <span className="font-mono">
              {bounds.start} → {bounds.end}
            </span>
          )}
        </div>
      </div>

      {/* Onboarding Empty State for New Shop */}
      {isBrandNewShop && (
        <div className="bg-white dark:bg-[#171614] border border-[#9E7430]/40 rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-semibold mb-1">
              Your atelier ledger is clean and ready
            </h2>
            <p className="text-sm text-[#57524A] dark:text-[#B4ADA2] leading-relaxed">
              Every metric on this dashboard reflects real Firestore transactions—nothing is simulated. Start by setting today&apos;s gold &amp; silver rates, adding your first jewellery piece, or generating a live bill.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('rates')}
              className="px-4 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
            >
              1. Set Metal Rates
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
            >
              2. Add First Item
            </button>
          </div>
        </div>
      )}

      {/* 8 Real KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.todaySales}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums">
            {formatCurrency(kpis.todaySales, shop?.currency)}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">
            {kpis.todaySalesCount} invoice{kpis.todaySalesCount === 1 ? '' : 's'} today
          </p>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.todayRevenue}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(kpis.todayRevenue, shop?.currency)}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">Actual cash/UPI/card received</p>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.goldStock}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums">
            {formatWeight(kpis.totalGoldStock)}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">Net gold weight in vault</p>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.silverStock}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums">
            {formatWeight(kpis.totalSilverStock)}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">Net silver weight in vault</p>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.outstandingPayments}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums text-amber-700 dark:text-amber-400">
            {formatCurrency(kpis.totalOutstanding, shop?.currency)}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">Total receivable across customers</p>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.customerAdvances}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums">
            {formatCurrency(kpis.totalAdvances, shop?.currency)}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">Held for bookings &amp; orders</p>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.grossProfit}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums">
            {permissions.canViewProfit
              ? formatCurrency(kpis.estimatedGrossProfit, shop?.currency)
              : 'Restricted'}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">Selected range (ex-GST minus cost)</p>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{t.dashboard.monthlySales}</p>
          <p className="font-mono text-2xl font-semibold mt-1.5 tabular-nums">
            {formatCurrency(kpis.monthlySales, shop?.currency)}
          </p>
          <p className="text-xs text-[#8A8378] mt-1">
            Stock value: {formatCurrency(inventoryValuation, shop?.currency)}
          </p>
        </div>
      </div>

      {/* Live Rate Snapshot Strip */}
      <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#9E7430] dark:text-[#CFA75E]">
            Live Shop Rate Snapshot · {shop?.activeRates?.source === 'api' ? 'API Synced' : 'Manual Entry'}
          </p>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-0.5">
            Updated by {shop?.activeRates?.updatedByName || '—'} ·{' '}
            {shop?.activeRates?.updatedAtIso
              ? new Date(shop.activeRates.updatedAtIso).toLocaleString()
              : 'Not set yet'}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
          <div>
            <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92]">24K Gold / g</p>
            <p className="font-mono text-base font-semibold tabular-nums">
              {formatCurrency(shop?.activeRates?.gold24kShop || 0, shop?.currency)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92]">22K Gold / g</p>
            <p className="font-mono text-base font-semibold tabular-nums">
              {formatCurrency(shop?.activeRates?.gold22kShop || 0, shop?.currency)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92]">18K Gold / g</p>
            <p className="font-mono text-base font-semibold tabular-nums">
              {formatCurrency(shop?.activeRates?.gold18kShop || 0, shop?.currency)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92]">Silver / g</p>
            <p className="font-mono text-base font-semibold tabular-nums">
              {formatCurrency(shop?.activeRates?.silverShop || 0, shop?.currency)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('rates')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9E7430] dark:text-[#CFA75E] hover:underline shrink-0 cursor-pointer"
        >
          Manage Rates <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Primary Charts Row */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold">Sales vs Cash Collected Trend</h3>
              <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                Daily performance for {bounds.start} to {bounds.end}
              </p>
            </div>
          </div>
          <div className="h-64">
            {dailyTrendData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#8A8378]">
                No invoices recorded in the selected date range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7E1D6" opacity={0.4} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    name="Invoiced Sales"
                    stroke="#9E7430"
                    fill="#9E7430"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="collected"
                    name="Cash Collected"
                    stroke="#15803D"
                    fill="#15803D"
                    fillOpacity={0.12}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-1">Gold vs Silver vs Diamond Sales</h3>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mb-4">
            Revenue split by metal type
          </p>
          <div className="h-64">
            {metalSplitData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#8A8378]">
                No metal sales recorded in this range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={metalSplitData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {metalSplitData.map((_, idx) => (
                      <Cell
                        key={idx}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Secondary Charts Row */}
      <div className="grid md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">Sales by Category</h3>
          <div className="h-52">
            {categorySalesData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#8A8378]">
                No category data in range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categorySalesData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                  <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="amount" fill="#9E7430" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">Payment Method Breakdown</h3>
          <div className="h-52">
            {paymentMethodData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#8A8378]">
                No payments in range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={paymentMethodData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                  <XAxis dataKey="method" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="amount" fill="#1C1917" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">Sales vs Purchases &amp; Expenses</h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={purchaseVsSalesData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#B45309" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Operational Widgets Grid */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Recent Invoices */}
        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold">Recent Invoices</h3>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="text-xs text-[#9E7430] dark:text-[#CFA75E] hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>
          {validInvoices.length === 0 ? (
            <p className="text-xs text-[#8A8378] py-6 text-center">
              No invoices created yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62] dark:text-[#A49D92]">
                    <th className="text-left py-2 font-medium">Invoice</th>
                    <th className="text-left py-2 font-medium">Customer</th>
                    <th className="text-left py-2 font-medium">Date</th>
                    <th className="text-right py-2 font-medium">Total</th>
                    <th className="text-right py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                  {validInvoices.slice(0, 6).map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2.5 font-mono font-medium">{inv.invoiceNumber}</td>
                      <td className="py-2.5">{inv.customerName}</td>
                      <td className="py-2.5 font-mono text-[#6F6A62]">{inv.invoiceDate}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {formatCurrency(inv.grandTotal, shop?.currency)}
                      </td>
                      <td className="py-2.5 text-right uppercase text-[11px] font-medium">
                        {inv.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Low Stock, Pending Repairs, Pending Karigar & Customer Dues */}
        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Low-Stock Alerts ({lowStockProducts.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs text-[#9E7430] dark:text-[#CFA75E] hover:underline cursor-pointer"
              >
                Inventory
              </button>
            </div>
            {lowStockProducts.length === 0 ? (
              <p className="text-xs text-[#8A8378]">All active items are above alert thresholds.</p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {lowStockProducts.slice(0, 3).map((p) => (
                  <div key={p.id} className="flex justify-between py-1 border-b border-[#E7E1D6]/60 dark:border-[#2A2722]/60">
                    <span>
                      {p.name} <span className="text-[#8A8378] font-mono">· {p.sku}</span>
                    </span>
                    <span className="font-mono text-amber-700 dark:text-amber-400">
                      Qty {p.quantity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-[#E7E1D6] dark:border-[#2A2722]">
            <div>
              <h4 className="text-xs font-semibold flex items-center gap-1.5 mb-2">
                <Wrench className="w-3.5 h-3.5 text-[#9E7430]" />
                Pending Repairs ({pendingRepairs.length})
              </h4>
              {pendingRepairs.length === 0 ? (
                <p className="text-xs text-[#8A8378]">No active repair jobs.</p>
              ) : (
                <ul className="space-y-1 text-xs text-[#57524A] dark:text-[#B4ADA2]">
                  {pendingRepairs.slice(0, 3).map((r) => (
                    <li key={r.id} className="truncate">
                      <span className="font-mono">{r.jobId}</span> · {r.customerName}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold flex items-center gap-1.5 mb-2">
                <Scale className="w-3.5 h-3.5 text-[#9E7430]" />
                Active Karigar Jobs ({pendingKarigarJobs.length})
              </h4>
              {pendingKarigarJobs.length === 0 ? (
                <p className="text-xs text-[#8A8378]">No pending karigar metal reconciliations.</p>
              ) : (
                <ul className="space-y-1 text-xs text-[#57524A] dark:text-[#B4ADA2]">
                  {pendingKarigarJobs.slice(0, 3).map((j) => (
                    <li key={j.id} className="truncate">
                      {j.karigarName} · {j.weightIssued.toFixed(2)}g ({j.status})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-[#E7E1D6] dark:border-[#2A2722]">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-semibold">Upcoming Customer Receivables</h4>
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="text-xs text-[#9E7430] dark:text-[#CFA75E] hover:underline cursor-pointer"
              >
                Ledger
              </button>
            </div>
            {unpaidInvoices.length === 0 ? (
              <p className="text-xs text-[#8A8378]">No overdue invoice balances.</p>
            ) : (
              <div className="space-y-1 text-xs">
                {unpaidInvoices.map((inv) => (
                  <div key={inv.id} className="flex justify-between">
                    <span>
                      {inv.customerName}{' '}
                      <span className="font-mono text-[#8A8378]">· {inv.invoiceNumber}</span>
                    </span>
                    <span className="font-mono text-amber-700 dark:text-amber-400">
                      {formatCurrency(inv.balanceDue, shop?.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
