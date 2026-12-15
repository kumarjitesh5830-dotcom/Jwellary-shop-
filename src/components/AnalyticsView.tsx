import React, { useMemo, useState } from 'react';
import {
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
import { Download, Info, TrendingDown, TrendingUp } from 'lucide-react';
import {
  formatCurrency,
  formatWeight,
  resolveRateForProduct,
  roundMoney,
  roundWeight,
} from '../lib/math';
import { generateBusinessReportPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';

type ReportTab =
  | 'sales'
  | 'metals_purity'
  | 'categories'
  | 'valuation'
  | 'profit_expense'
  | 'outstandings'
  | 'operations';

const CHART_PALETTE = ['#9E7430', '#1C1917', '#6B7280', '#B45309', '#15803D', '#7C2D12'];

function shiftDate(iso: string, days: number): string {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const AnalyticsView: React.FC = () => {
  const {
    shop,
    invoices,
    products,
    customers,
    suppliers,
    purchases,
    expenses,
    oldGoldExchanges,
    repairs,
    karigars,
  } = useApp();

  const [tab, setTab] = useState<ReportTab>('sales');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const periodDays = useMemo(() => {
    const ms = new Date(endDate).getTime() - new Date(startDate).getTime();
    return Math.max(1, Math.round(ms / 86400000) + 1);
  }, [startDate, endDate]);

  const prevStart = useMemo(() => shiftDate(startDate, -periodDays), [startDate, periodDays]);
  const prevEnd = useMemo(() => shiftDate(startDate, -1), [startDate]);

  const validInvoices = useMemo(
    () => invoices.filter((i) => i.docType === 'invoice' && i.status !== 'cancelled'),
    [invoices]
  );

  const periodInvoices = useMemo(
    () =>
      validInvoices.filter(
        (i) => i.invoiceDate >= startDate && i.invoiceDate <= endDate
      ),
    [validInvoices, startDate, endDate]
  );

  const prevInvoices = useMemo(
    () =>
      validInvoices.filter(
        (i) => i.invoiceDate >= prevStart && i.invoiceDate <= prevEnd
      ),
    [validInvoices, prevStart, prevEnd]
  );

  const periodPurchases = useMemo(
    () =>
      purchases.filter(
        (p) => p.entryType === 'purchase' && p.purchaseDate >= startDate && p.purchaseDate <= endDate
      ),
    [purchases, startDate, endDate]
  );

  const periodExpenses = useMemo(
    () =>
      expenses.filter((e) => e.expenseDate >= startDate && e.expenseDate <= endDate),
    [expenses, startDate, endDate]
  );

  const metrics = useMemo(() => {
    const curSales = roundMoney(periodInvoices.reduce((s, i) => s + i.grandTotal, 0));
    const prevSales = roundMoney(prevInvoices.reduce((s, i) => s + i.grandTotal, 0));
    const salesDeltaPct =
      prevSales > 0 ? ((curSales - prevSales) / prevSales) * 100 : curSales > 0 ? 100 : 0;

    const cashCollected = roundMoney(periodInvoices.reduce((s, i) => s + i.amountPaid, 0));
    const totalPurchasesCost = roundMoney(periodPurchases.reduce((s, p) => s + p.totalCost, 0));
    const totalExpensesCost = roundMoney(periodExpenses.reduce((s, e) => s + e.amount, 0));

    let cogs = 0;
    periodInvoices.forEach((inv) => {
      inv.items.forEach((it) => {
        cogs += it.purchaseCostEstimate || it.metalValue * 0.92;
      });
    });
    const grossProfit = roundMoney(curSales - cogs);
    const netProfit = roundMoney(grossProfit - totalExpensesCost);

    return {
      curSales,
      prevSales,
      salesDeltaPct,
      cashCollected,
      totalPurchasesCost,
      totalExpensesCost,
      grossProfit,
      netProfit,
    };
  }, [periodInvoices, prevInvoices, periodPurchases, periodExpenses]);

  const metalPurityReport = useMemo(() => {
    const map: Record<string, { label: string; weight: number; sales: number; pieces: number }> = {};
    periodInvoices.forEach((inv) => {
      inv.items.forEach((it) => {
        const key = `${it.metalType.toUpperCase()} ${it.purity}`;
        if (!map[key]) map[key] = { label: key, weight: 0, sales: 0, pieces: 0 };
        map[key].weight = roundWeight(map[key].weight + it.netWeight);
        map[key].sales = roundMoney(map[key].sales + it.lineTotal);
        map[key].pieces += it.quantity;
      });
    });
    return Object.values(map).sort((a, b) => b.sales - a.sales);
  }, [periodInvoices]);

  const categoryReport = useMemo(() => {
    const map: Record<string, { category: string; sales: number; netWeight: number; qty: number }> = {};
    periodInvoices.forEach((inv) => {
      inv.items.forEach((it) => {
        const key = it.category;
        if (!map[key]) map[key] = { category: key, sales: 0, netWeight: 0, qty: 0 };
        map[key].sales = roundMoney(map[key].sales + it.lineTotal);
        map[key].netWeight = roundWeight(map[key].netWeight + it.netWeight);
        map[key].qty += it.quantity;
      });
    });
    return Object.values(map).sort((a, b) => b.sales - a.sales);
  }, [periodInvoices]);

  const inventoryValuation = useMemo(() => {
    if (!shop) return { rows: [], totalMarketVal: 0, totalCostVal: 0, totalNetGrams: 0 };
    let totalMarketVal = 0;
    let totalCostVal = 0;
    let totalNetGrams = 0;

    const rows = products
      .filter((p) => p.status !== 'archived' && p.quantity > 0)
      .map((p) => {
        const liveRate = resolveRateForProduct(p, shop.activeRates);
        const estMetal = p.netWeight * liveRate * p.quantity;
        const makingEst =
          p.makingChargeType === 'fixed'
            ? (p.makingCharges || 0) * p.quantity
            : p.makingChargeType === 'per_gram'
              ? p.netWeight * (p.makingCharges || 0) * p.quantity
              : 0;
        const liveValuation = roundMoney(
          (p.unit === 'piece' && p.netWeight === 0 && (p.sellingPrice || 0) > 0
            ? (p.sellingPrice || 0) * p.quantity
            : estMetal + makingEst + (p.stoneCharges || 0) * p.quantity)
        );
        const purchaseValuation = roundMoney((p.purchaseCost || 0) * p.quantity);
        totalMarketVal = roundMoney(totalMarketVal + liveValuation);
        totalCostVal = roundMoney(totalCostVal + purchaseValuation);
        totalNetGrams = roundWeight(totalNetGrams + p.netWeight * p.quantity);

        return {
          id: p.id,
          name: p.name,
          sku: p.sku,
          purity: `${p.metalType.toUpperCase()} ${p.purity}`,
          qty: p.quantity,
          netWeight: roundWeight(p.netWeight * p.quantity),
          purchaseValuation,
          liveValuation,
        };
      });

    return { rows, totalMarketVal, totalCostVal, totalNetGrams };
  }, [products, shop]);

  const paymentBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    periodInvoices.forEach((inv) => {
      if (inv.paymentBreakdown && Object.keys(inv.paymentBreakdown).length > 0) {
        Object.entries(inv.paymentBreakdown).forEach(([mode, amt]) => {
          map[mode] = roundMoney((map[mode] || 0) + (Number(amt) || 0));
        });
      } else {
        const mode = inv.paymentMode || 'Cash';
        map[mode] = roundMoney((map[mode] || 0) + inv.amountPaid);
      }
    });
    return Object.entries(map).map(([mode, amount]) => ({ mode, amount }));
  }, [periodInvoices]);

  const exportCurrentReportPdf = () => {
    if (!shop) return;
    if (tab === 'sales') {
      generateBusinessReportPdf(
        `Sales Report ${startDate} to ${endDate}`,
        ['Invoice #', 'Date', 'Customer', 'Taxable', 'GST', 'Total', 'Paid', 'Due'],
        periodInvoices.map((i) => [
          i.invoiceNumber,
          i.invoiceDate,
          i.customerName,
          formatCurrency(i.taxableValue, shop.currency),
          formatCurrency(i.totalTax, shop.currency),
          formatCurrency(i.grandTotal, shop.currency),
          formatCurrency(i.amountPaid, shop.currency),
          formatCurrency(i.balanceDue, shop.currency),
        ]),
        shop
      );
    } else if (tab === 'metals_purity') {
      generateBusinessReportPdf(
        `Metal & Purity Report ${startDate} to ${endDate}`,
        ['Metal & Purity', 'Pieces Sold', 'Net Weight', 'Total Sales'],
        metalPurityReport.map((r) => [
          r.label,
          String(r.pieces),
          formatWeight(r.weight),
          formatCurrency(r.sales, shop.currency),
        ]),
        shop
      );
    } else if (tab === 'categories') {
      generateBusinessReportPdf(
        `Category Revenue Report ${startDate} to ${endDate}`,
        ['Category', 'Qty Sold', 'Net Weight', 'Total Revenue'],
        categoryReport.map((c) => [
          c.category.replace('_', ' ').toUpperCase(),
          String(c.qty),
          formatWeight(c.netWeight),
          formatCurrency(c.sales, shop.currency),
        ]),
        shop
      );
    } else if (tab === 'valuation') {
      generateBusinessReportPdf(
        'Inventory Valuation Report',
        ['SKU', 'Item', 'Metal/Purity', 'Qty', 'Total Net Wt', 'Purchase Cost', 'Live Valuation'],
        inventoryValuation.rows.map((r) => [
          r.sku,
          r.name,
          r.purity,
          String(r.qty),
          formatWeight(r.netWeight),
          formatCurrency(r.purchaseValuation, shop.currency),
          formatCurrency(r.liveValuation, shop.currency),
        ]),
        shop
      );
    } else if (tab === 'outstandings') {
      const custRows = customers
        .filter((c) => c.outstandingAmount > 0)
        .map((c) => ['Customer Receivable', c.name, c.phone, formatCurrency(c.outstandingAmount, shop.currency)]);
      const supRows = suppliers
        .filter((s) => s.outstandingBalance > 0)
        .map((s) => ['Supplier Payable', s.businessName, s.phone, formatCurrency(s.outstandingBalance, shop.currency)]);
      generateBusinessReportPdf(
        'Outstanding Receivables & Payables',
        ['Type', 'Party', 'Phone', 'Outstanding'],
        [...custRows, ...supRows],
        shop
      );
    } else if (tab === 'operations') {
      const rows: string[][] = [
        [
          'Old Gold Exchanges',
          `${oldGoldExchanges.length} recorded`,
          `${formatWeight(oldGoldExchanges.reduce((s, o) => s + o.finalAcceptedWeight, 0))} accepted`,
          formatCurrency(oldGoldExchanges.reduce((s, o) => s + o.totalValue, 0), shop.currency),
        ],
        [
          'Repair Orders',
          `${repairs.length} total (${repairs.filter((r) => r.status !== 'delivered').length} pending)`,
          `${formatWeight(repairs.reduce((s, r) => s + r.receivedWeight, 0))} received`,
          formatCurrency(repairs.reduce((s, r) => s + (r.finalCharges ?? r.estimatedCost), 0), shop.currency),
        ],
        [
          'Karigars & Artisans',
          `${karigars.filter((k) => k.status === 'active').length} active`,
          `${formatWeight(karigars.reduce((s, k) => s + k.totalIssuedWeight, 0))} issued / ${formatWeight(karigars.reduce((s, k) => s + k.totalReturnedWeight, 0))} ret`,
          formatCurrency(karigars.reduce((s, k) => s + k.balanceLabourDue, 0), shop.currency) + ' labour due',
        ],
      ];
      generateBusinessReportPdf(
        'Operations Summary — Old Gold, Repairs & Karigars',
        ['Department', 'Volume', 'Weight Metric', 'Financial Value'],
        rows,
        shop
      );
    } else {
      generateBusinessReportPdf(
        `Profit & Expense Summary ${startDate} to ${endDate}`,
        ['Metric / Expense Item', 'Details', 'Amount'],
        [
          ['Period Billed Sales', `${periodInvoices.length} invoices`, formatCurrency(metrics.curSales, shop.currency)],
          ['Cash Collected', 'Received across modes', formatCurrency(metrics.cashCollected, shop.currency)],
          ['Stock Purchases', `${periodPurchases.length} entries`, formatCurrency(metrics.totalPurchasesCost, shop.currency)],
          ['Operating Expenses', `${periodExpenses.length} entries`, formatCurrency(metrics.totalExpensesCost, shop.currency)],
          ['Estimated Gross Profit', 'Revenue minus item cost basis', formatCurrency(metrics.grossProfit, shop.currency)],
          ['Net Profit (Gross - Expenses)', 'Bottom-line estimate', formatCurrency(metrics.netProfit, shop.currency)],
          ...periodExpenses.map((e) => [
            `Expense: ${e.title}`,
            `${e.expenseDate} · ${e.category.toUpperCase()} (${e.paymentMethod})`,
            formatCurrency(e.amount, shop.currency),
          ]),
        ],
        shop
      );
    }
  };

  const exportCsv = () => {
    const csvRows = periodInvoices.map((i) =>
      [
        i.invoiceNumber,
        i.invoiceDate,
        `"${i.customerName.replace(/"/g, '""')}"`,
        i.taxableValue,
        i.totalTax,
        i.grandTotal,
        i.amountPaid,
        i.balanceDue,
      ].join(',')
    );
    const csv = ['Invoice#,Date,Customer,Taxable,GST,GrandTotal,Paid,Due', ...csvRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Analytics_${tab}_${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Business Analytics &amp; Reports
          </h1>
          <p className="text-sm text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Period-over-period revenue, metal purity mix, live stock valuation, and audit exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
          />
          <span className="text-[#8A8378]">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
          />
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={exportCurrentReportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Report PDF
          </button>
        </div>
      </div>

      {/* Period Comparison Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Period Sales vs Prior {periodDays}d</p>
          <p className="font-mono text-xl font-semibold mt-1 tabular-nums">
            {formatCurrency(metrics.curSales, shop?.currency)}
          </p>
          <p
            className={`inline-flex items-center gap-1 text-[11px] mt-1 font-mono ${
              metrics.salesDeltaPct >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {metrics.salesDeltaPct >= 0 ? (
              <TrendingUp className="w-3 h-3" />
            ) : (
              <TrendingDown className="w-3 h-3" />
            )}
            {metrics.salesDeltaPct >= 0 ? '+' : ''}
            {metrics.salesDeltaPct.toFixed(1)}% vs prior
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Cash Collected</p>
          <p className="font-mono text-xl font-semibold mt-1 tabular-nums">
            {formatCurrency(metrics.cashCollected, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Stock Purchases</p>
          <p className="font-mono text-xl font-semibold mt-1 tabular-nums">
            {formatCurrency(metrics.totalPurchasesCost, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Net Profit (Est.)</p>
          <p
            className={`font-mono text-xl font-semibold mt-1 tabular-nums ${
              metrics.netProfit >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {formatCurrency(metrics.netProfit, shop?.currency)}
          </p>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#E7E1D6] dark:border-[#2A2722] pb-3">
        {(
          [
            ['sales', 'Sales & Payments'],
            ['metals_purity', 'Gold, Silver & Purity'],
            ['categories', 'Category Revenue'],
            ['valuation', 'Inventory Valuation'],
            ['profit_expense', 'Profit & Expenses'],
            ['outstandings', 'Outstandings'],
            ['operations', 'Old Gold, Repairs & Karigars'],
          ] as Array<[ReportTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
              tab === key
                ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311]'
                : 'bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62] dark:text-[#A49D92]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'sales' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5">
            <h3 className="text-sm font-semibold mb-4">Payment Method Breakdown</h3>
            {paymentBreakdown.length === 0 ? (
              <p className="text-xs text-[#8A8378] py-12 text-center">No payments in range</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paymentBreakdown}
                      dataKey="amount"
                      nameKey="mode"
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={85}
                    >
                      {paymentBreakdown.map((_, idx) => (
                        <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => formatCurrency(Number(val), shop?.currency)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 overflow-x-auto">
            <h3 className="text-sm font-semibold mb-4">Invoices in Selected Range ({periodInvoices.length})</h3>
            <table className="w-full text-xs">
              <thead className="border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]">
                <tr>
                  <th className="py-2 text-left">Invoice</th>
                  <th className="py-2 text-left">Customer</th>
                  <th className="py-2 text-right">Total</th>
                  <th className="py-2 text-right">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {periodInvoices.slice(0, 12).map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2 font-mono">{inv.invoiceNumber}</td>
                    <td className="py-2">{inv.customerName}</td>
                    <td className="py-2 text-right font-mono">{formatCurrency(inv.grandTotal, shop?.currency)}</td>
                    <td className="py-2 text-right font-mono text-amber-700 dark:text-amber-400">
                      {formatCurrency(inv.balanceDue, shop?.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'metals_purity' && (
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 space-y-6">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metalPurityReport}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val) => formatCurrency(Number(val), shop?.currency)} />
                <Bar dataKey="sales" fill="#9E7430" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <table className="w-full text-xs">
            <thead className="border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]">
              <tr>
                <th className="py-2 text-left">Metal &amp; Purity</th>
                <th className="py-2 text-right">Pieces Sold</th>
                <th className="py-2 text-right">Net Weight Sold</th>
                <th className="py-2 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
              {metalPurityReport.map((r) => (
                <tr key={r.label}>
                  <td className="py-2.5 font-medium">{r.label}</td>
                  <td className="py-2.5 text-right font-mono">{r.pieces}</td>
                  <td className="py-2.5 text-right font-mono">{formatWeight(r.weight)}</td>
                  <td className="py-2.5 text-right font-mono font-semibold">
                    {formatCurrency(r.sales, shop?.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'categories' && (
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 space-y-4">
          <h3 className="text-sm font-semibold">Jewellery Category Breakdown</h3>
          <table className="w-full text-xs">
            <thead className="border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]">
              <tr>
                <th className="py-2 text-left">Category</th>
                <th className="py-2 text-right">Qty Sold</th>
                <th className="py-2 text-right">Net Weight</th>
                <th className="py-2 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
              {categoryReport.map((c) => (
                <tr key={c.category}>
                  <td className="py-2.5 capitalize font-medium">{c.category.replace('_', ' ')}</td>
                  <td className="py-2.5 text-right font-mono">{c.qty}</td>
                  <td className="py-2.5 text-right font-mono">{formatWeight(c.netWeight)}</td>
                  <td className="py-2.5 text-right font-mono font-semibold">
                    {formatCurrency(c.sales, shop?.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'valuation' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#1E1C19] border border-[#E7E1D6] dark:border-[#2A2722] p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2 text-[#6F6A62] dark:text-[#A49D92]">
              <Info className="w-4 h-4 text-[#9E7430]" />
              <span>
                Live Valuation computed dynamically using today&apos;s shop selling rates × net weight + making/stone charges.
              </span>
            </div>
            <div className="flex gap-6 font-mono">
              <span>Purchase Cost: {formatCurrency(inventoryValuation.totalCostVal, shop?.currency)}</span>
              <span className="font-semibold text-[#9E7430] dark:text-[#CFA75E]">
                Live Stock Value: {formatCurrency(inventoryValuation.totalMarketVal, shop?.currency)}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FAF8F4] dark:bg-[#1E1C19] border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]">
                <tr>
                  <th className="px-4 py-3 text-left">SKU</th>
                  <th className="px-4 py-3 text-left">Item</th>
                  <th className="px-4 py-3 text-left">Metal</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Net Wt</th>
                  <th className="px-4 py-3 text-right">Cost Basis</th>
                  <th className="px-4 py-3 text-right">Live Valuation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {inventoryValuation.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-mono">{r.sku}</td>
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className="px-4 py-2.5">{r.purity}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{r.qty}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatWeight(r.netWeight)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {formatCurrency(r.purchaseValuation, shop?.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatCurrency(r.liveValuation, shop?.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'profit_expense' && (
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-4">
          <h3 className="text-sm font-semibold">Profitability &amp; Cash Basis Reconciliation</h3>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
            Estimated Gross Profit subtracts recorded item purchase costs (or 92% metal baseline where cost was omitted) from billed revenue. Net Profit deducts period operating expenses.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 text-xs">
            <div className="p-4 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722]">
              <p className="text-[#6F6A62]">Total Billed Revenue</p>
              <p className="font-mono text-lg font-semibold mt-1">
                {formatCurrency(metrics.curSales, shop?.currency)}
              </p>
            </div>
            <div className="p-4 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722]">
              <p className="text-[#6F6A62]">Estimated Gross Profit</p>
              <p className="font-mono text-lg font-semibold mt-1">
                {formatCurrency(metrics.grossProfit, shop?.currency)}
              </p>
            </div>
            <div className="p-4 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722]">
              <p className="text-[#6F6A62]">Operating Expenses</p>
              <p className="font-mono text-lg font-semibold mt-1 text-red-700 dark:text-red-400">
                {formatCurrency(metrics.totalExpensesCost, shop?.currency)}
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'outstandings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5">
            <h3 className="text-sm font-semibold mb-3">Customer Receivables</h3>
            <div className="space-y-2 text-xs">
              {customers
                .filter((c) => c.outstandingAmount > 0)
                .map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between py-2 border-b border-[#E7E1D6] dark:border-[#2A2722]"
                  >
                    <span>
                      {c.name} · <span className="text-[#8A8378]">{c.phone}</span>
                    </span>
                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                      {formatCurrency(c.outstandingAmount, shop?.currency)}
                    </span>
                  </div>
                ))}
              {customers.every((c) => c.outstandingAmount <= 0) && (
                <p className="text-[#8A8378] py-4">No pending customer receivables.</p>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5">
            <h3 className="text-sm font-semibold mb-3">Supplier Payables</h3>
            <div className="space-y-2 text-xs">
              {suppliers
                .filter((s) => s.outstandingBalance > 0)
                .map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between py-2 border-b border-[#E7E1D6] dark:border-[#2A2722]"
                  >
                    <span>
                      {s.businessName} · <span className="text-[#8A8378]">{s.phone}</span>
                    </span>
                    <span className="font-mono font-semibold text-red-700 dark:text-red-400">
                      {formatCurrency(s.outstandingBalance, shop?.currency)}
                    </span>
                  </div>
                ))}
              {suppliers.every((s) => s.outstandingBalance <= 0) && (
                <p className="text-[#8A8378] py-4">No pending supplier payables.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'operations' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 space-y-2">
            <p className="text-[#6F6A62]">Old Gold Exchanges</p>
            <p className="font-mono text-2xl font-semibold">{oldGoldExchanges.length}</p>
            <p className="text-[#8A8378]">
              Accepted Weight:{' '}
              {formatWeight(
                oldGoldExchanges.reduce((s, o) => s + o.finalAcceptedWeight, 0)
              )}
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 space-y-2">
            <p className="text-[#6F6A62]">Repair Orders</p>
            <p className="font-mono text-2xl font-semibold">{repairs.length}</p>
            <p className="text-[#8A8378]">
              Pending Delivery: {repairs.filter((r) => r.status !== 'delivered').length}
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 space-y-2">
            <p className="text-[#6F6A62]">Active Karigars</p>
            <p className="font-mono text-2xl font-semibold">
              {karigars.filter((k) => k.status === 'active').length}
            </p>
            <p className="text-[#8A8378]">
              Labour Balance Due:{' '}
              {formatCurrency(
                karigars.reduce((s, k) => s + k.balanceLabourDue, 0),
                shop?.currency
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
