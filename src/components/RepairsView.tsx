import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Download, Plus, Wrench, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { formatCurrency, generateSafeId, roundMoney, roundWeight } from '../lib/math';
import { generateBusinessReportPdf, generateRepairReceiptPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { RepairOrder } from '../types/erp';

const REPAIR_STATUSES: RepairOrder['status'][] = [
  'received',
  'inspection',
  'repairing',
  'quality_check',
  'ready',
  'delivered',
];

export const RepairsView: React.FC = () => {
  const { shop, user, customers, karigars, repairs, notify } = useApp();
  const [formOpen, setFormOpen] = useState(false);

  const [customerId, setCustomerId] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [metalType, setMetalType] = useState('Gold');
  const [purity, setPurity] = useState('22K');
  const [receivedWeight, setReceivedWeight] = useState('5.500');
  const [problemDescription, setProblemDescription] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('850');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [assignedKarigarId, setAssignedKarigarId] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  const handlePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.size > 150 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user) return;
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) {
      notify({ type: 'error', title: 'Select a customer' });
      return;
    }

    const kar = karigars.find((k) => k.id === assignedKarigarId);
    const est = roundMoney(parseFloat(estimatedCost) || 0);
    const adv = roundMoney(parseFloat(advancePaid) || 0);
    const id = generateSafeId('rep');
    const jobId = `REP-${Date.now().toString().slice(-6)}`;

    try {
      await setDoc(doc(db, 'shops', shop.id, 'repairs', id), {
        id,
        shopId: shop.id,
        jobId,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        itemDescription: itemDescription.trim(),
        metalType,
        purity,
        receivedWeight: roundWeight(parseFloat(receivedWeight) || 0),
        problemDescription: problemDescription.trim(),
        estimatedCost: est,
        finalCharges: est,
        advancePaid: adv,
        paymentStatus: adv >= est && est > 0 ? 'paid' : adv > 0 ? 'partial' : 'unpaid',
        deliveryDate,
        assignedKarigarId: kar?.id || '',
        assignedKarigarName: kar?.name || '',
        imageUrl,
        status: 'received',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify({ type: 'success', title: `Repair job ${jobId} logged` });
      setFormOpen(false);
      setItemDescription('');
      setProblemDescription('');
      setImageUrl('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shops/${shop.id}/repairs/${id}`);
    }
  };

  const updateRepair = async (
    rep: RepairOrder,
    updates: Partial<Pick<RepairOrder, 'status' | 'paymentStatus' | 'finalCharges'>>
  ) => {
    if (!shop?.id) return;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'repairs', rep.id), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
      notify({ type: 'success', title: `${rep.jobId} updated` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}/repairs/${rep.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">
            Repair &amp; Maintenance Desk
          </h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Track received weights, karigar assignment, repair stages, and generate PDF customer repair receipts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {shop && (
            <button
              type="button"
              onClick={() =>
                generateBusinessReportPdf(
                  'Jewellery Repairs Register',
                  ['Job ID', 'Customer', 'Item', 'Problem / Work', 'Rcvd Wt', 'Charges', 'Payment', 'Status'],
                  repairs.map((r) => [
                    r.jobId,
                    `${r.customerName} (${r.customerPhone})`,
                    r.itemDescription,
                    r.problemDescription,
                    `${r.receivedWeight.toFixed(3)}g`,
                    formatCurrency(r.finalCharges ?? r.estimatedCost, shop.currency),
                    r.paymentStatus.toUpperCase(),
                    r.status.replace(/_/g, ' ').toUpperCase(),
                  ]),
                  shop
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430]" />
              Repairs PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Repair Job
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl overflow-hidden">
        {repairs.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Wrench className="w-8 h-8 text-[#9E7430] mx-auto" />
            <p className="text-sm font-medium">No repair jobs logged yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] bg-[#FAF8F4] dark:bg-[#1B1917] text-[#6F6A62]">
                  <th className="text-left py-3 px-4">Job ID</th>
                  <th className="text-left py-3 px-3">Customer</th>
                  <th className="text-left py-3 px-3">Item &amp; Issue</th>
                  <th className="text-right py-3 px-3">Rcvd Wt</th>
                  <th className="text-right py-3 px-3">Charges</th>
                  <th className="text-left py-3 px-3">Payment</th>
                  <th className="text-left py-3 px-3">Status</th>
                  <th className="text-right py-3 px-4">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {repairs.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-mono font-semibold">{r.jobId}</td>
                    <td className="py-3 px-3">
                      <p className="font-medium">{r.customerName}</p>
                      <p className="text-[11px] text-[#6F6A62]">{r.customerPhone}</p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-medium">{r.itemDescription}</p>
                      <p className="text-[11px] text-[#6F6A62]">{r.problemDescription}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {r.receivedWeight.toFixed(3)}g
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(r.finalCharges ?? r.estimatedCost, shop?.currency)}
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={r.paymentStatus}
                        onChange={(e) =>
                          void updateRepair(r, {
                            paymentStatus: e.target.value as RepairOrder['paymentStatus'],
                          })
                        }
                        className="px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-[11px]"
                      >
                        <option value="unpaid">UNPAID</option>
                        <option value="partial">PARTIAL</option>
                        <option value="paid">PAID</option>
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={r.status}
                        onChange={(e) =>
                          void updateRepair(r, {
                            status: e.target.value as RepairOrder['status'],
                          })
                        }
                        className="px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-[11px]"
                      >
                        {REPAIR_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st.replace('_', ' ').toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => shop && generateRepairReceiptPdf(r, shop)}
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
          <div className="w-full max-w-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-2xl font-semibold">Log Repair Job</h2>
              <button type="button" onClick={() => setFormOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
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
                  <label className="block font-medium mb-1">Item Description *</label>
                  <input
                    type="text"
                    required
                    value={itemDescription}
                    onChange={(e) => setItemDescription(e.target.value)}
                    placeholder="Gold Chain with broken hook"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Metal</label>
                  <input type="text" value={metalType} onChange={(e) => setMetalType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Purity</label>
                  <input type="text" value={purity} onChange={(e) => setPurity(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Received Wt (g) *</label>
                  <input type="number" step="0.001" required value={receivedWeight} onChange={(e) => setReceivedWeight(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Problem &amp; Work Required *</label>
                <textarea
                  rows={2}
                  required
                  value={problemDescription}
                  onChange={(e) => setProblemDescription(e.target.value)}
                  placeholder="Solder clasp, rhodium polish, and ultrasonic clean"
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Estimated Cost</label>
                  <input type="number" step="0.01" value={estimatedCost} onChange={(e) => setEstimatedCost(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Advance Paid</label>
                  <input type="number" step="0.01" value={advancePaid} onChange={(e) => setAdvancePaid(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Delivery Date</label>
                  <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Assigned Karigar</label>
                  <select
                    value={assignedKarigarId}
                    onChange={(e) => setAssignedKarigarId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="">-- Unassigned --</option>
                    {karigars.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Item Photo (&le;150KB)</label>
                  <input type="file" accept="image/*" onChange={handlePhoto} className="block w-full" />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Save Repair Job
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
