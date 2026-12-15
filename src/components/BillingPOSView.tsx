import React, { useMemo, useState } from 'react';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Barcode,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  validateCustomerDoc,
  validateCustomerLedgerDoc,
  validateInvoiceDoc,
  validateOldGoldExchangeDoc,
  validateProductDoc,
  validateShopDoc,
  validateStockMovementDoc,
} from '../lib/ruleDiagnostics';
import QRCode from 'qrcode';
import {
  applyRoundOff,
  calculateInvoiceLineItem,
  formatCurrency,
  generateSafeId,
  numberToWordsINR,
  resolveRateForProduct,
  roundMoney,
  roundWeight,
} from '../lib/math';
import { generateBusinessReportPdf, generateInvoicePdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type {
  Invoice,
  InvoiceLineItem,
  InvoiceTemplateStyle,
  Product,
} from '../types/erp';

interface CartRow {
  product: Product;
  quantity: number;
  appliedRatePerGram: number;
  wastageType: 'percent' | 'gram';
  wastageValue: number;
  makingChargeType: 'per_gram' | 'fixed' | 'percent';
  makingRate: number;
  stoneCharges: number;
}

export const BillingPOSView: React.FC = () => {
  const {
    shop,
    user,
    userProfile,
    permissions,
    isOnline,
    products,
    customers,
    invoices,
    oldGoldExchanges,
    notify,
    logAudit,
    queueOfflineDraft,
  } = useApp();

  const [tab, setTab] = useState<'pos' | 'history'>('pos');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');

  const [cart, setCart] = useState<CartRow[]>([]);
  const [docType, setDocType] = useState<'invoice' | 'quotation'>('invoice');
  const [isInterstate, setIsInterstate] = useState(
    shop?.pricingFormula?.interstateIgstDefault ?? false
  );
  const [discountAmount, setDiscountAmount] = useState('0');
  const [selectedExchangeId, setSelectedExchangeId] = useState('');
  const [advanceToAdjust, setAdvanceToAdjust] = useState('0');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [cashSplit, setCashSplit] = useState('');
  const [upiSplit, setUpiSplit] = useState('');
  const [cardSplit, setCardSplit] = useState('');
  const [bankSplit, setBankSplit] = useState('');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // History & Preview
  const [historySearch, setHistorySearch] = useState('');
  const [autoDownloadPdf, setAutoDownloadPdf] = useState(true);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewQrUrl, setPreviewQrUrl] = useState<string>('');
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [previewViewMode, setPreviewViewMode] = useState<'sheet' | 'pdf'>('sheet');
  const [previewTemplate, setPreviewTemplate] = useState<InvoiceTemplateStyle>(
    shop?.branding?.invoiceTemplate || 'classic_luxury'
  );
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<Invoice | null>(null);
  const [collectPaymentAmt, setCollectPaymentAmt] = useState('');
  const [collectPaymentMode, setCollectPaymentMode] = useState('UPI');
  const [cancelModalInvoice, setCancelModalInvoice] = useState<Invoice | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const availableExchanges = useMemo(
    () =>
      oldGoldExchanges.filter(
        (ex) =>
          ex.status === 'recorded' &&
          (!selectedCustomerId || ex.customerId === selectedCustomerId)
      ),
    [oldGoldExchanges, selectedCustomerId]
  );

  const selectedExchange = useMemo(
    () => availableExchanges.find((ex) => ex.id === selectedExchangeId) || null,
    [availableExchanges, selectedExchangeId]
  );

  const availableProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return products.filter(
      (p) =>
        p.status !== 'archived' &&
        p.quantity > 0 &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q))
    );
  }, [products, productQuery]);

  const addToCart = (product: Product) => {
    if (!shop) return;
    const rate = resolveRateForProduct(product, shop.activeRates);
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.product.id === product.id);
      if (idx >= 0) {
        if (prev[idx].quantity >= product.quantity) {
          notify({
            type: 'error',
            title: 'Insufficient stock',
            description: `Only ${product.quantity} available for ${product.name}.`,
          });
          return prev;
        }
        return prev.map((r, i) =>
          i === idx ? { ...r, quantity: r.quantity + 1 } : r
        );
      }
      return [
        ...prev,
        {
          product,
          quantity: 1,
          appliedRatePerGram: rate,
          wastageType: product.wastageType || 'percent',
          wastageValue: product.wastageValue ?? 0,
          makingChargeType: product.makingChargeType || 'per_gram',
          makingRate: product.makingCharges ?? 0,
          stoneCharges: product.stoneCharges ?? 0,
        },
      ];
    });
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = barcodeInput.trim().toLowerCase();
    if (!code) return;
    const found = products.find(
      (p) =>
        p.status !== 'archived' &&
        p.quantity > 0 &&
        (p.barcode.toLowerCase() === code || p.sku.toLowerCase() === code)
    );
    if (found) {
      addToCart(found);
      setBarcodeInput('');
    } else {
      notify({
        type: 'error',
        title: 'Barcode / SKU not found in active stock',
      });
    }
  };

  const gstRateTotal = useMemo(() => {
    if (!shop?.gstEnabled) return 0;
    return isInterstate
      ? Number(shop.igstRate) || 0
      : roundMoney((Number(shop.cgstRate) || 0) + (Number(shop.sgstRate) || 0));
  }, [shop, isInterstate]);

  const calculatedLines: InvoiceLineItem[] = useMemo(() => {
    if (!shop) return [];
    return cart.map((row) =>
      calculateInvoiceLineItem({
        product: row.product,
        quantity: row.quantity,
        appliedRatePerGram: row.appliedRatePerGram,
        gstRatePercent: gstRateTotal,
        formula: shop.pricingFormula,
        wastageTypeOverride: row.wastageType,
        wastageValueOverride: row.wastageValue,
        makingTypeOverride: row.makingChargeType,
        makingRateOverride: row.makingRate,
        stoneChargesOverride: row.stoneCharges,
      })
    );
  }, [cart, shop, gstRateTotal]);

  const billSummary = useMemo(() => {
    const subtotalBeforeDiscount = roundMoney(
      calculatedLines.reduce((s, it) => s + it.taxableValue, 0)
    );
    const requestedDiscount = Math.max(0, roundMoney(parseFloat(discountAmount) || 0));
    const maxPercent = shop?.pricingFormula?.maxSalespersonDiscountPercent ?? 5;
    const maxAllowed =
      permissions.canApplyDiscount
        ? subtotalBeforeDiscount
        : roundMoney((subtotalBeforeDiscount * maxPercent) / 100);
    const discount = Math.min(requestedDiscount, maxAllowed);

    const taxableValue = roundMoney(Math.max(0, subtotalBeforeDiscount - discount));
    const totalTax = roundMoney((taxableValue * gstRateTotal) / 100);
    const cgst = !shop?.gstEnabled || isInterstate ? 0 : roundMoney(totalTax / 2);
    const sgst = !shop?.gstEnabled || isInterstate ? 0 : roundMoney(totalTax - cgst);
    const igst = !shop?.gstEnabled || !isInterstate ? 0 : totalTax;

    const rawTotal = roundMoney(taxableValue + totalTax);
    const { roundedTotal, roundOffDelta } = applyRoundOff(
      rawTotal,
      shop?.pricingFormula?.roundOffMode || 'nearest_1'
    );

    const oldGoldCredit = selectedExchange ? roundMoney(Number(selectedExchange.totalValue) || 0) : 0;
    const maxAdv = selectedCustomer ? Math.max(0, Number(selectedCustomer.advanceBalance) || 0) : 0;
    const advanceAdjusted = Math.min(
      maxAdv,
      Math.max(0, roundMoney(parseFloat(advanceToAdjust) || 0))
    );

    const netPayable = roundMoney(
      Math.max(0, roundedTotal - oldGoldCredit - advanceAdjusted)
    );

    let paid = 0;
    if (paymentMode === 'Mixed') {
      paid = roundMoney(
        Math.max(0, parseFloat(cashSplit) || 0) +
          Math.max(0, parseFloat(upiSplit) || 0) +
          Math.max(0, parseFloat(cardSplit) || 0) +
          Math.max(0, parseFloat(bankSplit) || 0)
      );
    } else if (paymentMode === 'Customer Credit') {
      paid = 0;
    } else {
      paid =
        amountPaidInput === ''
          ? netPayable
          : Math.max(0, roundMoney(parseFloat(amountPaidInput) || 0));
    }
    const cappedPaid = Math.min(netPayable, paid);
    const balanceDue = roundMoney(Math.max(0, netPayable - cappedPaid));

    return {
      subtotal: subtotalBeforeDiscount,
      discount,
      taxableValue,
      cgst,
      sgst,
      igst,
      totalTax,
      roundOff: roundOffDelta,
      oldGoldCredit,
      advanceAdjusted,
      grandTotal: roundedTotal,
      netPayable,
      amountPaid: cappedPaid,
      balanceDue,
    };
  }, [
    calculatedLines,
    discountAmount,
    shop,
    permissions.canApplyDiscount,
    gstRateTotal,
    isInterstate,
    selectedExchange,
    selectedCustomer,
    advanceToAdjust,
    paymentMode,
    cashSplit,
    upiSplit,
    cardSplit,
    bankSplit,
    amountPaidInput,
  ]);

  const handleQuickCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user) return;
    if (!newCustName.trim() || newCustPhone.trim().length < 5) {
      notify({
        type: 'error',
        title: 'Valid name & phone required',
        description: 'Phone number must be at least 5 characters.',
      });
      return;
    }
    const cid = generateSafeId('cust');
    try {
      await runTransaction(db, async (tx) => {
        tx.set(doc(db, 'shops', shop.id, 'customers', cid), {
          id: cid,
          shopId: shop.id,
          name: newCustName.trim().slice(0, 120),
          phone: newCustPhone.trim().slice(0, 30),
          address: newCustAddress.trim().slice(0, 300),
          totalSpending: 0,
          outstandingAmount: 0,
          advanceBalance: 0,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      setSelectedCustomerId(cid);
      setQuickCustOpen(false);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustAddress('');
      notify({ type: 'success', title: 'Customer created and selected' });
    } catch (err) {
      console.error('Quick customer error:', err);
      notify({
        type: 'error',
        title: 'Could not save customer',
        description: err instanceof Error ? err.message : 'Check permissions or connection.',
      });
    }
  };

  const handleFinalizeBill = async () => {
    if (!shop?.id || !user) return;
    if (cart.length === 0) {
      notify({ type: 'error', title: 'Add at least one jewellery item to the bill' });
      return;
    }
    if (cart.length > 100) {
      notify({ type: 'error', title: 'Maximum 100 items allowed per invoice' });
      return;
    }
    if (!selectedCustomer) {
      notify({ type: 'error', title: 'Select or create a customer first' });
      return;
    }

    // Offline quotation draft fallback
    if (!isOnline) {
      if (docType === 'quotation') {
        queueOfflineDraft('quotation', {
          invoiceNumber: `${shop.invoicePrefix}-EST-OFFLINE-${Date.now().toString().slice(-4)}`.slice(0, 48),
          docType: 'quotation',
          invoiceDate: new Date().toISOString().slice(0, 10),
          customerId: selectedCustomer.id,
          customerName: selectedCustomer.name.slice(0, 120),
          customerPhone: (selectedCustomer.phone || '').slice(0, 30),
          items: calculatedLines,
          subtotal: Math.max(0, billSummary.subtotal),
          discount: Math.max(0, billSummary.discount),
          taxableValue: Math.max(0, billSummary.taxableValue),
          cgst: Math.max(0, billSummary.cgst),
          sgst: Math.max(0, billSummary.sgst),
          igst: Math.max(0, billSummary.igst),
          totalTax: Math.max(0, billSummary.totalTax),
          roundOff: Math.max(-100, Math.min(100, billSummary.roundOff)),
          oldGoldCredit: 0,
          advanceAdjusted: 0,
          grandTotal: Math.max(0, billSummary.grandTotal),
          amountPaid: 0,
          balanceDue: Math.max(0, billSummary.grandTotal),
          paymentMode: 'Quotation',
          notes: invoiceNotes.trim().slice(0, 400),
          status: 'quotation',
        });
        setCart([]);
        return;
      }
      notify({
        type: 'error',
        title: 'Active connection required for finalized tax invoices',
        description: 'Switch to Quotation/Estimate to save an offline draft, or reconnect to deduct stock safely.',
      });
      return;
    }

    setSubmitting(true);
    const activeUser = auth.currentUser ?? user;
    const invId = generateSafeId('inv');
    const todayIso = new Date().toISOString().slice(0, 10);
    const actorName = (userProfile?.displayName || activeUser.displayName || activeUser.email || 'Staff').slice(0, 160);

    const clampMoney = (val: number) =>
      Math.min(10000000000, Math.max(0, Number.isFinite(val) ? roundMoney(val) : 0));

    let diagStep = 'token_check';
    let lastDiagPayloads: {
      invDoc?: Record<string, unknown>;
      shopPatch?: Record<string, unknown>;
      prodPatches?: Array<{ id: string; patch: Record<string, unknown> }>;
      movPayloads?: Array<Record<string, unknown>>;
      custPatch?: Record<string, unknown>;
      ledgerPayloads?: Array<Record<string, unknown>>;
      exchangePatch?: { id: string; patch: Record<string, unknown> };
    } = {};

    const executeTx = async () => {
      const safeLines: InvoiceLineItem[] = calculatedLines.map((line) => ({
        ...line,
        productName: (line.productName || 'Jewellery Item').slice(0, 200),
        sku: (line.sku || 'SKU').slice(0, 80),
        huid: (line.huid || '').slice(0, 48),
        purity: (line.purity || '22K').slice(0, 48),
        quantity: Math.max(1, Math.round(Number(line.quantity) || 1)),
        grossWeight: Math.max(0, roundWeight(Number(line.grossWeight) || 0)),
        stoneWeight: Math.max(0, roundWeight(Number(line.stoneWeight) || 0)),
        netWeight: Math.max(0, roundWeight(Number(line.netWeight) || 0)),
        appliedRatePerGram: clampMoney(Number(line.appliedRatePerGram) || 0),
        wastageValue: Math.max(0, roundWeight(Number(line.wastageValue) || 0)),
        wastageAmount: clampMoney(Number(line.wastageAmount) || 0),
        makingRate: clampMoney(Number(line.makingRate) || 0),
        makingAmount: clampMoney(Number(line.makingAmount) || 0),
        stoneCharges: clampMoney(Number(line.stoneCharges) || 0),
        metalValue: clampMoney(Number(line.metalValue) || 0),
        taxableValue: clampMoney(Number(line.taxableValue) || 0),
        gstRate: clampMoney(Number(line.gstRate) || 0),
        gstAmount: clampMoney(Number(line.gstAmount) || 0),
        lineTotal: clampMoney(Number(line.lineTotal) || 0),
        purchaseCostEstimate: clampMoney(Number(line.purchaseCostEstimate) || 0),
      }));
      const safeCustomerName = (selectedCustomer.name.trim() || 'Customer').slice(0, 160);

      let createdInvoiceObj: Invoice | null = null;

      await runTransaction(db, async (tx) => {
        const shopRef = doc(db, 'shops', shop.id);
        const custRef = doc(db, 'shops', shop.id, 'customers', selectedCustomer.id);
        const exchangeRef =
          docType === 'invoice' && selectedExchange
            ? doc(db, 'shops', shop.id, 'oldGoldExchanges', selectedExchange.id)
            : null;

        // Perform all transaction reads before any writes
        diagStep = 'tx_reads';
        const [shopSnap, custSnap, exchangeSnap, ...prodSnaps] = await Promise.all([
          tx.get(shopRef),
          tx.get(custRef),
          exchangeRef ? tx.get(exchangeRef) : Promise.resolve(null),
          ...cart.map((row) => tx.get(doc(db, 'shops', shop.id, 'products', row.product.id))),
        ]);
        diagStep = 'tx_writes';

        if (!shopSnap.exists()) throw new Error('Shop record missing');
        if (!custSnap.exists()) throw new Error('Customer record missing');

        const rawSeq = shopSnap.data().nextInvoiceSeq;
        const seq =
          typeof rawSeq === 'number' && Number.isInteger(rawSeq) && rawSeq >= 1 ? rawSeq : 1;
        const prefix = (shop.invoicePrefix || 'INV').slice(0, 24);
        const invoiceNumber = (
          docType === 'quotation'
            ? `${prefix}-QT-${String(seq).padStart(4, '0')}`
            : `${prefix}-${String(seq).padStart(4, '0')}`
        ).slice(0, 64);

        if (docType === 'invoice') {
          prodSnaps.forEach((pSnap, i) => {
            if (!pSnap.exists()) {
              throw new Error(`Product ${cart[i].product.name} no longer exists.`);
            }
            const qtyNeeded = Math.max(1, Math.round(cart[i].quantity));
            const currentQty = Math.round(Number(pSnap.data().quantity) || 0);
            if (currentQty < qtyNeeded) {
              throw new Error(
                `Insufficient stock for ${cart[i].product.name}: ${currentQty} left.`
              );
            }
          });

          if (exchangeRef && (!exchangeSnap || !exchangeSnap.exists() || exchangeSnap.data()?.status !== 'recorded')) {
            throw new Error('Selected old gold exchange record is no longer available.');
          }
        }

        const custData = custSnap.data();

        const status: Invoice['status'] =
          docType === 'quotation'
            ? 'quotation'
            : billSummary.balanceDue === 0
              ? 'paid'
              : billSummary.amountPaid > 0
                ? 'partial'
                : 'unpaid';

        const paymentBreakdown =
          paymentMode === 'Mixed'
            ? {
                Cash: clampMoney(parseFloat(cashSplit) || 0),
                UPI: clampMoney(parseFloat(upiSplit) || 0),
                Card: clampMoney(parseFloat(cardSplit) || 0),
                Bank: clampMoney(parseFloat(bankSplit) || 0),
              }
            : { [(paymentMode || 'Cash').slice(0, 40)]: clampMoney(billSummary.amountPaid) };

        const invPayload: Invoice = {
          id: invId,
          shopId: shop.id,
          invoiceNumber,
          docType,
          invoiceDate: todayIso,
          dueDate: billSummary.balanceDue > 0 ? todayIso : '',
          customerId: selectedCustomer.id,
          customerName: safeCustomerName,
          customerPhone: (selectedCustomer.phone || '').slice(0, 40),
          customerAddress: (selectedCustomer.address || '').slice(0, 500),
          customerGstin: (selectedCustomer.gstin || '').slice(0, 32),
          items: safeLines,
          subtotal: clampMoney(billSummary.subtotal),
          discount: clampMoney(billSummary.discount),
          taxableValue: clampMoney(billSummary.taxableValue),
          cgst: clampMoney(billSummary.cgst),
          sgst: clampMoney(billSummary.sgst),
          igst: clampMoney(billSummary.igst),
          totalTax: clampMoney(billSummary.totalTax),
          roundOff: Math.max(-10000, Math.min(10000, Number.isFinite(billSummary.roundOff) ? billSummary.roundOff : 0)),
          oldGoldCredit: clampMoney(billSummary.oldGoldCredit),
          advanceAdjusted: clampMoney(billSummary.advanceAdjusted),
          grandTotal: clampMoney(billSummary.grandTotal),
          amountPaid: clampMoney(billSummary.amountPaid),
          balanceDue: clampMoney(billSummary.balanceDue),
          paymentMode: (paymentMode || 'Cash').slice(0, 60),
          paymentBreakdown,
          oldGoldExchangeId: (selectedExchange ? selectedExchange.id : '').slice(0, 128),
          notes: invoiceNotes.trim().slice(0, 1000),
          status,
          createdBy: activeUser.uid,
          createdByName: actorName,
        };

        const invDoc = {
          ...invPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        const shopPatch = {
          nextInvoiceSeq: seq + 1,
          updatedAt: serverTimestamp(),
        };

        const prodPatches: Array<{ id: string; patch: Record<string, unknown> }> = [];
        const movPayloads: Array<Record<string, unknown>> = [];
        const ledgerPayloads: Array<Record<string, unknown>> = [];
        let custPatch: Record<string, unknown> | undefined;
        let exchangePatch: { id: string; patch: Record<string, unknown> } | undefined;

        // Writes
        tx.set(doc(db, 'shops', shop.id, 'invoices', invId), invDoc);
        tx.update(shopRef, shopPatch);

        if (docType === 'invoice') {
          prodSnaps.forEach((pSnap, i) => {
            const pData = pSnap.data()!;
            const qtySold = Math.max(1, Math.round(cart[i].quantity));
            const nextQty = Math.min(1000000, Math.max(0, Math.round((Number(pData.quantity) || 0) - qtySold)));
            const minAlert = Math.max(0, Math.round(Number(pData.minStockAlert) || 1));
            const nextStatus =
              nextQty === 0 ? 'sold' : nextQty <= minAlert ? 'low_stock' : 'in_stock';
            const pPatch = {
              quantity: nextQty,
              status: nextStatus,
              updatedAt: serverTimestamp(),
            };
            prodPatches.push({ id: cart[i].product.id, patch: pPatch });
            tx.update(doc(db, 'shops', shop.id, 'products', cart[i].product.id), pPatch);

            const movId = generateSafeId('mov');
            const weightDelta = Math.max(
              -1000000,
              Math.min(1000000, roundWeight(-qtySold * Math.max(0, Number(cart[i].product.netWeight) || 0)))
            );
            const movDoc = {
              id: movId,
              shopId: shop.id,
              productId: cart[i].product.id,
              productName: cart[i].product.name.slice(0, 200),
              movementType: 'sale',
              quantityDelta: -qtySold,
              weightDelta,
              referenceId: invoiceNumber.slice(0, 128),
              notes: `Sold on ${invoiceNumber}`.slice(0, 500),
              actorUid: activeUser.uid,
              createdAt: serverTimestamp(),
            };
            movPayloads.push(movDoc);
            tx.set(doc(db, 'shops', shop.id, 'stockMovements', movId), movDoc);
          });

          // Customer balances & ledger
          custPatch = {
            totalSpending: clampMoney((Number(custData.totalSpending) || 0) + clampMoney(billSummary.grandTotal)),
            outstandingAmount: clampMoney((Number(custData.outstandingAmount) || 0) + clampMoney(billSummary.balanceDue)),
            advanceBalance: clampMoney((Number(custData.advanceBalance) || 0) - clampMoney(billSummary.advanceAdjusted)),
            updatedAt: serverTimestamp(),
          };
          tx.update(custRef, custPatch);

          const debitId = generateSafeId('led');
          const debitDoc = {
            id: debitId,
            shopId: shop.id,
            customerId: selectedCustomer.id,
            customerName: safeCustomerName,
            entryType: 'debit',
            amount: clampMoney(billSummary.grandTotal),
            paymentMode: (paymentMode || 'Cash').slice(0, 60),
            referenceNo: invoiceNumber.slice(0, 100),
            notes: `Invoice ${invoiceNumber}`.slice(0, 500),
            actorUid: activeUser.uid,
            createdAt: serverTimestamp(),
          };
          ledgerPayloads.push(debitDoc);
          tx.set(doc(db, 'shops', shop.id, 'customerLedger', debitId), debitDoc);

          if (billSummary.amountPaid > 0) {
            const payId = generateSafeId('led');
            const payDoc = {
              id: payId,
              shopId: shop.id,
              customerId: selectedCustomer.id,
              customerName: safeCustomerName,
              entryType: 'payment',
              amount: clampMoney(billSummary.amountPaid),
              paymentMode: (paymentMode || 'Cash').slice(0, 60),
              referenceNo: invoiceNumber.slice(0, 100),
              notes: `Payment on ${invoiceNumber}`.slice(0, 500),
              actorUid: activeUser.uid,
              createdAt: serverTimestamp(),
            };
            ledgerPayloads.push(payDoc);
            tx.set(doc(db, 'shops', shop.id, 'customerLedger', payId), payDoc);
          }

          if (exchangeRef && selectedExchange) {
            const exPatch = {
              linkedInvoiceId: invId,
              status: 'adjusted_in_bill',
              updatedAt: serverTimestamp(),
            };
            exchangePatch = { id: selectedExchange.id, patch: exPatch };
            tx.update(exchangeRef, exPatch);
          }
        }

        lastDiagPayloads = {
          invDoc,
          shopPatch,
          prodPatches,
          movPayloads,
          custPatch,
          ledgerPayloads,
          exchangePatch,
        };
        createdInvoiceObj = invPayload;
        diagStep = 'tx_commit';
      });

      return createdInvoiceObj;
    };

    try {
      diagStep = 'token_check';
      let tokenResult = await activeUser.getIdTokenResult();
      if (!tokenResult.claims.email_verified) {
        await activeUser.reload();
        await activeUser.getIdToken(true);
        tokenResult = await activeUser.getIdTokenResult();
      }
      if (!tokenResult.claims.email_verified) {
        throw new Error('Your email address is not verified yet. Please verify your email and click Refresh.');
      }

      let createdInvoiceObj: Invoice | null = null;
      try {
        createdInvoiceObj = await executeTx();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
        if (firstMsg.includes('permission')) {
          await activeUser.reload();
          await activeUser.getIdToken(true);
          createdInvoiceObj = await executeTx();
        } else {
          throw firstErr;
        }
      }

      if (createdInvoiceObj && shop) {
        const finalized = createdInvoiceObj as Invoice;
        await logAudit({
          action: docType === 'quotation' ? 'CREATE_QUOTATION' : 'CREATE_INVOICE',
          module: 'billing',
          entityId: finalized.id,
          summary: `${finalized.invoiceNumber} for ${finalized.customerName} · Total ${finalized.grandTotal}`,
        });

        setCart([]);
        setDiscountAmount('0');
        setSelectedExchangeId('');
        setAdvanceToAdjust('0');
        setAmountPaidInput('');
        setInvoiceNotes('');

        const tempShop = {
          ...shop,
          branding: { ...shop.branding, invoiceTemplate: previewTemplate },
        };

        if (autoDownloadPdf) {
          try {
            await generateInvoicePdf(finalized, tempShop, { mode: 'download' });
          } catch (pdfErr) {
            console.error('Auto PDF download failed:', pdfErr);
          }
        }

        notify({
          type: 'success',
          title: `${finalized.invoiceNumber} generated`,
          description: autoDownloadPdf
            ? 'PDF downloaded and invoice preview ready.'
            : 'Invoice preview opened. Click Download PDF anytime.',
        });

        await openPdfPreview(finalized, previewTemplate);
      }
    } catch (err) {
      const ruleViolations: string[] = [];
      let diagContext = `step=${diagStep}`;
      try {
        const tok = await activeUser.getIdTokenResult();
        diagContext += `, claimVerified=${String(Boolean(tok.claims.email_verified))}, claimEmail=${String(tok.claims.email || '')}, ownerMatch=${String(shop.ownerId === activeUser.uid)}`;

        try {
          const mSnap = await getDoc(doc(db, 'shops', shop.id, 'members', activeUser.uid));
          if (mSnap.exists()) {
            const md = mSnap.data();
            diagContext += `, member=${String(md.role)}:${String(md.status)}`;
          } else {
            diagContext += ', member=missing';
          }
        } catch (mErr) {
          diagContext += `, memberReadErr=${mErr instanceof Error ? mErr.message : 'err'}`;
        }

        if (lastDiagPayloads.invDoc) {
          ruleViolations.push(...validateInvoiceDoc(lastDiagPayloads.invDoc, activeUser.uid));
        }
        if (lastDiagPayloads.shopPatch) {
          const sSnap = await getDoc(doc(db, 'shops', shop.id));
          if (sSnap.exists()) {
            ruleViolations.push(...validateShopDoc({ ...sSnap.data(), ...lastDiagPayloads.shopPatch }));
          }
        }
        if (lastDiagPayloads.custPatch) {
          const cSnap = await getDoc(doc(db, 'shops', shop.id, 'customers', selectedCustomer.id));
          if (cSnap.exists()) {
            ruleViolations.push(...validateCustomerDoc({ ...cSnap.data(), ...lastDiagPayloads.custPatch }));
          }
        }
        for (const pp of lastDiagPayloads.prodPatches || []) {
          const pSnap = await getDoc(doc(db, 'shops', shop.id, 'products', pp.id));
          if (pSnap.exists()) {
            ruleViolations.push(...validateProductDoc({ ...pSnap.data(), ...pp.patch }));
          }
        }
        if (lastDiagPayloads.exchangePatch) {
          const exSnap = await getDoc(
            doc(db, 'shops', shop.id, 'oldGoldExchanges', lastDiagPayloads.exchangePatch.id)
          );
          if (exSnap.exists()) {
            ruleViolations.push(
              ...validateOldGoldExchangeDoc({
                ...exSnap.data(),
                ...lastDiagPayloads.exchangePatch.patch,
              })
            );
          }
        }
        for (const mov of lastDiagPayloads.movPayloads || []) {
          ruleViolations.push(...validateStockMovementDoc(mov, activeUser.uid));
        }
        for (const led of lastDiagPayloads.ledgerPayloads || []) {
          ruleViolations.push(...validateCustomerLedgerDoc(led, activeUser.uid));
        }
      } catch (diagErr) {
        console.debug('Diagnostics probe error:', diagErr);
      }

      console.error('Finalize bill error:', err, {
        uid: activeUser.uid,
        email: activeUser.email,
        emailVerified: activeUser.emailVerified,
        shopId: shop.id,
        shopOwnerMatch: shop.ownerId === activeUser.uid,
        docType,
        customerId: selectedCustomer.id,
        cartCount: cart.length,
        productIds: cart.map((c) => c.product.id),
        diagContext,
        ruleViolations,
      });
      const rawMsg = err instanceof Error ? err.message : 'Unable to save invoice.';
      const isPerm = rawMsg.toLowerCase().includes('permission');
      notify({
        type: 'error',
        title: rawMsg.includes('Insufficient stock')
          ? 'Stock changed'
          : isPerm
            ? 'Permission verification needed'
            : 'Invoice generation failed',
        description: isPerm
          ? ruleViolations.length > 0
            ? `Rule check failed: ${ruleViolations[0]}`
            : `Authorization rejected (${diagContext}). Please hard-refresh the page and try again.`
          : rawMsg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadInvoicePdf = async (
    inv: Invoice,
    opts: { duplicateCopy?: boolean; mode?: 'download' | 'print'; template?: InvoiceTemplateStyle } = {}
  ) => {
    if (!shop) return;
    const tempShop = {
      ...shop,
      branding: {
        ...shop.branding,
        invoiceTemplate: opts.template || previewTemplate || shop.branding?.invoiceTemplate || 'classic_luxury',
      },
    };
    try {
      await generateInvoicePdf(inv, tempShop, {
        duplicateCopy: opts.duplicateCopy,
        mode: opts.mode || 'download',
      });
      if ((opts.mode || 'download') === 'download') {
        notify({
          type: 'success',
          title: `${inv.invoiceNumber} High-Res PDF ready`,
          description: opts.duplicateCopy ? 'Duplicate copy downloaded.' : 'Original high-resolution PDF downloaded.',
        });
      }
    } catch (err) {
      console.error('PDF generation failed:', err);
      notify({
        type: 'error',
        title: 'PDF generation failed',
        description: err instanceof Error ? err.message : 'Unable to generate PDF.',
      });
    }
  };

  const openPdfPreview = async (inv: Invoice, template: InvoiceTemplateStyle) => {
    if (!shop) return;
    const tempShop = {
      ...shop,
      branding: { ...shop.branding, invoiceTemplate: template },
    };
    try {
      const dueOrTotal = inv.balanceDue > 0 ? inv.balanceDue : inv.grandTotal;
      const upiUri = shop.branding?.upiId
        ? `upi://pay?pa=${encodeURIComponent(shop.branding.upiId)}&pn=${encodeURIComponent(shop.name)}&am=${Number(dueOrTotal).toFixed(2)}&cu=${shop.currency}&tn=${encodeURIComponent(inv.invoiceNumber)}`
        : `${shop.name} | ${inv.invoiceNumber} | ${formatCurrency(inv.grandTotal, shop.currency)}`;
      const qr = await QRCode.toDataURL(upiUri, { margin: 1, width: 480, errorCorrectionLevel: 'H' });
      setPreviewQrUrl(qr);
    } catch {
      setPreviewQrUrl('');
    }
    try {
      const blobUrl = await generateInvoicePdf(inv, tempShop, { mode: 'preview' });
      if (typeof blobUrl === 'string') {
        if (previewPdfUrl && previewPdfUrl.startsWith('blob:')) {
          URL.revokeObjectURL(previewPdfUrl);
        }
        setPreviewPdfUrl(blobUrl);
      }
    } catch (err) {
      console.error('PDF preview build failed:', err);
      notify({
        type: 'error',
        title: 'PDF build issue',
        description: err instanceof Error ? err.message : 'Could not render PDF document.',
      });
    }
    setPreviewInvoice(inv);
    setPreviewTemplate(template);
    setPreviewViewMode('sheet');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user || !paymentModalInvoice) return;
    const payAmt = roundMoney(parseFloat(collectPaymentAmt) || 0);
    if (payAmt <= 0 || payAmt > paymentModalInvoice.balanceDue) {
      notify({
        type: 'error',
        title: 'Invalid payment amount',
        description: `Enter an amount up to ${formatCurrency(paymentModalInvoice.balanceDue, shop.currency)}.`,
      });
      return;
    }

    try {
      await runTransaction(db, async (tx) => {
        const invRef = doc(db, 'shops', shop.id, 'invoices', paymentModalInvoice.id);
        const custRef = doc(db, 'shops', shop.id, 'customers', paymentModalInvoice.customerId);
        const [invSnap, custSnap] = await Promise.all([tx.get(invRef), tx.get(custRef)]);
        if (!invSnap.exists() || !custSnap.exists()) throw new Error('Record missing');

        const invData = invSnap.data() as Invoice;
        const nextPaid = roundMoney(invData.amountPaid + payAmt);
        const nextDue = roundMoney(Math.max(0, invData.balanceDue - payAmt));
        tx.update(invRef, {
          amountPaid: Math.max(0, nextPaid),
          balanceDue: Math.max(0, nextDue),
          status: nextDue === 0 ? 'paid' : 'partial',
          paymentMode: collectPaymentMode.slice(0, 40),
          updatedAt: serverTimestamp(),
        });

        const custData = custSnap.data();
        tx.update(custRef, {
          outstandingAmount: Math.max(0, roundMoney((custData.outstandingAmount || 0) - payAmt)),
          updatedAt: serverTimestamp(),
        });

        const ledId = generateSafeId('led');
        tx.set(doc(db, 'shops', shop.id, 'customerLedger', ledId), {
          id: ledId,
          shopId: shop.id,
          customerId: paymentModalInvoice.customerId,
          customerName: paymentModalInvoice.customerName.slice(0, 120),
          entryType: 'payment',
          amount: Math.max(0, payAmt),
          paymentMode: collectPaymentMode.slice(0, 40),
          referenceNo: paymentModalInvoice.invoiceNumber.slice(0, 80),
          notes: `Balance payment for ${paymentModalInvoice.invoiceNumber}`.slice(0, 300),
          actorUid: user.uid,
          createdAt: serverTimestamp(),
        });
      });

      await logAudit({
        action: 'COLLECT_PAYMENT',
        module: 'billing',
        entityId: paymentModalInvoice.id,
        summary: `Collected ${payAmt} on ${paymentModalInvoice.invoiceNumber}`,
      });
      setPaymentModalInvoice(null);
      setCollectPaymentAmt('');
      notify({ type: 'success', title: 'Payment recorded' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}/invoices`);
    }
  };

  const handleCancelInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user || !cancelModalInvoice || !cancelReasonInput.trim()) return;
    const inv = cancelModalInvoice;
    const reason = cancelReasonInput.trim().slice(0, 300);

    try {
      await runTransaction(db, async (tx) => {
        const invRef = doc(db, 'shops', shop.id, 'invoices', inv.id);
        const custRef =
          inv.docType === 'invoice'
            ? doc(db, 'shops', shop.id, 'customers', inv.customerId)
            : null;
        const custSnap = custRef ? await tx.get(custRef) : null;

        tx.update(invRef, {
          status: 'cancelled',
          cancelReason: reason,
          updatedAt: serverTimestamp(),
        });

        if (inv.docType === 'invoice') {
          if (custRef && custSnap && custSnap.exists()) {
            const c = custSnap.data();
            tx.update(custRef, {
              totalSpending: roundMoney(Math.max(0, (c.totalSpending || 0) - inv.grandTotal)),
              outstandingAmount: roundMoney(
                Math.max(0, (c.outstandingAmount || 0) - inv.balanceDue)
              ),
              updatedAt: serverTimestamp(),
            });
          }

          const creditId = generateSafeId('led');
          tx.set(doc(db, 'shops', shop.id, 'customerLedger', creditId), {
            id: creditId,
            shopId: shop.id,
            customerId: inv.customerId,
            customerName: inv.customerName.slice(0, 120),
            entryType: 'refund',
            amount: Math.max(0, inv.amountPaid),
            referenceNo: inv.invoiceNumber.slice(0, 80),
            notes: `Cancelled: ${reason}`.slice(0, 300),
            actorUid: user.uid,
            createdAt: serverTimestamp(),
          });
        }
      });

      await logAudit({
        action: 'CANCEL_INVOICE',
        module: 'billing',
        entityId: inv.id,
        summary: `Cancelled ${inv.invoiceNumber}: ${reason}`,
      });
      setCancelModalInvoice(null);
      setCancelReasonInput('');
      notify({ type: 'info', title: `${inv.invoiceNumber} cancelled` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}/invoices/${inv.id}`);
    }
  };

  const getWhatsAppUrl = (inv: Invoice) => {
    const text = `Greetings from ${shop?.name}! Invoice ${inv.invoiceNumber} (${inv.invoiceDate}) Total: ${formatCurrency(inv.grandTotal, shop?.currency)}. Paid: ${formatCurrency(inv.amountPaid, shop?.currency)}. Balance: ${formatCurrency(inv.balanceDue, shop?.currency)}.`;
    const phoneDigits = (inv.customerPhone || '').replace(/\D/g, '');
    return phoneDigits
      ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const filteredInvoices = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return invoices.filter(
      (i) =>
        !q ||
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.customerName.toLowerCase().includes(q) ||
        (i.customerPhone || '').toLowerCase().includes(q)
    );
  }, [invoices, historySearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">
            Jewellery Billing &amp; POS
          </h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Barcode-ready checkout, configurable metal &amp; making calculation engine, and boutique A4 PDF invoices.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl">
          <button
            type="button"
            onClick={() => setTab('pos')}
            className={`px-4 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
              tab === 'pos'
                ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311]'
                : 'text-[#57524A] dark:text-[#B4ADA2]'
            }`}
          >
            POS Terminal
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-4 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
              tab === 'history'
                ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311]'
                : 'text-[#57524A] dark:text-[#B4ADA2]'
            }`}
          >
            Invoice History ({invoices.length})
          </button>
        </div>
      </div>

      {tab === 'pos' ? (
        <div className="grid xl:grid-cols-12 gap-6">
          {/* Left: Product Picker + Cart Breakdown */}
          <div className="xl:col-span-8 space-y-5">
            {/* Barcode Scanner & Customer Selector */}
            <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-4 grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Scan Barcode / SKU (Press Enter)
                </label>
                <div className="relative">
                  <Barcode className="w-4 h-4 text-[#9E7430] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={handleBarcodeEnter}
                    placeholder="Scan or type SKU..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-xs font-mono focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium">Select Customer *</label>
                  <button
                    type="button"
                    onClick={() => setQuickCustOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#9E7430] dark:text-[#CFA75E] hover:underline cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" /> Quick Add
                  </button>
                </div>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs"
                >
                  <option value="">-- Choose Customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Product Search Grid */}
            <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8A8378] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="Search active inventory to add to bill..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-xs"
                />
              </div>

              <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-48 overflow-y-auto">
                {availableProducts.length === 0 ? (
                  <p className="text-xs text-[#8A8378] col-span-full py-4 text-center">
                    No active stock available. Add items in Inventory first.
                  </p>
                ) : (
                  availableProducts.slice(0, 12).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addToCart(p)}
                      className="p-2.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] hover:border-[#9E7430] text-left transition cursor-pointer"
                    >
                      <p className="text-xs font-semibold truncate">{p.name}</p>
                      <p className="text-[11px] font-mono text-[#6F6A62] dark:text-[#A49D92] mt-0.5">
                        {p.purity} · {p.netWeight.toFixed(3)}g · Qty {p.quantity}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Bill Line Items & Transparent Calculation Breakdown */}
            <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E7E1D6] dark:border-[#2A2722] flex items-center justify-between">
                <h2 className="text-sm font-semibold">Bill Items ({cart.length})</h2>
                <span className="text-[11px] text-[#6F6A62] dark:text-[#A49D92]">
                  Wastage base: {shop?.pricingFormula?.wastageBase === 'gross_weight' ? 'Gross Wt' : 'Net Wt'}
                </span>
              </div>
              {cart.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8A8378]">
                  Scan a barcode or select an item above to start billing.
                </div>
              ) : (
                <div className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                  {cart.map((row, idx) => {
                    const calc = calculatedLines[idx];
                    return (
                      <div key={row.product.id} className="p-4 space-y-3 text-xs">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold text-sm">{row.product.name}</p>
                            <p className="text-[11px] font-mono text-[#6F6A62] dark:text-[#A49D92]">
                              {row.product.sku} · {row.product.metalType.toUpperCase()} {row.product.purity} · Gross {calc.grossWeight.toFixed(3)}g · Net {calc.netWeight.toFixed(3)}g
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-red-700 dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                          <div>
                            <label className="block text-[11px] text-[#6F6A62] mb-0.5">Qty</label>
                            <input
                              type="number"
                              min={1}
                              max={row.product.quantity}
                              value={row.quantity}
                              onChange={(e) => {
                                const q = Math.max(1, Math.min(row.product.quantity, parseInt(e.target.value, 10) || 1));
                                setCart((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, quantity: q } : r))
                                );
                              }}
                              className="w-full px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6F6A62] mb-0.5">Rate / g</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.appliedRatePerGram}
                              onChange={(e) => {
                                const val = Math.max(0, parseFloat(e.target.value) || 0);
                                setCart((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, appliedRatePerGram: val } : r))
                                );
                              }}
                              className="w-full px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6F6A62] mb-0.5">
                              Wastage ({row.wastageType === 'percent' ? '%' : 'g'})
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.wastageValue}
                              onChange={(e) => {
                                const val = Math.max(0, parseFloat(e.target.value) || 0);
                                setCart((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, wastageValue: val } : r))
                                );
                              }}
                              className="w-full px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6F6A62] mb-0.5">
                              Making ({row.makingChargeType})
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.makingRate}
                              onChange={(e) => {
                                const val = Math.max(0, parseFloat(e.target.value) || 0);
                                setCart((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, makingRate: val } : r))
                                );
                              }}
                              className="w-full px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6F6A62] mb-0.5">Stone Chg</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.stoneCharges}
                              onChange={(e) => {
                                const val = Math.max(0, parseFloat(e.target.value) || 0);
                                setCart((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, stoneCharges: val } : r))
                                );
                              }}
                              className="w-full px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E7E1D6]/60 dark:border-[#2A2722]/60 font-mono text-[11px] text-[#57524A] dark:text-[#B4ADA2]">
                          <span>Metal: {formatCurrency(calc.metalValue, shop?.currency)}</span>
                          <span>Wastage: {formatCurrency(calc.wastageAmount, shop?.currency)}</span>
                          <span>Making: {formatCurrency(calc.makingAmount, shop?.currency)}</span>
                          <span>GST: {formatCurrency(calc.gstAmount, shop?.currency)}</span>
                          <span className="font-semibold text-[#141311] dark:text-[#F5F1E8]">
                            Line Total: {formatCurrency(calc.lineTotal, shop?.currency)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Settlement & Checkout Summary */}
          <div className="xl:col-span-4 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5 space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">Bill Summary</h2>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as 'invoice' | 'quotation')}
                className="px-2.5 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium"
              >
                <option value="invoice">Tax Invoice</option>
                <option value="quotation">Quotation / Estimate</option>
              </select>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span>Interstate Supply (IGST)</span>
              <input
                type="checkbox"
                checked={isInterstate}
                onChange={(e) => setIsInterstate(e.target.checked)}
                className="accent-[#9E7430] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium mb-1">
                  Discount {!permissions.canApplyDiscount ? `(Max ${shop?.pricingFormula?.maxSalespersonDiscountPercent ?? 5}%)` : ''}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">
                  Advance ({selectedCustomer ? formatCurrency(selectedCustomer.advanceBalance, shop?.currency) : '₹0'})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={!selectedCustomer || selectedCustomer.advanceBalance <= 0}
                  value={advanceToAdjust}
                  onChange={(e) => setAdvanceToAdjust(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono disabled:opacity-50"
                />
              </div>
            </div>

            {availableExchanges.length > 0 && (
              <div className="text-xs">
                <label className="block font-medium mb-1">Link Old Gold Exchange</label>
                <select
                  value={selectedExchangeId}
                  onChange={(e) => setSelectedExchangeId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                >
                  <option value="">None</option>
                  {availableExchanges.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.receiptNumber} · {ex.customerName} · {formatCurrency(ex.totalValue, shop?.currency)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="border-t border-b border-[#E7E1D6] dark:border-[#2A2722] py-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6F6A62]">Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrency(billSummary.subtotal, shop?.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6F6A62]">Discount</span>
                <span className="font-mono tabular-nums">- {formatCurrency(billSummary.discount, shop?.currency)}</span>
              </div>
              {isInterstate ? (
                <div className="flex justify-between">
                  <span className="text-[#6F6A62]">IGST ({shop?.igstRate || 0}%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(billSummary.igst, shop?.currency)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span className="text-[#6F6A62]">CGST ({shop?.cgstRate || 0}%)</span>
                    <span className="font-mono tabular-nums">{formatCurrency(billSummary.cgst, shop?.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6F6A62]">SGST ({shop?.sgstRate || 0}%)</span>
                    <span className="font-mono tabular-nums">{formatCurrency(billSummary.sgst, shop?.currency)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span className="text-[#6F6A62]">Round-Off</span>
                <span className="font-mono tabular-nums">{formatCurrency(billSummary.roundOff, shop?.currency)}</span>
              </div>
              {billSummary.oldGoldCredit > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Old Gold Exchange</span>
                  <span className="font-mono tabular-nums">- {formatCurrency(billSummary.oldGoldCredit, shop?.currency)}</span>
                </div>
              )}
              {billSummary.advanceAdjusted > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Advance Adjusted</span>
                  <span className="font-mono tabular-nums">- {formatCurrency(billSummary.advanceAdjusted, shop?.currency)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#E7E1D6] dark:border-[#2A2722] text-sm font-semibold">
                <span>Net Payable</span>
                <span className="font-mono tabular-nums">{formatCurrency(billSummary.netPayable, shop?.currency)}</span>
              </div>
            </div>

            {docType === 'invoice' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Payment Mode</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    {(shop?.defaultPaymentMethods || ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Customer Credit']).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                    <option value="Mixed">Mixed Payment Split</option>
                  </select>
                </div>

                {paymentMode === 'Mixed' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" placeholder="Cash" value={cashSplit} onChange={(e) => setCashSplit(e.target.value)} className="px-2.5 py-1.5 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                    <input type="number" placeholder="UPI" value={upiSplit} onChange={(e) => setUpiSplit(e.target.value)} className="px-2.5 py-1.5 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                    <input type="number" placeholder="Card" value={cardSplit} onChange={(e) => setCardSplit(e.target.value)} className="px-2.5 py-1.5 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                    <input type="number" placeholder="Bank" value={bankSplit} onChange={(e) => setBankSplit(e.target.value)} className="px-2.5 py-1.5 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                  </div>
                ) : paymentMode !== 'Customer Credit' ? (
                  <div>
                    <label className="block font-medium mb-1">
                      Amount Paid Now (Leave blank for full)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={amountPaidInput}
                      onChange={(e) => setAmountPaidInput(e.target.value)}
                      placeholder={String(billSummary.netPayable)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                    />
                  </div>
                ) : null}

                <div className="flex justify-between font-mono">
                  <span className="text-[#6F6A62]">Balance Due:</span>
                  <span className={billSummary.balanceDue > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
                    {formatCurrency(billSummary.balanceDue, shop?.currency)}
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Invoice Notes</label>
              <input
                type="text"
                value={invoiceNotes}
                onChange={(e) => setInvoiceNotes(e.target.value)}
                placeholder="Hallmark certificate, delivery notes..."
                className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-xs"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#6F6A62] dark:text-[#A49D92] cursor-pointer">
              <input
                type="checkbox"
                checked={autoDownloadPdf}
                onChange={(e) => setAutoDownloadPdf(e.target.checked)}
                className="accent-[#9E7430]"
              />
              Auto-download A4 PDF on checkout
            </label>

            <button
              type="button"
              disabled={submitting || !permissions.canCreateSale}
              onClick={() => void handleFinalizeBill()}
              className="w-full py-3 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium flex items-center justify-center gap-2 hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting
                ? 'Processing Transaction...'
                : docType === 'quotation'
                  ? 'Generate Estimate / Quotation'
                  : 'Confirm & Generate Invoice'}
            </button>
          </div>
        </div>
      ) : (
        /* Invoice History Tab */
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#8A8378]" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search invoices by number, customer name, or phone..."
                className="flex-1 bg-transparent text-xs focus:outline-none"
              />
            </div>
            {shop && (
              <button
                type="button"
                onClick={() =>
                  generateBusinessReportPdf(
                    'Sales & Quotations Register',
                    ['Invoice #', 'Type', 'Date', 'Customer', 'Taxable', 'GST', 'Total', 'Paid', 'Due', 'Status'],
                    filteredInvoices.map((i) => [
                      i.invoiceNumber,
                      i.docType.toUpperCase(),
                      i.invoiceDate,
                      i.customerName,
                      formatCurrency(i.taxableValue, shop.currency),
                      formatCurrency(i.totalTax, shop.currency),
                      formatCurrency(i.grandTotal, shop.currency),
                      formatCurrency(i.amountPaid, shop.currency),
                      formatCurrency(i.balanceDue, shop.currency),
                      i.status.toUpperCase(),
                    ]),
                    shop
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sales Register PDF
              </button>
            )}
          </div>

          <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl overflow-hidden">
            {filteredInvoices.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#8A8378]">
                No invoices recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] bg-[#FAF8F4] dark:bg-[#1B1917] text-[#6F6A62]">
                      <th className="text-left py-3 px-4">Invoice #</th>
                      <th className="text-left py-3 px-3">Date</th>
                      <th className="text-left py-3 px-3">Customer</th>
                      <th className="text-right py-3 px-3">Grand Total</th>
                      <th className="text-right py-3 px-3">Paid</th>
                      <th className="text-right py-3 px-3">Balance</th>
                      <th className="text-left py-3 px-3">Status</th>
                      <th className="text-right py-3 px-4">PDF &amp; Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                    {filteredInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-3 px-4 font-mono font-semibold">{inv.invoiceNumber}</td>
                        <td className="py-3 px-3 font-mono">{inv.invoiceDate}</td>
                        <td className="py-3 px-3">
                          <p className="font-medium">{inv.customerName}</p>
                          <p className="text-[11px] text-[#6F6A62]">{inv.customerPhone}</p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(inv.grandTotal, shop?.currency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(inv.amountPaid, shop?.currency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(inv.balanceDue, shop?.currency)}
                        </td>
                        <td className="py-3 px-3 uppercase text-[11px] font-medium">
                          {inv.status}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void openPdfPreview(inv, previewTemplate)}
                              title="Preview PDF"
                              className="p-1.5 rounded hover:bg-black/5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadInvoicePdf(inv, { mode: 'download' })}
                              title="Download Original High-Res PDF"
                              className="p-1.5 rounded hover:bg-black/5 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadInvoicePdf(inv, { duplicateCopy: true, mode: 'download' })}
                              title="Download Duplicate Copy"
                              className="p-1.5 rounded hover:bg-black/5 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadInvoicePdf(inv, { mode: 'print' })}
                              title="Print Invoice"
                              className="p-1.5 rounded hover:bg-black/5 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <a
                              href={getWhatsAppUrl(inv)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Share via WhatsApp"
                              className="p-1.5 rounded hover:bg-black/5 text-emerald-700 cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                            {inv.balanceDue > 0 && inv.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentModalInvoice(inv);
                                  setCollectPaymentAmt(String(inv.balanceDue));
                                }}
                                title="Record Payment"
                                className="px-2 py-1 rounded bg-[#9E7430]/15 text-[#9E7430] font-medium cursor-pointer"
                              >
                                Pay
                              </button>
                            )}
                            {inv.status !== 'cancelled' && permissions.canEditRates && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelModalInvoice(inv);
                                  setCancelReasonInput('');
                                }}
                                title="Cancel Invoice"
                                className="p-1.5 rounded hover:bg-red-500/10 text-red-700 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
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
        </div>
      )}

      {/* Quick Create Customer Modal */}
      {quickCustOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-semibold">Quick Add Customer</h3>
              <button type="button" onClick={() => setQuickCustOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleQuickCreateCustomer} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Address</label>
                <input
                  type="text"
                  value={newCustAddress}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setQuickCustOpen(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Save &amp; Select
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Collect Partial Payment Modal */}
      {paymentModalInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <h3 className="font-display text-xl font-semibold">
              Record Payment · {paymentModalInvoice.invoiceNumber}
            </h3>
            <form onSubmit={handleRecordPayment} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Amount</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={collectPaymentAmt}
                  onChange={(e) => setCollectPaymentAmt(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Payment Mode</label>
                <select
                  value={collectPaymentMode}
                  onChange={(e) => setCollectPaymentMode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPaymentModalInvoice(null)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Invoice Modal */}
      {cancelModalInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <h3 className="font-display text-xl font-semibold">
              Cancel {cancelModalInvoice.invoiceNumber}
            </h3>
            <form onSubmit={handleCancelInvoiceSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Cancellation / Credit-Note Reason *</label>
                <input
                  type="text"
                  required
                  value={cancelReasonInput}
                  onChange={(e) => setCancelReasonInput(e.target.value)}
                  placeholder="Customer exchange, billing error..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCancelModalInvoice(null)}
                  className="px-4 py-2 rounded-lg border cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-red-600 text-white font-medium cursor-pointer"
                >
                  Confirm Cancellation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reliable Boutique Visual + PDF Invoice Preview Modal */}
      {previewInvoice && shop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-4xl max-h-[92vh] bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-[#E7E1D6] dark:border-[#2A2722] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Receipt className="w-4 h-4 text-[#9E7430]" />
                <span className="text-sm font-semibold">{previewInvoice.invoiceNumber}</span>
                <select
                  value={previewTemplate}
                  onChange={(e) =>
                    void openPdfPreview(
                      previewInvoice,
                      e.target.value as InvoiceTemplateStyle
                    )
                  }
                  className="px-2.5 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs"
                >
                  <option value="classic_luxury">Classic Luxury</option>
                  <option value="minimal_premium">Minimal Premium</option>
                  <option value="modern_gold">Modern Gold</option>
                  <option value="traditional_jewellery">Traditional Jewellery</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {previewPdfUrl && (
                  <div className="inline-flex rounded-lg border border-[#D8CEBE] dark:border-[#342F28] overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewViewMode('sheet')}
                      className={`px-2.5 py-1.5 cursor-pointer ${
                        previewViewMode === 'sheet'
                          ? 'bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium'
                          : ''
                      }`}
                    >
                      A4 Sheet
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewMode('pdf')}
                      className={`px-2.5 py-1.5 cursor-pointer ${
                        previewViewMode === 'pdf'
                          ? 'bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium'
                          : ''
                      }`}
                    >
                      High-Res PDF
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadInvoicePdf(previewInvoice, {
                      mode: 'download',
                      template: previewTemplate,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download High-Res PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadInvoicePdf(previewInvoice, {
                      duplicateCopy: true,
                      mode: 'download',
                      template: previewTemplate,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs font-medium cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Duplicate PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadInvoicePdf(previewInvoice, {
                      mode: 'print',
                      template: previewTemplate,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs font-medium cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (previewPdfUrl && previewPdfUrl.startsWith('blob:')) {
                      URL.revokeObjectURL(previewPdfUrl);
                    }
                    setPreviewPdfUrl(null);
                    setPreviewInvoice(null);
                  }}
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {previewViewMode === 'pdf' && previewPdfUrl ? (
              <div className="flex-1 bg-[#2A2722] flex flex-col">
                <iframe
                  src={previewPdfUrl}
                  title={`PDF Preview ${previewInvoice.invoiceNumber}`}
                  className="w-full flex-1 min-h-[68vh] border-0"
                />
              </div>
            ) : (
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#F3EFE8] dark:bg-[#100F0E]">
              <div className="max-w-3xl mx-auto bg-white text-[#141311] rounded-lg shadow-lg border border-[#E7E1D6] overflow-hidden">
                <div
                  className={`p-6 flex flex-wrap items-start justify-between gap-4 ${
                    previewTemplate === 'minimal_premium'
                      ? 'bg-white text-[#141311] border-b border-[#E7E1D6]'
                      : previewTemplate === 'traditional_jewellery'
                        ? 'bg-[#4A1818] text-[#FDF6E9]'
                        : 'bg-[#141311] text-[#F5F1E8]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {shop.logoDataUrl && (
                      <img
                        src={shop.logoDataUrl}
                        alt={shop.name}
                        className="w-12 h-12 rounded object-contain bg-white p-1"
                      />
                    )}
                    <div>
                      <h2 className="font-display text-xl font-bold uppercase">{shop.name}</h2>
                      <p className="text-[11px] opacity-80">
                        {shop.address} {shop.state ? `, ${shop.state}` : ''} {shop.pincode}
                      </p>
                      <p className="text-[11px] opacity-80">
                        Tel: {shop.phone} {shop.gstin ? `· GSTIN: ${shop.gstin}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold tracking-wider text-[#CFA75E]">
                      {previewInvoice.docType === 'quotation' ? 'QUOTATION / ESTIMATE' : 'TAX INVOICE'}
                    </p>
                    <p className="font-mono text-sm font-semibold mt-1">
                      {previewInvoice.invoiceNumber}
                    </p>
                    <p className="text-[11px] opacity-80">
                      Date: {previewInvoice.invoiceDate} · {previewInvoice.status.toUpperCase()}
                    </p>
                  </div>
                </div>

                <div className="p-6 space-y-5 text-xs">
                  <div className="grid sm:grid-cols-2 gap-4 bg-[#FAF8F4] border border-[#E7E1D6] rounded-lg p-3.5">
                    <div>
                      <p className="text-[10px] font-bold text-[#6F6A62]">BILLED TO</p>
                      <p className="font-semibold text-sm mt-0.5">{previewInvoice.customerName}</p>
                      <p className="text-[#57524A]">Phone: {previewInvoice.customerPhone || '—'}</p>
                      {previewInvoice.customerAddress && (
                        <p className="text-[#57524A]">{previewInvoice.customerAddress}</p>
                      )}
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] font-bold text-[#6F6A62]">PAYMENT DETAILS</p>
                      <p className="mt-0.5">Mode: {previewInvoice.paymentMode}</p>
                      <p>Due Date: {previewInvoice.dueDate || 'Immediate'}</p>
                      {previewInvoice.customerGstin && (
                        <p className="font-mono">GSTIN: {previewInvoice.customerGstin}</p>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] border border-[#E7E1D6]">
                      <thead className="bg-[#1C1917] text-[#F5F1E8]">
                        <tr>
                          <th className="p-2 text-left">Item &amp; Hallmark</th>
                          <th className="p-2 text-left">Metal</th>
                          <th className="p-2 text-right">Net Wt</th>
                          <th className="p-2 text-right">Rate/g</th>
                          <th className="p-2 text-right">Wst+Mkg</th>
                          <th className="p-2 text-right">GST</th>
                          <th className="p-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7E1D6]">
                        {previewInvoice.items.map((item, idx) => (
                          <tr key={idx}>
                            <td className="p-2">
                              <p className="font-medium">{item.productName}</p>
                              <p className="text-[10px] text-[#6F6A62] font-mono">
                                {item.sku} {item.huid ? `· HUID: ${item.huid}` : ''}
                              </p>
                            </td>
                            <td className="p-2">{item.metalType.toUpperCase()} {item.purity}</td>
                            <td className="p-2 text-right font-mono">{item.netWeight.toFixed(3)}g</td>
                            <td className="p-2 text-right font-mono">
                              {formatCurrency(item.appliedRatePerGram, shop.currency)}
                            </td>
                            <td className="p-2 text-right font-mono">
                              {formatCurrency(item.wastageAmount + item.makingAmount, shop.currency)}
                            </td>
                            <td className="p-2 text-right font-mono">
                              {formatCurrency(item.gstAmount, shop.currency)}
                            </td>
                            <td className="p-2 text-right font-mono font-semibold">
                              {formatCurrency(item.lineTotal, shop.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-6 items-start">
                    <div className="space-y-2">
                      <p className="text-[10px] font-bold text-[#6F6A62]">AMOUNT IN WORDS</p>
                      <p className="font-medium">{numberToWordsINR(previewInvoice.grandTotal)}</p>
                      {previewQrUrl && (
                        <div className="flex items-center gap-3 pt-2">
                          <img src={previewQrUrl} alt="Invoice QR" className="w-16 h-16 border rounded p-0.5" />
                          <p className="text-[10px] text-[#6F6A62]">
                            {shop.branding?.upiId
                              ? `Scan to pay via UPI (${shop.branding.upiId})`
                              : 'Verified Digital Invoice QR'}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="bg-[#FAF8F4] border border-[#E7E1D6] rounded-lg p-3.5 space-y-1.5 font-mono">
                      <div className="flex justify-between">
                        <span>Taxable Value</span>
                        <span>{formatCurrency(previewInvoice.taxableValue, shop.currency)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Discount</span>
                        <span>- {formatCurrency(previewInvoice.discount, shop.currency)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Total GST</span>
                        <span>{formatCurrency(previewInvoice.totalTax, shop.currency)}</span>
                      </div>
                      <div className="flex justify-between pt-1.5 border-t border-[#E7E1D6] font-bold text-sm">
                        <span>GRAND TOTAL</span>
                        <span>{formatCurrency(previewInvoice.grandTotal, shop.currency)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700">
                        <span>Paid</span>
                        <span>{formatCurrency(previewInvoice.amountPaid, shop.currency)}</span>
                      </div>
                      <div className="flex justify-between font-semibold">
                        <span>Balance Due</span>
                        <span>{formatCurrency(previewInvoice.balanceDue, shop.currency)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
