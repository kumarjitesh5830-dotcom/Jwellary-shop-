import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Download, Plus, Sparkles, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { formatCurrency, generateSafeId, roundMoney, roundWeight } from '../lib/math';
import {
  generateBusinessReportPdf,
  generateCustomOrderReceiptPdf,
} from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { CustomOrder } from '../types/erp';

const ORDER_STATUSES: CustomOrder['status'][] = [
  'new',
  'design_pending',
  'approved',
  'in_production',
  'quality_check',
  'ready',
  'delivered',
  'cancelled',
];

export const CustomOrdersView: React.FC = () => {
  const { shop, user, customers, karigars, customOrders, notify } = useApp();
  const [formOpen, setFormOpen] = useState(false);

  const [customerId, setCustomerId] = useState('');
  const [designRef, setDesignRef] = useState('');
  const [description, setDescription] = useState('');
  const [metalType, setMetalType] = useState('Gold');
  const [purity, setPurity] = useState('22K');
  const [estimatedWeight, setEstimatedWeight] = useState('15');
  const [estimatedPrice, setEstimatedPrice] = useState('125000');
  const [advancePaid, setAdvancePaid] = useState('25000');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [assignedKarigarId, setAssignedKarigarId] = useState('');
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  const handleImage = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    const estPrice = roundMoney(parseFloat(estimatedPrice) || 0);
    const adv = roundMoney(parseFloat(advancePaid) || 0);
    const id = generateSafeId('ord');
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;

    try {
      await setDoc(doc(db, 'shops', shop.id, 'customOrders', id), {
        id,
        shopId: shop.id,
        orderNumber,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        designRef: designRef.trim(),
        description: description.trim(),
        metalType,
        purity,
        estimatedWeight: roundWeight(parseFloat(estimatedWeight) || 0),
        estimatedPrice: estPrice,
        advancePaid: adv,
        remainingPayment: roundMoney(Math.max(0, estPrice - adv)),
        expectedDeliveryDate,
        assignedKarigarId: kar?.id || '',
        assignedKarigarName: kar?.name || '',
        imageUrl,
        notes: notes.trim(),
        status: 'new',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify({ type: 'success', title: `Custom Order ${orderNumber} created` });
      setFormOpen(false);
      setDescription('');
      setNotes('');
      setImageUrl('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shops/${shop.id}/customOrders/${id}`);
    }
  };

  const updateStatus = async (order: CustomOrder, status: CustomOrder['status']) => {
    if (!shop?.id) return;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'customOrders', order.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      notify({ type: 'success', title: `${order.orderNumber} → ${status.replace('_', ' ')}` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}/customOrders/${order.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">
            Advance Booking &amp; Custom Orders
          </h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Track bespoke jewellery designs, advance deposits, assigned karigars, and production stages.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {shop && (
            <button
              type="button"
              onClick={() =>
                generateBusinessReportPdf(
                  'Custom Orders Register',
                  ['Order #', 'Customer', 'Specification', 'Est. Wt', 'Est. Price', 'Advance', 'Balance', 'Delivery', 'Stage'],
                  customOrders.map((ord) => [
                    ord.orderNumber,
                    `${ord.customerName} (${ord.customerPhone})`,
                    `${ord.description} (${ord.metalType} ${ord.purity})`,
                    `${ord.estimatedWeight.toFixed(3)}g`,
                    formatCurrency(ord.estimatedPrice, shop.currency),
                    formatCurrency(ord.advancePaid, shop.currency),
                    formatCurrency(ord.remainingPayment, shop.currency),
                    ord.expectedDeliveryDate || 'TBD',
                    ord.status.replace(/_/g, ' ').toUpperCase(),
                  ]),
                  shop
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430]" />
              Orders PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Custom Order
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl overflow-hidden">
        {customOrders.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Sparkles className="w-8 h-8 text-[#9E7430] mx-auto" />
            <p className="text-sm font-medium">No custom orders yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] bg-[#FAF8F4] dark:bg-[#1B1917] text-[#6F6A62]">
                  <th className="text-left py-3 px-4">Order #</th>
                  <th className="text-left py-3 px-3">Customer</th>
                  <th className="text-left py-3 px-3">Design &amp; Metal</th>
                  <th className="text-right py-3 px-3">Est. Wt / Price</th>
                  <th className="text-right py-3 px-3">Advance / Bal</th>
                  <th className="text-left py-3 px-3">Delivery &amp; Karigar</th>
                  <th className="text-left py-3 px-3">Stage</th>
                  <th className="text-right py-3 px-4">Slip PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {customOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="py-3 px-4 font-mono font-semibold">{ord.orderNumber}</td>
                    <td className="py-3 px-3">
                      <p className="font-medium">{ord.customerName}</p>
                      <p className="text-[11px] text-[#6F6A62]">{ord.customerPhone}</p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-medium">{ord.description}</p>
                      <p className="text-[11px] text-[#6F6A62]">
                        {ord.metalType} {ord.purity} {ord.designRef ? `· Ref ${ord.designRef}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <p>{ord.estimatedWeight.toFixed(3)}g</p>
                      <p>{formatCurrency(ord.estimatedPrice, shop?.currency)}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <p className="text-emerald-700 dark:text-emerald-400">
                        Adv {formatCurrency(ord.advancePaid, shop?.currency)}
                      </p>
                      <p className="text-amber-700 dark:text-amber-400">
                        Bal {formatCurrency(ord.remainingPayment, shop?.currency)}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-mono">{ord.expectedDeliveryDate || 'TBD'}</p>
                      <p className="text-[11px] text-[#6F6A62]">
                        {ord.assignedKarigarName || 'Unassigned'}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={ord.status}
                        onChange={(e) =>
                          void updateStatus(ord, e.target.value as CustomOrder['status'])
                        }
                        className="px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-[11px]"
                      >
                        {ORDER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st.replace('_', ' ').toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => shop && generateCustomOrderReceiptPdf(ord, shop)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-[#9E7430]" /> PDF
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
              <h2 className="font-display text-2xl font-semibold">Create Custom Order</h2>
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
                  <label className="block font-medium mb-1">Design Reference</label>
                  <input
                    type="text"
                    value={designRef}
                    onChange={(e) => setDesignRef(e.target.value)}
                    placeholder="Catalog #204 / Sketch"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Jewellery Specification *</label>
                <textarea
                  rows={2}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Custom bridal choker with ruby drops..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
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
                  <label className="block font-medium mb-1">Est. Weight (g)</label>
                  <input type="number" step="0.001" value={estimatedWeight} onChange={(e) => setEstimatedWeight(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Estimated Price</label>
                  <input type="number" step="0.01" value={estimatedPrice} onChange={(e) => setEstimatedPrice(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Advance Paid</label>
                  <input type="number" step="0.01" value={advancePaid} onChange={(e) => setAdvancePaid(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Delivery Date</label>
                  <input type="date" value={expectedDeliveryDate} onChange={(e) => setExpectedDeliveryDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Assign Karigar</label>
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
                  <label className="block font-medium mb-1">Reference Image (&le;150KB)</label>
                  <input type="file" accept="image/*" onChange={handleImage} className="block w-full" />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Notes</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Book Custom Order
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
