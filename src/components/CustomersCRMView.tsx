import React, { useMemo, useState } from 'react';
import {
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Download,
  Edit3,
  MessageCircle,
  Plus,
  Search,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { formatCurrency, generateSafeId, roundMoney } from '../lib/math';
import {
  generateBusinessReportPdf,
  generateCustomerLedgerPdf,
  generateInvoicePdf,
  generateOldGoldReceiptPdf,
  generateRepairReceiptPdf,
} from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { Customer } from '../types/erp';

export const CustomersCRMView: React.FC = () => {
  const {
    shop,
    user,
    isOnline,
    customers,
    customerLedger,
    invoices,
    oldGoldExchanges,
    repairs,
    notify,
    queueOfflineDraft,
  } = useApp();

  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [birthday, setBirthday] = useState('');
  const [notes, setNotes] = useState('');

  // Ledger Action Modal
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [entryType, setEntryType] = useState<'payment' | 'advance' | 'refund'>('payment');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryMode, setEntryMode] = useState('UPI');
  const [entryNote, setEntryNote] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
    );
  }, [customers, search]);

  const activeCust = useMemo(() => {
    if (!selectedCustomer) return null;
    return customers.find((c) => c.id === selectedCustomer.id) || selectedCustomer;
  }, [customers, selectedCustomer]);

  const activeLedger = useMemo(
    () =>
      activeCust
        ? customerLedger.filter((e) => e.customerId === activeCust.id)
        : [],
    [activeCust, customerLedger]
  );

  const activeInvoices = useMemo(
    () => (activeCust ? invoices.filter((i) => i.customerId === activeCust.id) : []),
    [activeCust, invoices]
  );

  const activeExchanges = useMemo(
    () =>
      activeCust
        ? oldGoldExchanges.filter((ex) => ex.customerId === activeCust.id)
        : [],
    [activeCust, oldGoldExchanges]
  );

  const activeRepairs = useMemo(
    () => (activeCust ? repairs.filter((r) => r.customerId === activeCust.id) : []),
    [activeCust, repairs]
  );

  const openCreate = () => {
    setEditingCustomer(null);
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setGstin('');
    setBirthday('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditingCustomer(c);
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email || '');
    setAddress(c.address || '');
    setGstin(c.gstin || '');
    setBirthday(c.birthday || '');
    setNotes(c.notes || '');
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user || !name.trim() || phone.trim().length < 5) {
      notify({
        type: 'error',
        title: 'Valid name & phone required',
        description: 'Customer name and a 5+ character phone number are required.',
      });
      return;
    }

    const cleanCustomer = {
      name: name.trim().slice(0, 120),
      phone: phone.trim().slice(0, 30),
      email: email.trim().slice(0, 160),
      address: address.trim().slice(0, 300),
      gstin: gstin.trim().toUpperCase().slice(0, 20),
      birthday: birthday.trim().slice(0, 20),
      notes: notes.trim().slice(0, 500),
    };

    if (!isOnline && !editingCustomer) {
      queueOfflineDraft('customer', {
        ...cleanCustomer,
        totalSpending: 0,
        outstandingAmount: 0,
        advanceBalance: 0,
      });
      setFormOpen(false);
      return;
    }

    const cid = editingCustomer ? editingCustomer.id : generateSafeId('cust');
    try {
      if (editingCustomer) {
        await updateDoc(doc(db, 'shops', shop.id, 'customers', cid), {
          ...cleanCustomer,
          updatedAt: serverTimestamp(),
        });
        notify({ type: 'success', title: 'Customer profile updated' });
      } else {
        await setDoc(doc(db, 'shops', shop.id, 'customers', cid), {
          id: cid,
          shopId: shop.id,
          ...cleanCustomer,
          totalSpending: 0,
          outstandingAmount: 0,
          advanceBalance: 0,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        notify({ type: 'success', title: 'Customer added to CRM' });
      }
      setFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/customers/${cid}`);
    }
  };

  const handleRecordLedgerEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user || !activeCust) return;
    const amt = roundMoney(parseFloat(entryAmount) || 0);
    if (amt <= 0) {
      notify({ type: 'error', title: 'Amount must be greater than zero' });
      return;
    }

    try {
      await runTransaction(db, async (tx) => {
        const custRef = doc(db, 'shops', shop.id, 'customers', activeCust.id);
        const snap = await tx.get(custRef);
        if (!snap.exists()) throw new Error('Customer missing');
        const c = snap.data() as Customer;

        let nextOut = c.outstandingAmount;
        let nextAdv = c.advanceBalance;
        if (entryType === 'payment') {
          nextOut = roundMoney(Math.max(0, c.outstandingAmount - amt));
        } else if (entryType === 'advance') {
          nextAdv = roundMoney(c.advanceBalance + amt);
        } else if (entryType === 'refund') {
          nextAdv = roundMoney(Math.max(0, c.advanceBalance - amt));
        }

        tx.update(custRef, {
          outstandingAmount: nextOut,
          advanceBalance: nextAdv,
          updatedAt: serverTimestamp(),
        });

        const ledId = generateSafeId('led');
        tx.set(doc(db, 'shops', shop.id, 'customerLedger', ledId), {
          id: ledId,
          shopId: shop.id,
          customerId: activeCust.id,
          customerName: activeCust.name.slice(0, 120),
          entryType,
          amount: Math.max(0, amt),
          paymentMode: entryMode.slice(0, 40),
          referenceNo: `LED-${Date.now().toString().slice(-5)}`.slice(0, 80),
          notes: (entryNote.trim() || `${entryType} recorded`).slice(0, 300),
          actorUid: user.uid,
          createdAt: serverTimestamp(),
        });
      });

      setLedgerOpen(false);
      setEntryAmount('');
      setEntryNote('');
      notify({ type: 'success', title: 'Customer ledger updated' });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/customerLedger`);
    }
  };

  const getWhatsAppHref = (c: Customer) => {
    const msg = `Namaste ${c.name}, gentle reminder from ${shop?.name}: your current ledger balance is ${formatCurrency(c.outstandingAmount, shop?.currency)}. Thank you for your patronage.`;
    const digits = c.phone.replace(/\D/g, '');
    return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">Customers &amp; Ledger CRM</h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Track customer purchases, advances, receivables, exchanges, repairs, and downloadable PDF statements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {shop && (
            <button
              type="button"
              onClick={() =>
                generateBusinessReportPdf(
                  'Customers Directory & Balances',
                  ['Name', 'Phone', 'Email', 'GSTIN', 'Total Spending', 'Outstanding Due', 'Advance Balance'],
                  filtered.map((c) => [
                    c.name,
                    c.phone,
                    c.email || '—',
                    c.gstin || '—',
                    formatCurrency(c.totalSpending, shop.currency),
                    formatCurrency(c.outstandingAmount, shop.currency),
                    formatCurrency(c.advanceBalance, shop.currency),
                  ]),
                  shop
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430]" />
              Customers PDF
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Customer
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Customer Directory */}
        <div className="lg:col-span-5 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl overflow-hidden flex flex-col">
          <div className="p-3.5 border-b border-[#E7E1D6] dark:border-[#2A2722] flex items-center gap-2">
            <Search className="w-4 h-4 text-[#8A8378]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, email..."
              className="flex-1 bg-transparent text-xs focus:outline-none"
            />
          </div>
          <div className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722] max-h-[600px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#8A8378]">
                <Users className="w-7 h-7 mx-auto mb-2 text-[#9E7430]" />
                No customers found.
              </div>
            ) : (
              filtered.map((c) => {
                const selected = activeCust?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCustomer(c)}
                    className={`w-full p-4 text-left transition cursor-pointer flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-[#FAF8F4] dark:bg-[#1E1C19]'
                        : 'hover:bg-[#FAF8F4]/60 dark:hover:bg-[#1E1C19]/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{c.name}</p>
                      <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] font-mono">
                        {c.phone}
                      </p>
                    </div>
                    <div className="text-right shrink-0 text-xs font-mono">
                      {c.outstandingAmount > 0 && (
                        <p className="text-amber-700 dark:text-amber-400">
                          Due {formatCurrency(c.outstandingAmount, shop?.currency)}
                        </p>
                      )}
                      {c.advanceBalance > 0 && (
                        <p className="text-emerald-700 dark:text-emerald-400">
                          Adv {formatCurrency(c.advanceBalance, shop?.currency)}
                        </p>
                      )}
                      {c.outstandingAmount === 0 && c.advanceBalance === 0 && (
                        <p className="text-[#8A8378]">Settled</p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Customer Statement & History */}
        <div className="lg:col-span-7 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6">
          {!activeCust ? (
            <div className="h-80 flex flex-col items-center justify-center text-xs text-[#8A8378]">
              Select a customer on the left to view their ledger, invoices, exchanges, and repairs.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E7E1D6] dark:border-[#2A2722]">
                <div>
                  <h2 className="font-display text-2xl font-semibold">{activeCust.name}</h2>
                  <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                    {activeCust.phone} {activeCust.email ? `· ${activeCust.email}` : ''}
                  </p>
                  {activeCust.address && (
                    <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-0.5">
                      {activeCust.address}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(activeCust)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerOpen(true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" /> Record Payment / Advance
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      shop && generateCustomerLedgerPdf(activeCust, activeLedger, shop)
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> PDF Ledger
                  </button>
                  {activeCust.outstandingAmount > 0 && (
                    <a
                      href={getWhatsAppHref(activeCust)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-700/40 text-emerald-700 dark:text-emerald-400 text-xs cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> Remind
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-[#FAF8F4] dark:bg-[#1E1C19]">
                  <p className="text-[#6F6A62]">Total Spending</p>
                  <p className="font-mono text-base font-semibold mt-0.5">
                    {formatCurrency(activeCust.totalSpending, shop?.currency)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#FAF8F4] dark:bg-[#1E1C19]">
                  <p className="text-[#6F6A62]">Outstanding Due</p>
                  <p className="font-mono text-base font-semibold mt-0.5 text-amber-700 dark:text-amber-400">
                    {formatCurrency(activeCust.outstandingAmount, shop?.currency)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#FAF8F4] dark:bg-[#1E1C19]">
                  <p className="text-[#6F6A62]">Advance Balance</p>
                  <p className="font-mono text-base font-semibold mt-0.5 text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(activeCust.advanceBalance, shop?.currency)}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold mb-2">
                  Ledger Entries ({activeLedger.length})
                </h3>
                {activeLedger.length === 0 ? (
                  <p className="text-xs text-[#8A8378] py-4">No ledger transactions yet.</p>
                ) : (
                  <div className="overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]">
                          <th className="text-left py-2">Type</th>
                          <th className="text-left py-2">Mode / Ref</th>
                          <th className="text-left py-2">Notes</th>
                          <th className="text-right py-2">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                        {activeLedger.map((e) => (
                          <tr key={e.id}>
                            <td className="py-2 uppercase text-[11px] font-medium">
                              {e.entryType}
                            </td>
                            <td className="py-2 font-mono">
                              {e.paymentMode || '—'} · {e.referenceNo || ''}
                            </td>
                            <td className="py-2 text-[#6F6A62]">{e.notes}</td>
                            <td className="py-2 text-right font-mono tabular-nums font-medium">
                              {formatCurrency(e.amount, shop?.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="space-y-4 pt-3 border-t border-[#E7E1D6] dark:border-[#2A2722] text-xs">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-[#6F6A62]">Invoices:</span>{' '}
                    <span className="font-mono font-semibold">{activeInvoices.length}</span>
                  </div>
                  <div>
                    <span className="text-[#6F6A62]">Old Gold Exchanges:</span>{' '}
                    <span className="font-mono font-semibold">{activeExchanges.length}</span>
                  </div>
                  <div>
                    <span className="text-[#6F6A62]">Repairs:</span>{' '}
                    <span className="font-mono font-semibold">{activeRepairs.length}</span>
                  </div>
                </div>

                {activeInvoices.length > 0 && shop && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-[11px] uppercase tracking-wider text-[#6F6A62]">
                      Invoices &amp; Quotations
                    </p>
                    <div className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722] rounded-lg border border-[#E7E1D6] dark:border-[#2A2722]">
                      {activeInvoices.slice(0, 8).map((inv) => (
                        <div key={inv.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-medium">{inv.invoiceNumber}</span>
                            <span className="text-[#8A8378] ml-2 font-mono">{inv.invoiceDate}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono tabular-nums">
                              {formatCurrency(inv.grandTotal, shop.currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() => void generateInvoicePdf(inv, shop, { mode: 'download' })}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                            >
                              <Download className="w-3 h-3 text-[#9E7430]" /> PDF
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeExchanges.length > 0 && shop && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-[11px] uppercase tracking-wider text-[#6F6A62]">
                      Old Gold Exchanges
                    </p>
                    <div className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722] rounded-lg border border-[#E7E1D6] dark:border-[#2A2722]">
                      {activeExchanges.slice(0, 5).map((ex) => (
                        <div key={ex.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-medium">{ex.receiptNumber}</span>
                            <span className="text-[#8A8378] ml-2">{ex.description}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono tabular-nums">
                              {formatCurrency(ex.totalValue, shop.currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() => generateOldGoldReceiptPdf(ex, shop)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                            >
                              <Download className="w-3 h-3 text-[#9E7430]" /> PDF
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeRepairs.length > 0 && shop && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-[11px] uppercase tracking-wider text-[#6F6A62]">
                      Repair Orders
                    </p>
                    <div className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722] rounded-lg border border-[#E7E1D6] dark:border-[#2A2722]">
                      {activeRepairs.slice(0, 5).map((rep) => (
                        <div key={rep.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-medium">{rep.jobId}</span>
                            <span className="text-[#8A8378] ml-2">{rep.itemDescription}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono tabular-nums">
                              {formatCurrency(rep.finalCharges ?? rep.estimatedCost, shop.currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() => generateRepairReceiptPdf(rep, shop)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                            >
                              <Download className="w-3 h-3 text-[#9E7430]" /> PDF
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Customer Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">
                {editingCustomer ? 'Edit Customer' : 'New Customer'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="space-y-3 text-xs">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Birthday (Optional)</label>
                  <input
                    type="date"
                    value={birthday}
                    onChange={(e) => setBirthday(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">GSTIN (B2B)</label>
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Preferences / Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Save Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Ledger Payment / Advance Modal */}
      {ledgerOpen && activeCust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-semibold">Ledger Entry · {activeCust.name}</h3>
              <button type="button" onClick={() => setLedgerOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRecordLedgerEntry} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Entry Type</label>
                <select
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as 'payment' | 'advance' | 'refund')}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                >
                  <option value="payment">Payment Received (Reduces Due)</option>
                  <option value="advance">Advance Deposit (Adds Advance)</option>
                  <option value="refund">Refund Advance</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Amount *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Payment Mode</label>
                <select
                  value={entryMode}
                  onChange={(e) => setEntryMode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Notes</label>
                <input
                  type="text"
                  value={entryNote}
                  onChange={(e) => setEntryNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setLedgerOpen(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Confirm Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
