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
import { Download, Plus, Repeat, Trash2, Upload, Wallet, X } from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { formatCurrency, generateSafeId, roundMoney } from '../lib/math';
import { generateExpenseReportPdf, generateExpenseVoucherPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { Expense, ExpenseCategory } from '../types/erp';

const CATEGORIES: Array<{ key: ExpenseCategory; label: string }> = [
  { key: 'daily', label: 'Daily Shop Expense' },
  { key: 'rent', label: 'Showroom Rent' },
  { key: 'salaries', label: 'Staff Salaries' },
  { key: 'electricity', label: 'Electricity & Utilities' },
  { key: 'marketing', label: 'Marketing & Events' },
  { key: 'repairs', label: 'Maintenance & Fixtures' },
  { key: 'transport', label: 'Logistics & Security' },
  { key: 'other', label: 'Other Expenses' },
];

const COLORS = ['#9E7430', '#1C1917', '#6B7280', '#B45309', '#15803D', '#7C2D12', '#0369A1', '#4B5563'];

export const ExpensesView: React.FC = () => {
  const {
    shop,
    user,
    role,
    permissions,
    expenses,
    invoices,
    isOnline,
    queueOfflineDraft,
    notify,
    logAudit,
  } = useApp();

  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('daily');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringInterval, setRecurringInterval] = useState('Monthly');
  const [receiptRef, setReceiptRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (startDate && e.expenseDate < startDate) return false;
      if (endDate && e.expenseDate > endDate) return false;
      return true;
    });
  }, [expenses, categoryFilter, startDate, endDate]);

  const financialSummary = useMemo(() => {
    const totalExpenses = roundMoney(filteredExpenses.reduce((s, e) => s + e.amount, 0));
    const periodInvoices = invoices.filter(
      (i) =>
        i.docType === 'invoice' &&
        i.status !== 'cancelled' &&
        (!startDate || i.invoiceDate >= startDate) &&
        (!endDate || i.invoiceDate <= endDate)
    );
    const totalRevenue = roundMoney(periodInvoices.reduce((s, i) => s + i.grandTotal, 0));
    const cashCollected = roundMoney(periodInvoices.reduce((s, i) => s + i.amountPaid, 0));

    let estCogs = 0;
    periodInvoices.forEach((inv) => {
      inv.items.forEach((item) => {
        estCogs += item.purchaseCostEstimate || item.metalValue * 0.92;
      });
    });
    const grossProfit = roundMoney(totalRevenue - estCogs);
    const netProfit = roundMoney(grossProfit - totalExpenses);

    return {
      totalExpenses,
      totalRevenue,
      cashCollected,
      grossProfit,
      netProfit,
      recurringCount: filteredExpenses.filter((e) => e.isRecurring).length,
    };
  }, [filteredExpenses, invoices, startDate, endDate]);

  const byCategoryChart = useMemo(() => {
    const map: Record<string, number> = {};
    filteredExpenses.forEach((e) => {
      map[e.category] = (map[e.category] || 0) + e.amount;
    });
    return CATEGORIES.filter((c) => map[c.key] > 0).map((c) => ({
      name: c.label,
      value: roundMoney(map[c.key]),
    }));
  }, [filteredExpenses]);

  const monthlyTrendChart = useMemo(() => {
    const map: Record<string, { month: string; expenses: number; sales: number }> = {};
    expenses.forEach((e) => {
      const m = e.expenseDate.slice(0, 7);
      if (!map[m]) map[m] = { month: m, expenses: 0, sales: 0 };
      map[m].expenses = roundMoney(map[m].expenses + e.amount);
    });
    invoices
      .filter((i) => i.docType === 'invoice' && i.status !== 'cancelled')
      .forEach((i) => {
        const m = i.invoiceDate.slice(0, 7);
        if (!map[m]) map[m] = { month: m, expenses: 0, sales: 0 };
        map[m].sales = roundMoney(map[m].sales + i.grandTotal);
      });
    return Object.values(map).sort((a, b) => a.month.localeCompare(b.month)).slice(-6);
  }, [expenses, invoices]);

  const handleReceiptUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 150000) {
      notify({
        type: 'error',
        title: 'Receipt file too large',
        description: 'Please upload an image under 150 KB or enter a receipt reference number.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReceiptRef(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user) return;
    const amt = roundMoney(Number(amount) || 0);
    if (!title.trim() || amt <= 0) {
      notify({ type: 'error', title: 'Enter a valid expense title and amount' });
      return;
    }

    const payload = {
      title: title.trim(),
      category,
      amount: amt,
      paymentMethod,
      expenseDate,
      isRecurring,
      recurringInterval: isRecurring ? recurringInterval : '',
      receiptRef: receiptRef.trim(),
      notes: notes.trim(),
    };

    if (!isOnline) {
      queueOfflineDraft('expense', payload);
      setModalOpen(false);
      return;
    }

    setSaving(true);
    const id = generateSafeId('exp');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'expenses', id), {
        ...payload,
        id,
        shopId: shop.id,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
      await logAudit({
        action: 'create',
        module: 'expenses',
        entityId: id,
        summary: `Recorded expense "${payload.title}" (${formatCurrency(amt, shop.currency)})`,
      });
      notify({ type: 'success', title: 'Expense recorded' });
      setModalOpen(false);
      setTitle('');
      setAmount('');
      setReceiptRef('');
      setNotes('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shops/${shop.id}/expenses/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (exp: Expense) => {
    if (!shop?.id || role !== 'owner') return;
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'expenses', exp.id));
      await logAudit({
        action: 'delete',
        module: 'expenses',
        entityId: exp.id,
        summary: `Deleted expense "${exp.title}" (${formatCurrency(exp.amount, shop.currency)})`,
      });
      notify({ type: 'success', title: 'Expense deleted' });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shops/${shop.id}/expenses/${exp.id}`);
    }
  };

  const exportCsv = () => {
    const header = ['Date', 'Title', 'Category', 'Payment Method', 'Recurring', 'Amount', 'Notes'];
    const rows = filteredExpenses.map((e) => [
      e.expenseDate,
      `"${e.title.replace(/"/g, '""')}"`,
      e.category,
      e.paymentMethod,
      e.isRecurring ? e.recurringInterval || 'Yes' : 'No',
      String(e.amount),
      `"${(e.notes || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Expenses_${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Expense &amp; Financial Control
          </h1>
          <p className="text-sm text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Operating expenses, recurring bills, cash vs profit reconciliation, and audit exports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          {shop && (
            <button
              type="button"
              onClick={() => generateExpenseReportPdf(filteredExpenses, shop)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430]" />
              Expense PDF
            </button>
          )}
          {permissions.canManageExpenses && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Expense
            </button>
          )}
        </div>
      </div>

      {/* Profit vs Revenue & Expenses Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Period Expenses</p>
          <p className="font-mono text-lg font-semibold mt-1 tabular-nums text-red-700 dark:text-red-400">
            {formatCurrency(financialSummary.totalExpenses, shop?.currency)}
          </p>
          <p className="text-[11px] text-[#8A8378] mt-1">
            {financialSummary.recurringCount} recurring entries
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Billed Revenue</p>
          <p className="font-mono text-lg font-semibold mt-1 tabular-nums">
            {formatCurrency(financialSummary.totalRevenue, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Cash Collected</p>
          <p className="font-mono text-lg font-semibold mt-1 tabular-nums">
            {formatCurrency(financialSummary.cashCollected, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Est. Gross Profit</p>
          <p className="font-mono text-lg font-semibold mt-1 tabular-nums">
            {formatCurrency(financialSummary.grossProfit, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Net Profit (After Exp.)</p>
          <p
            className={`font-mono text-lg font-semibold mt-1 tabular-nums ${
              financialSummary.netProfit >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {formatCurrency(financialSummary.netProfit, shop?.currency)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4 flex flex-wrap items-center gap-3 text-xs">
        <div>
          <label className="text-[#6F6A62] dark:text-[#A49D92] mr-2">Category:</label>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | ExpenseCategory)}
            className="px-3 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
          >
            <option value="all">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-[#6F6A62] dark:text-[#A49D92]">From:</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
          />
        </div>
        <div className="flex items-center gap-2">
          <label className="text-[#6F6A62] dark:text-[#A49D92]">To:</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
          />
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5">
          <h2 className="text-sm font-semibold mb-4">Expense Distribution by Category</h2>
          {byCategoryChart.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#8A8378]">
              No expenses in selected range
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={byCategoryChart}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={2}
                  >
                    {byCategoryChart.map((_, idx) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val) => formatCurrency(Number(val), shop?.currency)}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5">
          <h2 className="text-sm font-semibold mb-4">Monthly Sales vs Expenses Trend</h2>
          {monthlyTrendChart.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#8A8378]">
              Record sales and expenses to track monthly trend
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyTrendChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7E1D6" opacity={0.4} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => formatCurrency(Number(val), shop?.currency)}
                  />
                  <Bar dataKey="sales" name="Billed Sales" fill="#9E7430" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Expenses" fill="#1C1917" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Expense Ledger */}
      <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] overflow-hidden">
        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Wallet className="w-8 h-8 text-[#9E7430] mx-auto" />
            <p className="text-sm font-medium">No expenses recorded in this window</p>
            <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
              Track daily petty cash, salaries, showroom rent, and utility invoices accurately.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF8F4] dark:bg-[#1E1C19] border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62] dark:text-[#A49D92]">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Title &amp; Notes</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Mode</th>
                  <th className="px-4 py-3 font-medium">Recurring</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-[#FAF8F4]/60 dark:hover:bg-[#1E1C19]/50">
                    <td className="px-4 py-3 font-mono">{exp.expenseDate}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{exp.title}</p>
                      {exp.notes && (
                        <p className="text-[11px] text-[#8A8378] truncate max-w-[260px]">
                          {exp.notes}
                        </p>
                      )}
                      {exp.receiptRef && exp.receiptRef.startsWith('data:image/') && (
                        <a
                          href={exp.receiptRef}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-[#9E7430] hover:underline"
                        >
                          View Receipt Attachment
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize">{exp.category}</td>
                    <td className="px-4 py-3">{exp.paymentMethod}</td>
                    <td className="px-4 py-3">
                      {exp.isRecurring ? (
                        <span className="inline-flex items-center gap-1 text-[#9E7430]">
                          <Repeat className="w-3 h-3" />
                          {exp.recurringInterval || 'Recurring'}
                        </span>
                      ) : (
                        'One-time'
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatCurrency(exp.amount, shop?.currency)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {shop && (
                          <button
                            type="button"
                            onClick={() => generateExpenseVoucherPdf(exp, shop)}
                            title="Download Expense Voucher PDF"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                          >
                            <Download className="w-3 h-3 text-[#9E7430]" /> PDF
                          </button>
                        )}
                        {role === 'owner' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteExpense(exp)}
                            className="p-1 text-[#8A8378] hover:text-red-600 cursor-pointer"
                            title="Delete expense"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">Record Expense</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#8A8378] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateExpense} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Expense Title *</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Monthly Showroom Electricity Bill"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Category *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Amount *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Payment Method *</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                  >
                    {(shop?.defaultPaymentMethods || ['Cash', 'UPI', 'Bank Transfer', 'Card']).map(
                      (m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRecurring}
                    onChange={(e) => setIsRecurring(e.target.checked)}
                  />
                  Recurring Expense
                </label>
                {isRecurring && (
                  <select
                    value={recurringInterval}
                    onChange={(e) => setRecurringInterval(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                  >
                    <option value="Weekly">Weekly</option>
                    <option value="Monthly">Monthly</option>
                    <option value="Quarterly">Quarterly</option>
                    <option value="Yearly">Yearly</option>
                  </select>
                )}
              </div>

              <div>
                <label className="block font-medium mb-1">Receipt Reference or Image (&lt;150KB)</label>
                <div className="flex items-center gap-2">
                  <input
                    value={receiptRef.startsWith('data:') ? 'Image attached' : receiptRef}
                    onChange={(e) => setReceiptRef(e.target.value)}
                    placeholder="Bill / Voucher ref number"
                    className="flex-1 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer hover:border-[#9E7430]">
                    <Upload className="w-3.5 h-3.5" />
                    Attach
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleReceiptUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Notes</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
