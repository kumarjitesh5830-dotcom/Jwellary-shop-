import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Check, Download, Plus, Scale, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  formatCurrency,
  generateSafeId,
  roundMoney,
  roundWeight,
} from '../lib/math';
import { generateBusinessReportPdf, generateOldGoldReceiptPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { OldGoldExchange } from '../types/erp';

export const OldGoldExchangeView: React.FC = () => {
  const {
    shop,
    user,
    userProfile,
    customers,
    oldGoldExchanges,
    notify,
    logAudit,
  } = useApp();

  const [formOpen, setFormOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [description, setDescription] = useState('');
  const [metalType, setMetalType] = useState<'gold' | 'silver' | 'platinum'>('gold');
  const [claimedPurity, setClaimedPurity] = useState('22K');
  const [testedPurityPercent, setTestedPurityPercent] = useState('91.6');
  const [grossWeight, setGrossWeight] = useState('10.000');
  const [stoneWeight, setStoneWeight] = useState('0');
  const [deductionPercent, setDeductionPercent] = useState('2');
  const [appliedRate, setAppliedRate] = useState(() =>
    String(shop?.activeRates?.gold24kShop || 0)
  );
  const [testingNotes, setTestingNotes] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);

  const calc = useMemo(() => {
    const gross = roundWeight(parseFloat(grossWeight) || 0);
    const stone = roundWeight(parseFloat(stoneWeight) || 0);
    const net = roundWeight(Math.max(0, gross - stone));
    const testedPct = Math.min(100, Math.max(0, parseFloat(testedPurityPercent) || 0));
    const dedPct = Math.min(100, Math.max(0, parseFloat(deductionPercent) || 0));
    const pureEquiv = roundWeight(net * (testedPct / 100));
    const finalAcceptedWeight = roundWeight(pureEquiv * (1 - dedPct / 100));
    const rate = roundMoney(parseFloat(appliedRate) || 0);
    const totalValue = roundMoney(finalAcceptedWeight * rate);
    return { gross, stone, net, testedPct, dedPct, finalAcceptedWeight, rate, totalValue };
  }, [grossWeight, stoneWeight, testedPurityPercent, deductionPercent, appliedRate]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user) return;
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) {
      notify({ type: 'error', title: 'Select a customer' });
      return;
    }
    if (!acknowledged) {
      notify({
        type: 'error',
        title: 'Customer & staff acknowledgement required',
        description: 'Confirm tested purity and customer consent before recording.',
      });
      return;
    }

    setSaving(true);
    const exId = generateSafeId('ex');
    const receiptNumber = `OGX-${Date.now().toString().slice(-6)}`;
    const staffName = userProfile?.displayName || user.displayName || user.email || 'Assayer';

    const payload: OldGoldExchange = {
      id: exId,
      shopId: shop.id,
      receiptNumber: receiptNumber.slice(0, 48),
      customerId: cust.id,
      customerName: (cust.name.trim() || 'Customer').slice(0, 120),
      customerPhone: (cust.phone || '').slice(0, 30),
      description: (description.trim() || 'Old metal exchange').slice(0, 300),
      metalType,
      claimedPurity: claimedPurity.trim().slice(0, 32),
      testedPurityPercent: Math.max(0, Math.min(100, calc.testedPct)),
      grossWeight: Math.max(0, Math.min(1000000, calc.gross)),
      stoneWeight: Math.max(0, Math.min(1000000, calc.stone)),
      netWeight: Math.max(0, Math.min(1000000, calc.net)),
      deductionPercent: Math.max(0, Math.min(100, calc.dedPct)),
      finalAcceptedWeight: Math.max(0, Math.min(1000000, calc.finalAcceptedWeight)),
      appliedRate: Math.max(0, Math.min(1000000, calc.rate)),
      totalValue: Math.max(0, Math.min(1000000000, calc.totalValue)),
      testingNotes: testingNotes.trim().slice(0, 400),
      status: 'recorded',
      staffUid: user.uid,
      staffName: staffName.slice(0, 120),
      exchangeDate: new Date().toISOString().slice(0, 10),
    };

    try {
      await setDoc(doc(db, 'shops', shop.id, 'oldGoldExchanges', exId), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        action: 'OLD_GOLD_EXCHANGE',
        module: 'old_gold',
        entityId: exId,
        summary: `${receiptNumber}: ${cust.name} · Accepted ${calc.finalAcceptedWeight}g @ ${calc.rate} = ${calc.totalValue}`,
      });
      notify({
        type: 'success',
        title: `${receiptNumber} recorded`,
        description: 'Available to link directly in Billing & POS.',
      });
      setFormOpen(false);
      setDescription('');
      setTestingNotes('');
      setAcknowledged(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shops/${shop.id}/oldGoldExchanges/${exId}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">Old Gold &amp; Silver Exchange</h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Assay-verified valuation using tested purity, melting deduction, and authorized staff sign-off.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {shop && (
            <button
              type="button"
              onClick={() =>
                generateBusinessReportPdf(
                  'Old Gold Exchange Register',
                  ['Receipt #', 'Date', 'Customer', 'Item Description', 'Metal', 'Tested Purity', 'Net Wt', 'Accepted Wt', 'Total Value', 'Status'],
                  oldGoldExchanges.map((ex) => [
                    ex.receiptNumber,
                    ex.exchangeDate || '—',
                    ex.customerName,
                    ex.description,
                    ex.metalType.toUpperCase(),
                    `${ex.testedPurityPercent}%`,
                    `${ex.netWeight.toFixed(3)}g`,
                    `${ex.finalAcceptedWeight.toFixed(3)}g`,
                    formatCurrency(ex.totalValue, shop.currency),
                    ex.status.replace(/_/g, ' ').toUpperCase(),
                  ]),
                  shop
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430]" />
              Exchanges PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAppliedRate(String(shop?.activeRates?.gold24kShop || 0));
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Old Gold Exchange
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl overflow-hidden">
        {oldGoldExchanges.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Scale className="w-8 h-8 text-[#9E7430] mx-auto" />
            <p className="text-sm font-medium">No old gold exchanges recorded yet</p>
            <p className="text-xs text-[#8A8378]">
              Record tested purity and accepted value to adjust against new jewellery purchases.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] bg-[#FAF8F4] dark:bg-[#1B1917] text-[#6F6A62]">
                  <th className="text-left py-3 px-4">Receipt #</th>
                  <th className="text-left py-3 px-3">Customer</th>
                  <th className="text-left py-3 px-3">Item &amp; Assay</th>
                  <th className="text-right py-3 px-3">Net Wt</th>
                  <th className="text-right py-3 px-3">Accepted Pure Wt</th>
                  <th className="text-right py-3 px-3">Total Value</th>
                  <th className="text-left py-3 px-3">Status</th>
                  <th className="text-right py-3 px-4">Receipt PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {oldGoldExchanges.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-3 px-4 font-mono font-semibold">{ex.receiptNumber}</td>
                    <td className="py-3 px-3">
                      <p className="font-medium">{ex.customerName}</p>
                      <p className="text-[11px] text-[#6F6A62]">{ex.exchangeDate}</p>
                    </td>
                    <td className="py-3 px-3">
                      <p>{ex.description}</p>
                      <p className="text-[11px] text-[#6F6A62]">
                        {ex.metalType.toUpperCase()} · Tested {ex.testedPurityPercent}% · Ded {ex.deductionPercent}%
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{ex.netWeight.toFixed(3)}g</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium">
                      {ex.finalAcceptedWeight.toFixed(3)}g
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(ex.totalValue, shop?.currency)}
                    </td>
                    <td className="py-3 px-3 uppercase text-[11px]">{ex.status.replace(/_/g, ' ')}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => shop && generateOldGoldReceiptPdf(ex, shop)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-2xl font-semibold">Old Metal Assay &amp; Valuation</h2>
              <button type="button" onClick={() => setFormOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Customer *</label>
                  <select
                    required
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="">-- Select Customer --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Old Jewellery Description *</label>
                  <input
                    type="text"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="2 Old Gold Bangles (broken clasp)"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Metal Type</label>
                  <select
                    value={metalType}
                    onChange={(e) => {
                      const mt = e.target.value as 'gold' | 'silver' | 'platinum';
                      setMetalType(mt);
                      if (mt === 'silver') setAppliedRate(String(shop?.activeRates?.silverShop || 0));
                      else if (mt === 'platinum') setAppliedRate(String(shop?.activeRates?.platinumShop || 0));
                      else setAppliedRate(String(shop?.activeRates?.gold24kShop || 0));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="gold">Gold</option>
                    <option value="silver">Silver</option>
                    <option value="platinum">Platinum</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Claimed Purity</label>
                  <input
                    type="text"
                    value={claimedPurity}
                    onChange={(e) => setClaimedPurity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Tested Purity (%) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={testedPurityPercent}
                    onChange={(e) => setTestedPurityPercent(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium mb-1">Gross Wt (g) *</label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    value={grossWeight}
                    onChange={(e) => setGrossWeight(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Stone Wt (g)</label>
                  <input
                    type="number"
                    step="0.001"
                    value={stoneWeight}
                    onChange={(e) => setStoneWeight(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Deduction (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={deductionPercent}
                    onChange={(e) => setDeductionPercent(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Rate / g (Pure)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={appliedRate}
                    onChange={(e) => setAppliedRate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Assay / Testing Notes</label>
                <input
                  type="text"
                  value={testingNotes}
                  onChange={(e) => setTestingNotes(e.target.value)}
                  placeholder="Touchstone / XRF caratmeter reading notes..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>

              <div className="bg-[#FAF8F4] dark:bg-[#1E1C19] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4 font-mono">
                <div>
                  <p className="text-[#6F6A62]">Net Wt: {calc.net.toFixed(3)} g</p>
                  <p className="font-semibold">
                    Final Accepted Pure Wt: {calc.finalAcceptedWeight.toFixed(3)} g
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[#6F6A62]">Exchange Valuation</p>
                  <p className="text-lg font-semibold text-[#9E7430] dark:text-[#CFA75E]">
                    {formatCurrency(calc.totalValue, shop?.currency)}
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 accent-[#9E7430]"
                />
                <span>
                  I confirm the tested purity and melting deduction above were verified in the customer&apos;s presence and accepted by them.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {saving ? 'Recording...' : 'Confirm Exchange'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
