import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FileText,
  Plus,
  Search,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  formatCurrency,
  formatWeight,
  generateSafeId,
  roundMoney,
  roundWeight,
} from '../lib/math';
import {
  generateBusinessReportPdf,
  generatePurchaseVoucherPdf,
  generateSupplierStatementPdf,
} from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { MetalType, ProductCategory, Purchase, Supplier } from '../types/erp';

const TODAY_ISO = () => new Date().toISOString().slice(0, 10);

export const SuppliersPurchasesView: React.FC = () => {
  const {
    shop,
    user,
    role,
    permissions,
    suppliers,
    purchases,
    products,
    notify,
    logAudit,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'purchases' | 'suppliers'>('purchases');
  const [search, setSearch] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('all');

  // Supplier modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supBusiness, setSupBusiness] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supCategory, setSupCategory] = useState('Gold Bullion & Jewellery');
  const [savingSup, setSavingSup] = useState(false);

  // Purchase / Return / Payment modal
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryType, setEntryType] = useState<'purchase' | 'return' | 'payment'>('purchase');
  const [entrySupplierId, setEntrySupplierId] = useState('');
  const [entryDate, setEntryDate] = useState(TODAY_ISO);
  const [entryNumber, setEntryNumber] = useState('');
  const [productDetails, setProductDetails] = useState('');
  const [metalType, setMetalType] = useState<MetalType>('gold');
  const [purity, setPurity] = useState('22K');
  const [weight, setWeight] = useState('');
  const [purchaseRate, setPurchaseRate] = useState('');
  const [makingCharges, setMakingCharges] = useState('0');
  const [taxAmount, setTaxAmount] = useState('0');
  const [manualTotalCost, setManualTotalCost] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [entryNotes, setEntryNotes] = useState('');
  const [addToInventory, setAddToInventory] = useState(false);
  const [invCategory, setInvCategory] = useState<ProductCategory>('gold');
  const [invSku, setInvSku] = useState('');
  const [invQty, setInvQty] = useState('1');
  const [savingEntry, setSavingEntry] = useState(false);

  // Settle purchase balance modal
  const [settlePurchase, setSettlePurchase] = useState<Purchase | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleNotes, setSettleNotes] = useState('');

  const canWrite =
    role === 'owner' ||
    role === 'manager' ||
    role === 'accountant' ||
    role === 'inventory_manager';
  const canSettle = role === 'owner' || role === 'manager' || role === 'accountant';

  const summary = useMemo(() => {
    const totalPayable = suppliers.reduce(
      (s, sup) => s + (sup.outstandingBalance || 0),
      0
    );
    const totalPurchased = purchases
      .filter((p) => p.entryType === 'purchase')
      .reduce((s, p) => s + p.totalCost, 0);
    const totalReturned = purchases
      .filter((p) => p.entryType === 'return')
      .reduce((s, p) => s + p.totalCost, 0);
    const totalPaidOut = purchases.reduce((s, p) => s + p.amountPaid, 0);
    return {
      totalPayable: roundMoney(totalPayable),
      totalPurchased: roundMoney(totalPurchased),
      totalReturned: roundMoney(totalReturned),
      totalPaidOut: roundMoney(totalPaidOut),
    };
  }, [suppliers, purchases]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.businessName.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        (s.gstin || '').toLowerCase().includes(q)
    );
  }, [suppliers, search]);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (selectedSupplierId !== 'all' && p.supplierId !== selectedSupplierId) {
        return false;
      }
      if (!q) return true;
      return (
        p.purchaseNumber.toLowerCase().includes(q) ||
        p.supplierName.toLowerCase().includes(q) ||
        (p.productDetails || '').toLowerCase().includes(q)
      );
    });
  }, [purchases, selectedSupplierId, search]);

  const computedPurchaseTotal = useMemo(() => {
    if (entryType === 'payment') return roundMoney(Number(amountPaid) || 0);
    if (manualTotalCost.trim() !== '') {
      return roundMoney(Math.max(0, Number(manualTotalCost) || 0));
    }
    const wt = Number(weight) || 0;
    const rt = Number(purchaseRate) || 0;
    const mkg = Number(makingCharges) || 0;
    const tx = Number(taxAmount) || 0;
    return roundMoney(wt * rt + mkg + tx);
  }, [entryType, manualTotalCost, weight, purchaseRate, makingCharges, taxAmount, amountPaid]);

  const openNewSupplier = (sup?: Supplier) => {
    if (sup) {
      setEditingSupplier(sup);
      setSupName(sup.name);
      setSupBusiness(sup.businessName);
      setSupPhone(sup.phone);
      setSupEmail(sup.email || '');
      setSupGstin(sup.gstin || '');
      setSupAddress(sup.address || '');
      setSupCategory(sup.category || '');
    } else {
      setEditingSupplier(null);
      setSupName('');
      setSupBusiness('');
      setSupPhone('');
      setSupEmail('');
      setSupGstin('');
      setSupAddress('');
      setSupCategory('Gold Bullion & Jewellery');
    }
    setSupplierModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user) return;
    if (!supName.trim() || !supBusiness.trim() || supPhone.trim().length < 5) {
      notify({
        type: 'error',
        title: 'Missing required fields',
        description: 'Contact name, business name, and valid phone are required.',
      });
      return;
    }

    setSavingSup(true);
    try {
      if (editingSupplier) {
        await setDoc(
          doc(db, 'shops', shop.id, 'suppliers', editingSupplier.id),
          {
            ...editingSupplier,
            name: supName.trim(),
            businessName: supBusiness.trim(),
            phone: supPhone.trim(),
            email: supEmail.trim(),
            gstin: supGstin.trim().toUpperCase(),
            address: supAddress.trim(),
            category: supCategory.trim(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        await logAudit({
          action: 'update',
          module: 'suppliers',
          entityId: editingSupplier.id,
          summary: `Updated supplier ${supBusiness.trim()}`,
        });
        notify({ type: 'success', title: 'Supplier updated' });
      } else {
        const id = generateSafeId('sup');
        await setDoc(doc(db, 'shops', shop.id, 'suppliers', id), {
          id,
          shopId: shop.id,
          name: supName.trim(),
          businessName: supBusiness.trim(),
          phone: supPhone.trim(),
          email: supEmail.trim(),
          gstin: supGstin.trim().toUpperCase(),
          address: supAddress.trim(),
          category: supCategory.trim(),
          outstandingBalance: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAudit({
          action: 'create',
          module: 'suppliers',
          entityId: id,
          summary: `Added supplier ${supBusiness.trim()}`,
        });
        notify({ type: 'success', title: 'Supplier added' });
      }
      setSupplierModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/suppliers`);
    } finally {
      setSavingSup(false);
    }
  };

  const openNewEntry = (type: 'purchase' | 'return' | 'payment', prefillSupId = '') => {
    setEntryType(type);
    setEntrySupplierId(prefillSupId || suppliers[0]?.id || '');
    setEntryDate(TODAY_ISO());
    const prefix = type === 'purchase' ? 'PUR' : type === 'return' ? 'PRN' : 'PAY';
    setEntryNumber(`${prefix}-${String(purchases.length + 1).padStart(4, '0')}`);
    setProductDetails('');
    setMetalType('gold');
    setPurity('22K');
    setWeight('');
    setPurchaseRate('');
    setMakingCharges('0');
    setTaxAmount('0');
    setManualTotalCost('');
    setAmountPaid('');
    setEntryNotes('');
    setAddToInventory(false);
    setInvCategory('gold');
    setInvSku(`SKU-${Date.now().toString().slice(-6)}`);
    setInvQty('1');
    setEntryModalOpen(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user) return;
    const supplier = suppliers.find((s) => s.id === entrySupplierId);
    if (!supplier) {
      notify({ type: 'error', title: 'Select a supplier first' });
      return;
    }

    const paid = roundMoney(Math.max(0, Number(amountPaid) || 0));
    const total =
      entryType === 'payment' ? paid : roundMoney(Math.max(0, computedPurchaseTotal));

    if (total <= 0) {
      notify({
        type: 'error',
        title: 'Invalid amount',
        description: 'Enter a valid cost or payment amount greater than 0.',
      });
      return;
    }

    setSavingEntry(true);
    try {
      const batch = writeBatch(db);
      const pid = generateSafeId('pur');
      const entryOutstanding =
        entryType === 'purchase' ? roundMoney(Math.max(0, total - paid)) : 0;

      let nextSupplierBalance = supplier.outstandingBalance || 0;
      if (entryType === 'purchase') {
        nextSupplierBalance = roundMoney(nextSupplierBalance + entryOutstanding);
      } else if (entryType === 'return') {
        nextSupplierBalance = roundMoney(Math.max(0, nextSupplierBalance - total));
      } else if (entryType === 'payment') {
        nextSupplierBalance = roundMoney(Math.max(0, nextSupplierBalance - paid));
      }

      batch.set(doc(db, 'shops', shop.id, 'purchases', pid), {
        id: pid,
        shopId: shop.id,
        purchaseNumber: entryNumber.trim() || `PUR-${Date.now()}`,
        purchaseDate: entryDate,
        supplierId: supplier.id,
        supplierName: supplier.businessName,
        entryType,
        productDetails:
          productDetails.trim() ||
          (entryType === 'payment'
            ? 'Supplier Balance Settlement'
            : `${metalType.toUpperCase()} ${purity}`),
        metalType,
        purity,
        weight: roundWeight(Number(weight) || 0),
        purchaseRate: roundMoney(Number(purchaseRate) || 0),
        makingCharges: roundMoney(Number(makingCharges) || 0),
        taxAmount: roundMoney(Number(taxAmount) || 0),
        totalCost: total,
        amountPaid: entryType === 'return' ? 0 : paid,
        outstandingBalance: entryOutstanding,
        notes: entryNotes.trim(),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'shops', shop.id, 'suppliers', supplier.id), {
        outstandingBalance: nextSupplierBalance,
        updatedAt: serverTimestamp(),
      });

      // Optionally add purchased stock directly into Inventory + Stock Movement Ledger
      if (entryType === 'purchase' && addToInventory && permissions.canManageInventory) {
        const cleanSku = (invSku.trim() || `SKU-${Date.now().toString().slice(-6)}`).toUpperCase().slice(0, 64);
        const existingProd = products.find(
          (p) => p.sku.toUpperCase() === cleanSku && p.status !== 'archived'
        );
        const qtyToAdd = Math.max(1, Math.min(1000000, Math.round(Number(invQty) || 1)));
        const wtVal = Math.max(0, Math.min(1000000, roundWeight(Number(weight) || 0)));

        if (existingProd) {
          const nextQty = Math.min(1000000, existingProd.quantity + qtyToAdd);
          batch.update(doc(db, 'shops', shop.id, 'products', existingProd.id), {
            quantity: nextQty,
            status: nextQty <= (existingProd.minStockAlert ?? 1) ? 'low_stock' : 'in_stock',
            updatedAt: serverTimestamp(),
          });
          const movId = generateSafeId('mov');
          batch.set(doc(db, 'shops', shop.id, 'stockMovements', movId), {
            id: movId,
            shopId: shop.id,
            productId: existingProd.id,
            productName: existingProd.name.slice(0, 140),
            movementType: 'purchase',
            quantityDelta: qtyToAdd,
            weightDelta: wtVal,
            referenceId: pid.slice(0, 128),
            notes: `Purchase ${entryNumber} from ${supplier.businessName}`.slice(0, 300),
            actorUid: user.uid,
            createdAt: serverTimestamp(),
          });
        } else {
          const prodId = generateSafeId('prod');
          const prodName = productDetails.trim() || `${purity} ${metalType} Stock`;
          batch.set(doc(db, 'shops', shop.id, 'products', prodId), {
            id: prodId,
            shopId: shop.id,
            name: prodName.slice(0, 140),
            sku: cleanSku,
            barcode: cleanSku,
            category: invCategory,
            metalType,
            purity: (purity || '22K').slice(0, 32),
            unit: 'gram',
            grossWeight: wtVal,
            stoneWeight: 0,
            netWeight: wtVal,
            wastageType: 'percent',
            wastageValue: 0,
            makingChargeType: 'fixed',
            makingCharges: 0,
            stoneCharges: 0,
            purchaseCost: Math.max(0, Math.min(1000000000, total)),
            sellingPrice: 0,
            quantity: qtyToAdd,
            minStockAlert: 1,
            supplierName: supplier.businessName.slice(0, 140),
            purchaseDate: entryDate.slice(0, 32),
            status: qtyToAdd <= 1 ? 'low_stock' : 'in_stock',
            createdBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          const movId = generateSafeId('mov');
          batch.set(doc(db, 'shops', shop.id, 'stockMovements', movId), {
            id: movId,
            shopId: shop.id,
            productId: prodId,
            productName: prodName.slice(0, 140),
            movementType: 'purchase',
            quantityDelta: qtyToAdd,
            weightDelta: wtVal,
            referenceId: pid.slice(0, 128),
            notes: `New inventory via purchase ${entryNumber}`.slice(0, 300),
            actorUid: user.uid,
            createdAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      await logAudit({
        action: entryType,
        module: 'suppliers',
        entityId: pid,
        summary: `${entryType.toUpperCase()} ${entryNumber} with ${supplier.businessName} (${formatCurrency(total, shop.currency)})`,
      });
      notify({
        type: 'success',
        title: `${entryType === 'purchase' ? 'Purchase' : entryType === 'return' ? 'Purchase Return' : 'Supplier Payment'} recorded`,
      });
      setEntryModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/purchases`);
    } finally {
      setSavingEntry(false);
    }
  };

  const handleSettleBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !settlePurchase) return;
    const payAmt = roundMoney(Math.max(0, Number(settleAmount) || 0));
    if (payAmt <= 0 || payAmt > settlePurchase.outstandingBalance) {
      notify({
        type: 'error',
        title: 'Invalid settlement amount',
        description: `Enter an amount up to ${formatCurrency(settlePurchase.outstandingBalance, shop.currency)}.`,
      });
      return;
    }

    const supplier = suppliers.find((s) => s.id === settlePurchase.supplierId);
    const batch = writeBatch(db);
    const nextPaid = roundMoney(settlePurchase.amountPaid + payAmt);
    const nextDue = roundMoney(Math.max(0, settlePurchase.outstandingBalance - payAmt));

    batch.update(doc(db, 'shops', shop.id, 'purchases', settlePurchase.id), {
      amountPaid: nextPaid,
      outstandingBalance: nextDue,
      notes: settleNotes.trim() || settlePurchase.notes || '',
      updatedAt: serverTimestamp(),
    });

    if (supplier) {
      batch.update(doc(db, 'shops', shop.id, 'suppliers', supplier.id), {
        outstandingBalance: roundMoney(Math.max(0, supplier.outstandingBalance - payAmt)),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      await logAudit({
        action: 'payment',
        module: 'suppliers',
        entityId: settlePurchase.id,
        summary: `Settled ${formatCurrency(payAmt, shop.currency)} on ${settlePurchase.purchaseNumber}`,
      });
      notify({ type: 'success', title: 'Supplier payment recorded' });
      setSettlePurchase(null);
      setSettleAmount('');
      setSettleNotes('');
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `shops/${shop.id}/purchases/${settlePurchase.id}`
      );
    }
  };

  const handleDeleteSupplier = async (sup: Supplier) => {
    if (!shop?.id || role !== 'owner') return;
    const linked = purchases.some((p) => p.supplierId === sup.id);
    if (linked) {
      notify({
        type: 'error',
        title: 'Cannot delete supplier with purchase history',
        description: 'Suppliers with recorded bills must remain for accounting integrity.',
      });
      return;
    }
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'suppliers', sup.id));
      await logAudit({
        action: 'delete',
        module: 'suppliers',
        entityId: sup.id,
        summary: `Deleted supplier ${sup.businessName}`,
      });
      notify({ type: 'success', title: 'Supplier removed' });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shops/${shop.id}/suppliers/${sup.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Suppliers &amp; Purchases
          </h1>
          <p className="text-sm text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Bullion vendors, purchase invoices, stock inward sync, returns, and payable statements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {shop && (
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'purchases') {
                  generateBusinessReportPdf(
                    'Supplier Purchases & Ledger Register',
                    ['Ref #', 'Date', 'Supplier', 'Type', 'Details', 'Weight', 'Total Cost', 'Paid', 'Balance'],
                    filteredPurchases.map((p) => [
                      p.purchaseNumber,
                      p.purchaseDate,
                      p.supplierName,
                      p.entryType.toUpperCase(),
                      p.productDetails || '—',
                      p.weight ? formatWeight(p.weight) : '—',
                      formatCurrency(p.totalCost, shop.currency),
                      formatCurrency(p.amountPaid, shop.currency),
                      formatCurrency(p.outstandingBalance, shop.currency),
                    ]),
                    shop
                  );
                } else {
                  generateBusinessReportPdf(
                    'Suppliers Directory & Payables',
                    ['Business Name', 'Contact', 'Phone', 'GSTIN', 'Category', 'Outstanding Balance'],
                    filteredSuppliers.map((s) => [
                      s.businessName,
                      s.name,
                      s.phone,
                      s.gstin || '—',
                      s.category || '—',
                      formatCurrency(s.outstandingBalance, shop.currency),
                    ]),
                    shop
                  );
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-sm font-medium hover:border-[#9E7430] transition cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#9E7430]" />
              {activeTab === 'purchases' ? 'Purchases PDF' : 'Suppliers PDF'}
            </button>
          )}
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => openNewSupplier()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-sm font-medium hover:border-[#9E7430] transition cursor-pointer"
              >
                <Truck className="w-4 h-4 text-[#9E7430]" />
                Add Supplier
              </button>
              <button
                type="button"
                onClick={() => openNewEntry('payment')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-sm font-medium hover:border-[#9E7430] transition cursor-pointer"
              >
                <Wallet className="w-4 h-4 text-emerald-600" />
                Pay Supplier
              </button>
              <button
                type="button"
                onClick={() => openNewEntry('purchase')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium hover:opacity-90 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Record Purchase
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Total Payables</p>
          <p className="font-mono text-xl font-semibold mt-1 tabular-nums text-amber-700 dark:text-amber-400">
            {formatCurrency(summary.totalPayable, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Total Purchases</p>
          <p className="font-mono text-xl font-semibold mt-1 tabular-nums">
            {formatCurrency(summary.totalPurchased, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Total Payments Made</p>
          <p className="font-mono text-xl font-semibold mt-1 tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(summary.totalPaidOut, shop?.currency)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-4">
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">Active Suppliers</p>
          <p className="font-mono text-xl font-semibold mt-1 tabular-nums">
            {suppliers.length}
          </p>
        </div>
      </div>

      {/* Controls & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('purchases')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition ${
              activeTab === 'purchases'
                ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311]'
                : 'text-[#6F6A62] dark:text-[#A49D92]'
            }`}
          >
            Purchase &amp; Ledger Entries ({purchases.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('suppliers')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition ${
              activeTab === 'suppliers'
                ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311]'
                : 'text-[#6F6A62] dark:text-[#A49D92]'
            }`}
          >
            Supplier Directory ({suppliers.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'purchases' && (
            <select
              value={selectedSupplierId}
              onChange={(e) => setSelectedSupplierId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs"
            >
              <option value="all">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.businessName}
                </option>
              ))}
            </select>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#8A8378]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, vendor, GSTIN..."
              className="pl-8 pr-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs w-60"
            />
          </div>
        </div>
      </div>

      {/* Purchases Table */}
      {activeTab === 'purchases' ? (
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] overflow-hidden">
          {filteredPurchases.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <FileText className="w-8 h-8 text-[#9E7430] mx-auto" />
              <p className="text-sm font-medium">No purchase entries recorded yet</p>
              <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                Add a bullion or jewellery supplier first, then log purchase bills, returns, or payments.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F4] dark:bg-[#1E1C19] border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62] dark:text-[#A49D92]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Ref # &amp; Date</th>
                    <th className="px-4 py-3 font-medium">Supplier</th>
                    <th className="px-4 py-3 font-medium">Type &amp; Details</th>
                    <th className="px-4 py-3 font-medium text-right">Weight</th>
                    <th className="px-4 py-3 font-medium text-right">Total Cost</th>
                    <th className="px-4 py-3 font-medium text-right">Paid</th>
                    <th className="px-4 py-3 font-medium text-right">Balance</th>
                    <th className="px-4 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                  {filteredPurchases.map((p) => (
                    <tr key={p.id} className="hover:bg-[#FAF8F4]/60 dark:hover:bg-[#1E1C19]/50">
                      <td className="px-4 py-3">
                        <p className="font-mono font-medium">{p.purchaseNumber}</p>
                        <p className="text-[11px] text-[#8A8378]">{p.purchaseDate}</p>
                      </td>
                      <td className="px-4 py-3 font-medium">{p.supplierName}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 font-medium capitalize">
                          {p.entryType === 'purchase' ? (
                            <ArrowDownLeft className="w-3 h-3 text-[#9E7430]" />
                          ) : (
                            <ArrowUpRight className="w-3 h-3 text-emerald-600" />
                          )}
                          {p.entryType}
                        </span>
                        <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92] truncate max-w-[220px]">
                          {p.productDetails}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {p.weight ? formatWeight(p.weight) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                        {formatCurrency(p.totalCost, shop?.currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(p.amountPaid, shop?.currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {formatCurrency(p.outstandingBalance, shop?.currency)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {p.outstandingBalance > 0 && canSettle ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSettlePurchase(p);
                                setSettleAmount(String(p.outstandingBalance));
                                setSettleNotes('');
                              }}
                              className="text-xs font-medium text-[#9E7430] dark:text-[#CFA75E] hover:underline cursor-pointer"
                            >
                              Settle Due
                            </button>
                          ) : (
                            <span className="text-[#8A8378]">Settled</span>
                          )}
                          {shop && (
                            <button
                              type="button"
                              onClick={() => generatePurchaseVoucherPdf(p, shop)}
                              title="Download Purchase Voucher PDF"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                            >
                              <Download className="w-3 h-3 text-[#9E7430]" /> PDF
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
      ) : (
        /* Supplier Directory */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredSuppliers.length === 0 ? (
            <div className="col-span-full rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-10 text-center">
              <p className="text-sm font-medium">No suppliers found</p>
              <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
                Add bullion wholesalers, diamond merchants, or karigar material vendors.
              </p>
            </div>
          ) : (
            filteredSuppliers.map((sup) => {
              const supPurchases = purchases.filter((p) => p.supplierId === sup.id);
              return (
                <div
                  key={sup.id}
                  className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-base">{sup.businessName}</h3>
                        <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                          {sup.name} · {sup.phone}
                        </p>
                      </div>
                      {role === 'owner' && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteSupplier(sup)}
                          title="Delete supplier"
                          className="p-1.5 text-[#8A8378] hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="mt-3 text-xs text-[#6F6A62] dark:text-[#A49D92] space-y-1">
                      {sup.category && <p>Category: {sup.category}</p>}
                      {sup.gstin && <p className="font-mono">GSTIN: {sup.gstin}</p>}
                      {sup.address && <p className="truncate">{sup.address}</p>}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E7E1D6] dark:border-[#2A2722] space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6F6A62] dark:text-[#A49D92]">Payable Balance</span>
                      <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                        {formatCurrency(sup.outstandingBalance, shop?.currency)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() => openNewEntry('purchase', sup.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
                          >
                            + Purchase
                          </button>
                          <button
                            type="button"
                            onClick={() => openNewEntry('return', sup.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] text-xs cursor-pointer"
                          >
                            Return
                          </button>
                          <button
                            type="button"
                            onClick={() => openNewSupplier(sup)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] text-xs cursor-pointer"
                          >
                            Edit
                          </button>
                        </>
                      )}
                      {shop && (
                        <button
                          type="button"
                          onClick={() =>
                            generateSupplierStatementPdf(sup, supPurchases, shop)
                          }
                          className="ml-auto inline-flex items-center gap-1 text-xs text-[#9E7430] dark:text-[#CFA75E] hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          PDF
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Supplier Add/Edit Modal */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">
                {editingSupplier ? 'Edit Supplier' : 'Add New Supplier'}
              </h2>
              <button
                type="button"
                onClick={() => setSupplierModalOpen(false)}
                className="p-1 text-[#8A8378] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSupplier} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Business / Firm Name *</label>
                  <input
                    required
                    value={supBusiness}
                    onChange={(e) => setSupBusiness(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Contact Person *</label>
                  <input
                    required
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Phone Number *</label>
                  <input
                    required
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">GSTIN</label>
                  <input
                    value={supGstin}
                    onChange={(e) => setSupGstin(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Email</label>
                  <input
                    type="email"
                    value={supEmail}
                    onChange={(e) => setSupEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Supply Category</label>
                  <input
                    value={supCategory}
                    onChange={(e) => setSupCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Address</label>
                <input
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSupplierModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSup}
                  className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  {savingSup ? 'Saving...' : 'Save Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Purchase / Return / Payment Modal */}
      {entryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-4 my-8">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">
                {entryType === 'purchase'
                  ? 'Record Supplier Purchase'
                  : entryType === 'return'
                    ? 'Record Purchase Return'
                    : 'Record Supplier Payment'}
              </h2>
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                className="p-1 text-[#8A8378] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="space-y-4 text-xs">
              <div className="flex gap-2">
                {(['purchase', 'return', 'payment'] as const).map((tKey) => (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => setEntryType(tKey)}
                    className={`px-3 py-1.5 rounded-lg capitalize font-medium cursor-pointer border ${
                      entryType === tKey
                        ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311] border-transparent'
                        : 'border-[#E7E1D6] dark:border-[#2A2722]'
                    }`}
                  >
                    {tKey}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Supplier *</label>
                  <select
                    required
                    value={entrySupplierId}
                    onChange={(e) => setEntrySupplierId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                  >
                    <option value="">Select supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.businessName} (Due: {formatCurrency(s.outstandingBalance, shop?.currency)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Ref / Bill No *</label>
                  <input
                    required
                    value={entryNumber}
                    onChange={(e) => setEntryNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                </div>
              </div>

              {entryType !== 'payment' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-1">
                      <label className="block font-medium mb-1">Metal</label>
                      <select
                        value={metalType}
                        onChange={(e) => setMetalType(e.target.value as MetalType)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                      >
                        <option value="gold">Gold</option>
                        <option value="silver">Silver</option>
                        <option value="platinum">Platinum</option>
                        <option value="mixed">Diamond / Mixed</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Purity</label>
                      <input
                        value={purity}
                        onChange={(e) => setPurity(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Details / Lot Description</label>
                      <input
                        value={productDetails}
                        onChange={(e) => setProductDetails(e.target.value)}
                        placeholder="e.g., 22K Kundan Choker Lot"
                        className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-medium mb-1">Weight (g)</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        value={weight}
                        onChange={(e) => setWeight(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Rate / g</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={purchaseRate}
                        onChange={(e) => setPurchaseRate(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Making Charges</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={makingCharges}
                        onChange={(e) => setMakingCharges(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">GST / Tax</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={taxAmount}
                        onChange={(e) => setTaxAmount(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {entryType !== 'payment' && (
                  <div>
                    <label className="block font-medium mb-1">
                      Total Cost Override (Computed: {formatCurrency(computedPurchaseTotal, shop?.currency)})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={manualTotalCost}
                      onChange={(e) => setManualTotalCost(e.target.value)}
                      placeholder="Leave blank to use weight × rate + charges"
                      className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                    />
                  </div>
                )}
                {entryType !== 'return' && (
                  <div>
                    <label className="block font-medium mb-1">
                      {entryType === 'payment' ? 'Payment Amount *' : 'Amount Paid Now'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required={entryType === 'payment'}
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                    />
                  </div>
                )}
              </div>

              {entryType === 'purchase' && permissions.canManageInventory && (
                <div className="rounded-xl border border-[#E7E1D6] dark:border-[#2A2722] p-3 space-y-3 bg-[#FAF8F4] dark:bg-[#1E1C19]">
                  <label className="flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addToInventory}
                      onChange={(e) => setAddToInventory(e.target.checked)}
                    />
                    Also create or increment Inventory item &amp; Stock Movement automatically
                  </label>
                  {addToInventory && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block mb-1">Category</label>
                        <select
                          value={invCategory}
                          onChange={(e) => setInvCategory(e.target.value as ProductCategory)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                        >
                          <option value="gold">Gold</option>
                          <option value="silver">Silver</option>
                          <option value="diamond">Diamond</option>
                          <option value="platinum">Platinum</option>
                          <option value="gemstone">Gemstone</option>
                          <option value="coins_bars">Coins &amp; Bars</option>
                          <option value="custom">Custom</option>
                        </select>
                      </div>
                      <div>
                        <label className="block mb-1">SKU (matches existing or new)</label>
                        <input
                          value={invSku}
                          onChange={(e) => setInvSku(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] font-mono"
                        />
                      </div>
                      <div>
                        <label className="block mb-1">Qty</label>
                        <input
                          type="number"
                          min="1"
                          value={invQty}
                          onChange={(e) => setInvQty(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-medium mb-1">Notes</label>
                <input
                  value={entryNotes}
                  onChange={(e) => setEntryNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEntryModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEntry}
                  className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  {savingEntry ? 'Recording...' : 'Confirm & Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Settle Due Modal */}
      {settlePurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                Settle {settlePurchase.purchaseNumber}
              </h2>
              <button
                type="button"
                onClick={() => setSettlePurchase(null)}
                className="p-1 text-[#8A8378] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
              Supplier: {settlePurchase.supplierName} · Pending:{' '}
              <span className="font-mono font-semibold">
                {formatCurrency(settlePurchase.outstandingBalance, shop?.currency)}
              </span>
            </p>
            <form onSubmit={handleSettleBalance} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Payment Amount *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={settlePurchase.outstandingBalance}
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Payment Reference / Notes</label>
                <input
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  placeholder="NEFT / RTGS / Cheque Ref"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettlePurchase(null)}
                  className="px-4 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  Record Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
