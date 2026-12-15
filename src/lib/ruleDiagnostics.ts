/**
 * Client-side diagnostic validator mirroring firestore.rules entity & update
 * blueprints so permission denials pinpoint the exact collection & field.
 */

const ID_RE = /^[a-zA-Z0-9_-]+$/;

function isValidId(val: unknown): boolean {
  return typeof val === 'string' && val.length >= 1 && val.length <= 128 && ID_RE.test(val);
}

function isValidStr(val: unknown, minLen: number, maxLen: number): boolean {
  return typeof val === 'string' && val.length >= minLen && val.length <= maxLen;
}

function isValidOptStr(data: Record<string, unknown>, key: string, maxLen: number): boolean {
  if (!(key in data) || data[key] == null) return true;
  const v = data[key];
  return typeof v === 'string' && v.length <= maxLen;
}

function isValidNum(val: unknown, minVal: number, maxVal: number): boolean {
  return typeof val === 'number' && Number.isFinite(val) && val >= minVal && val <= maxVal;
}

function isTimestampLike(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const v = val as Record<string, unknown>;
  // Firestore Timestamp or FieldValue sentinel (serverTimestamp)
  return (
    typeof v.toDate === 'function' ||
    typeof v.seconds === 'number' ||
    '_methodName' in v ||
    v.constructor?.name === 'FieldValue' ||
    v.constructor?.name === 'Timestamp'
  );
}

function isPlainMap(val: unknown): boolean {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function checkKeys(
  label: string,
  data: Record<string, unknown>,
  required: string[],
  allowed: string[],
  out: string[]
): void {
  const keys = Object.keys(data);
  for (const r of required) {
    if (!(r in data)) out.push(`${label}: missing required key "${r}"`);
  }
  for (const k of keys) {
    if (!allowed.includes(k)) out.push(`${label}: unexpected key "${k}"`);
  }
}

export function validateShopDoc(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  const label = `shops/${String(data.id || '?')}`;
  checkKeys(
    label,
    data,
    [
      'id', 'ownerId', 'name', 'ownerName', 'address', 'phone', 'state',
      'currency', 'invoicePrefix', 'nextInvoiceSeq', 'createdAt', 'updatedAt',
    ],
    [
      'id', 'ownerId', 'name', 'ownerName', 'logoDataUrl', 'appName', 'address',
      'phone', 'email', 'gstin', 'state', 'pincode', 'currency', 'invoicePrefix',
      'nextInvoiceSeq', 'financialYear', 'gstEnabled', 'cgstRate', 'sgstRate',
      'igstRate', 'makingGstRate', 'defaultPaymentMethods', 'puritySettings',
      'pricingFormula', 'branding', 'activeRates', 'notificationsConfig',
      'createdAt', 'updatedAt',
    ],
    out
  );
  if (!isValidId(data.id)) out.push(`${label}: invalid id`);
  if (!isValidId(data.ownerId)) out.push(`${label}: invalid ownerId`);
  if (!isValidStr(data.name, 1, 200)) out.push(`${label}: invalid name`);
  if (!isValidStr(data.ownerName, 1, 160)) out.push(`${label}: invalid ownerName`);
  if (!isValidStr(data.address, 1, 500)) out.push(`${label}: invalid address`);
  if (!isValidStr(data.phone, 1, 40)) out.push(`${label}: invalid phone`);
  if (!isValidStr(data.state, 1, 100)) out.push(`${label}: invalid state`);
  if (!isValidStr(data.currency, 1, 16)) out.push(`${label}: invalid currency`);
  if (!isValidStr(data.invoicePrefix, 1, 24)) out.push(`${label}: invalid invoicePrefix`);
  if (typeof data.nextInvoiceSeq !== 'number' || !Number.isInteger(data.nextInvoiceSeq) || data.nextInvoiceSeq < 1) {
    out.push(`${label}: invalid nextInvoiceSeq (${String(data.nextInvoiceSeq)})`);
  }
  if (!isValidOptStr(data, 'logoDataUrl', 900000)) out.push(`${label}: logoDataUrl too large/invalid`);
  if (!isValidOptStr(data, 'appName', 160)) out.push(`${label}: invalid appName`);
  if (!isValidOptStr(data, 'email', 200)) out.push(`${label}: invalid email`);
  if (!isValidOptStr(data, 'gstin', 32)) out.push(`${label}: invalid gstin`);
  if (!isValidOptStr(data, 'pincode', 24)) out.push(`${label}: invalid pincode`);
  if (!isValidOptStr(data, 'financialYear', 32)) out.push(`${label}: invalid financialYear`);
  if ('gstEnabled' in data && data.gstEnabled != null && typeof data.gstEnabled !== 'boolean') {
    out.push(`${label}: invalid gstEnabled`);
  }
  for (const rKey of ['cgstRate', 'sgstRate', 'igstRate', 'makingGstRate']) {
    if (rKey in data && data[rKey] != null && !isValidNum(data[rKey], 0, 100)) {
      out.push(`${label}: invalid ${rKey}`);
    }
  }
  if ('defaultPaymentMethods' in data && data.defaultPaymentMethods != null) {
    const dpm = data.defaultPaymentMethods;
    if (!Array.isArray(dpm) || dpm.length > 20 || (dpm.length > 0 && typeof dpm[0] !== 'string')) {
      out.push(`${label}: invalid defaultPaymentMethods`);
    }
  }
  if ('puritySettings' in data && data.puritySettings != null) {
    const ps = data.puritySettings;
    if (!Array.isArray(ps) || ps.length > 25 || (ps.length > 0 && typeof ps[0] !== 'string')) {
      out.push(`${label}: invalid puritySettings`);
    }
  }
  for (const mKey of ['pricingFormula', 'branding', 'activeRates', 'notificationsConfig']) {
    if (mKey in data && data[mKey] != null && !isPlainMap(data[mKey])) {
      out.push(`${label}: invalid ${mKey}`);
    }
  }
  if (!isTimestampLike(data.createdAt)) out.push(`${label}: createdAt is not timestamp`);
  if (!isTimestampLike(data.updatedAt)) out.push(`${label}: updatedAt is not timestamp`);
  return out;
}

export function validateProductDoc(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  const label = `products/${String(data.id || '?')}`;
  checkKeys(
    label,
    data,
    [
      'id', 'shopId', 'name', 'sku', 'barcode', 'category', 'metalType',
      'purity', 'unit', 'grossWeight', 'stoneWeight', 'netWeight',
      'quantity', 'status', 'createdBy', 'createdAt', 'updatedAt',
    ],
    [
      'id', 'shopId', 'name', 'sku', 'barcode', 'category', 'jewelleryType',
      'collectionName', 'designName', 'metalType', 'purity', 'unit',
      'grossWeight', 'stoneWeight', 'netWeight', 'wastageType', 'wastageValue',
      'makingChargeType', 'makingCharges', 'stoneCharges', 'purchaseCost',
      'sellingPrice', 'quantity', 'minStockAlert', 'huid', 'supplierName',
      'purchaseDate', 'imageUrl', 'description', 'status', 'createdBy',
      'createdAt', 'updatedAt',
    ],
    out
  );
  if (!isValidId(data.id)) out.push(`${label}: invalid id`);
  if (!isValidId(data.shopId)) out.push(`${label}: invalid shopId`);
  if (!isValidStr(data.name, 1, 200)) out.push(`${label}: invalid name`);
  if (!isValidStr(data.sku, 1, 80)) out.push(`${label}: invalid sku`);
  if (!isValidStr(data.barcode, 1, 80)) out.push(`${label}: invalid barcode`);
  if (!['gold', 'silver', 'diamond', 'platinum', 'gemstone', 'coins_bars', 'custom', 'other'].includes(String(data.category))) {
    out.push(`${label}: invalid category (${String(data.category)})`);
  }
  if (!['gold', 'silver', 'platinum', 'mixed', 'other'].includes(String(data.metalType))) {
    out.push(`${label}: invalid metalType (${String(data.metalType)})`);
  }
  if (!isValidStr(data.purity, 1, 48)) out.push(`${label}: invalid purity`);
  if (!['gram', 'mg', 'carat', 'piece', 'other'].includes(String(data.unit))) {
    out.push(`${label}: invalid unit (${String(data.unit)})`);
  }
  if (!isValidNum(data.grossWeight, 0, 1000000)) out.push(`${label}: invalid grossWeight`);
  if (!isValidNum(data.stoneWeight, 0, 1000000)) out.push(`${label}: invalid stoneWeight`);
  if (!isValidNum(data.netWeight, 0, 1000000)) out.push(`${label}: invalid netWeight`);
  if (typeof data.quantity !== 'number' || !Number.isInteger(data.quantity) || data.quantity < 0 || data.quantity > 1000000) {
    out.push(`${label}: invalid quantity (${String(data.quantity)})`);
  }
  if (!['in_stock', 'low_stock', 'sold', 'archived'].includes(String(data.status))) {
    out.push(`${label}: invalid status (${String(data.status)})`);
  }
  if (!isValidOptStr(data, 'jewelleryType', 80)) out.push(`${label}: invalid jewelleryType`);
  if (!isValidOptStr(data, 'collectionName', 120)) out.push(`${label}: invalid collectionName`);
  if (!isValidOptStr(data, 'designName', 120)) out.push(`${label}: invalid designName`);
  if ('wastageType' in data && data.wastageType != null && !['percent', 'gram'].includes(String(data.wastageType))) {
    out.push(`${label}: invalid wastageType`);
  }
  if ('wastageValue' in data && data.wastageValue != null && !isValidNum(data.wastageValue, 0, 1000000)) {
    out.push(`${label}: invalid wastageValue`);
  }
  if ('makingChargeType' in data && data.makingChargeType != null && !['per_gram', 'fixed', 'percent'].includes(String(data.makingChargeType))) {
    out.push(`${label}: invalid makingChargeType`);
  }
  if ('makingCharges' in data && data.makingCharges != null && !isValidNum(data.makingCharges, 0, 1000000000)) {
    out.push(`${label}: invalid makingCharges`);
  }
  if ('stoneCharges' in data && data.stoneCharges != null && !isValidNum(data.stoneCharges, 0, 1000000000)) {
    out.push(`${label}: invalid stoneCharges`);
  }
  if ('purchaseCost' in data && data.purchaseCost != null && !isValidNum(data.purchaseCost, 0, 10000000000)) {
    out.push(`${label}: invalid purchaseCost`);
  }
  if ('sellingPrice' in data && data.sellingPrice != null && !isValidNum(data.sellingPrice, 0, 10000000000)) {
    out.push(`${label}: invalid sellingPrice`);
  }
  if ('minStockAlert' in data && data.minStockAlert != null && !isValidNum(data.minStockAlert, 0, 1000000)) {
    out.push(`${label}: invalid minStockAlert`);
  }
  if (!isValidOptStr(data, 'huid', 48)) out.push(`${label}: invalid huid`);
  if (!isValidOptStr(data, 'supplierName', 200)) out.push(`${label}: invalid supplierName`);
  if (!isValidOptStr(data, 'purchaseDate', 32)) out.push(`${label}: invalid purchaseDate`);
  if (!isValidOptStr(data, 'imageUrl', 900000)) out.push(`${label}: imageUrl too large/invalid`);
  if (!isValidOptStr(data, 'description', 1000)) out.push(`${label}: invalid description`);
  if (!isValidId(data.createdBy)) out.push(`${label}: invalid createdBy`);
  if (!isTimestampLike(data.createdAt)) out.push(`${label}: createdAt is not timestamp`);
  if (!isTimestampLike(data.updatedAt)) out.push(`${label}: updatedAt is not timestamp`);
  return out;
}

export function validateCustomerDoc(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  const label = `customers/${String(data.id || '?')}`;
  checkKeys(
    label,
    data,
    ['id', 'shopId', 'name', 'phone', 'totalSpending', 'outstandingAmount', 'advanceBalance', 'createdBy', 'createdAt', 'updatedAt'],
    ['id', 'shopId', 'name', 'phone', 'email', 'address', 'gstin', 'birthday', 'totalSpending', 'outstandingAmount', 'advanceBalance', 'notes', 'createdBy', 'createdAt', 'updatedAt'],
    out
  );
  if (!isValidId(data.id)) out.push(`${label}: invalid id`);
  if (!isValidId(data.shopId)) out.push(`${label}: invalid shopId`);
  if (!isValidStr(data.name, 1, 160)) out.push(`${label}: invalid name`);
  if (!isValidStr(data.phone, 0, 40)) out.push(`${label}: invalid phone`);
  if (!isValidOptStr(data, 'email', 200)) out.push(`${label}: invalid email`);
  if (!isValidOptStr(data, 'address', 500)) out.push(`${label}: invalid address`);
  if (!isValidOptStr(data, 'gstin', 32)) out.push(`${label}: invalid gstin`);
  if (!isValidOptStr(data, 'birthday', 32)) out.push(`${label}: invalid birthday`);
  if (!isValidNum(data.totalSpending, 0, 10000000000)) out.push(`${label}: invalid totalSpending`);
  if (!isValidNum(data.outstandingAmount, 0, 10000000000)) out.push(`${label}: invalid outstandingAmount`);
  if (!isValidNum(data.advanceBalance, 0, 10000000000)) out.push(`${label}: invalid advanceBalance`);
  if (!isValidOptStr(data, 'notes', 1000)) out.push(`${label}: invalid notes`);
  if (!isValidId(data.createdBy)) out.push(`${label}: invalid createdBy`);
  if (!isTimestampLike(data.createdAt)) out.push(`${label}: createdAt is not timestamp`);
  if (!isTimestampLike(data.updatedAt)) out.push(`${label}: updatedAt is not timestamp`);
  return out;
}

export function validateInvoiceDoc(data: Record<string, unknown>, authUid: string): string[] {
  const out: string[] = [];
  const label = `invoices/${String(data.id || '?')}`;
  checkKeys(
    label,
    data,
    ['id', 'shopId', 'invoiceNumber', 'docType', 'invoiceDate', 'customerId', 'customerName', 'items', 'grandTotal', 'amountPaid', 'balanceDue', 'status', 'createdBy', 'createdAt', 'updatedAt'],
    [
      'id', 'shopId', 'invoiceNumber', 'docType', 'invoiceDate', 'dueDate',
      'customerId', 'customerName', 'customerPhone', 'customerAddress', 'customerGstin',
      'items', 'subtotal', 'discount', 'taxableValue', 'cgst', 'sgst', 'igst',
      'totalTax', 'roundOff', 'oldGoldCredit', 'advanceAdjusted', 'grandTotal',
      'amountPaid', 'balanceDue', 'paymentMode', 'paymentBreakdown',
      'oldGoldExchangeId', 'notes', 'status', 'amendmentOf', 'cancelReason',
      'createdBy', 'createdByName', 'createdAt', 'updatedAt',
    ],
    out
  );
  if (!isValidId(data.id)) out.push(`${label}: invalid id`);
  if (!isValidId(data.shopId)) out.push(`${label}: invalid shopId`);
  if (!isValidStr(data.invoiceNumber, 1, 64)) out.push(`${label}: invalid invoiceNumber`);
  if (!['invoice', 'quotation', 'credit_note'].includes(String(data.docType))) out.push(`${label}: invalid docType`);
  if (!isValidStr(data.invoiceDate, 1, 32)) out.push(`${label}: invalid invoiceDate`);
  if (!isValidOptStr(data, 'dueDate', 32)) out.push(`${label}: invalid dueDate`);
  if (!isValidId(data.customerId)) out.push(`${label}: invalid customerId`);
  if (!isValidStr(data.customerName, 1, 160)) out.push(`${label}: invalid customerName`);
  if (!isValidOptStr(data, 'customerPhone', 40)) out.push(`${label}: invalid customerPhone`);
  if (!isValidOptStr(data, 'customerAddress', 500)) out.push(`${label}: invalid customerAddress`);
  if (!isValidOptStr(data, 'customerGstin', 32)) out.push(`${label}: invalid customerGstin`);
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 100 || !isPlainMap(data.items[0])) {
    out.push(`${label}: invalid items`);
  }
  for (const nKey of ['grandTotal', 'amountPaid', 'balanceDue', 'subtotal', 'discount', 'taxableValue', 'cgst', 'sgst', 'igst', 'totalTax', 'oldGoldCredit', 'advanceAdjusted']) {
    if (nKey in data && data[nKey] != null && !isValidNum(data[nKey], 0, 10000000000)) {
      out.push(`${label}: invalid ${nKey} (${String(data[nKey])})`);
    }
  }
  if ('roundOff' in data && data.roundOff != null && !isValidNum(data.roundOff, -10000, 10000)) {
    out.push(`${label}: invalid roundOff (${String(data.roundOff)})`);
  }
  if (!['paid', 'partial', 'unpaid', 'cancelled', 'quotation'].includes(String(data.status))) {
    out.push(`${label}: invalid status`);
  }
  if (!isValidOptStr(data, 'paymentMode', 60)) out.push(`${label}: invalid paymentMode`);
  if ('paymentBreakdown' in data && data.paymentBreakdown != null && !isPlainMap(data.paymentBreakdown)) {
    out.push(`${label}: invalid paymentBreakdown`);
  }
  if (!isValidOptStr(data, 'oldGoldExchangeId', 128)) out.push(`${label}: invalid oldGoldExchangeId`);
  if (!isValidOptStr(data, 'notes', 1000)) out.push(`${label}: invalid notes`);
  if (!isValidOptStr(data, 'amendmentOf', 128)) out.push(`${label}: invalid amendmentOf`);
  if (!isValidOptStr(data, 'cancelReason', 500)) out.push(`${label}: invalid cancelReason`);
  if (!isValidId(data.createdBy) || data.createdBy !== authUid) out.push(`${label}: invalid createdBy`);
  if (!isValidOptStr(data, 'createdByName', 160)) out.push(`${label}: invalid createdByName`);
  if (!isTimestampLike(data.createdAt)) out.push(`${label}: createdAt missing/invalid`);
  if (!isTimestampLike(data.updatedAt)) out.push(`${label}: updatedAt missing/invalid`);
  return out;
}

export function validateStockMovementDoc(data: Record<string, unknown>, authUid: string): string[] {
  const out: string[] = [];
  const label = `stockMovements/${String(data.id || '?')}`;
  checkKeys(
    label,
    data,
    ['id', 'shopId', 'productId', 'movementType', 'quantityDelta', 'actorUid', 'createdAt'],
    ['id', 'shopId', 'productId', 'productName', 'movementType', 'quantityDelta', 'weightDelta', 'referenceId', 'notes', 'actorUid', 'createdAt'],
    out
  );
  if (!isValidId(data.id)) out.push(`${label}: invalid id`);
  if (!isValidId(data.shopId)) out.push(`${label}: invalid shopId`);
  if (!isValidId(data.productId)) out.push(`${label}: invalid productId`);
  if (!isValidOptStr(data, 'productName', 200)) out.push(`${label}: invalid productName`);
  if (!['opening', 'purchase', 'sale', 'return', 'adjustment', 'archive'].includes(String(data.movementType))) {
    out.push(`${label}: invalid movementType`);
  }
  if (typeof data.quantityDelta !== 'number' || !Number.isInteger(data.quantityDelta)) {
    out.push(`${label}: invalid quantityDelta`);
  }
  if ('weightDelta' in data && data.weightDelta != null && !isValidNum(data.weightDelta, -1000000, 1000000)) {
    out.push(`${label}: invalid weightDelta`);
  }
  if (!isValidOptStr(data, 'referenceId', 128)) out.push(`${label}: invalid referenceId`);
  if (!isValidOptStr(data, 'notes', 500)) out.push(`${label}: invalid notes`);
  if (!isValidId(data.actorUid) || data.actorUid !== authUid) out.push(`${label}: invalid actorUid`);
  if (!isTimestampLike(data.createdAt)) out.push(`${label}: createdAt missing/invalid`);
  return out;
}

export function validateCustomerLedgerDoc(data: Record<string, unknown>, authUid: string): string[] {
  const out: string[] = [];
  const label = `customerLedger/${String(data.id || '?')}`;
  checkKeys(
    label,
    data,
    ['id', 'shopId', 'customerId', 'entryType', 'amount', 'actorUid', 'createdAt'],
    ['id', 'shopId', 'customerId', 'customerName', 'entryType', 'amount', 'paymentMode', 'referenceNo', 'notes', 'actorUid', 'createdAt'],
    out
  );
  if (!isValidId(data.id)) out.push(`${label}: invalid id`);
  if (!isValidId(data.shopId)) out.push(`${label}: invalid shopId`);
  if (!isValidId(data.customerId)) out.push(`${label}: invalid customerId`);
  if (!isValidOptStr(data, 'customerName', 160)) out.push(`${label}: invalid customerName`);
  if (!['debit', 'credit', 'payment', 'advance', 'refund', 'exchange_credit'].includes(String(data.entryType))) {
    out.push(`${label}: invalid entryType`);
  }
  if (!isValidNum(data.amount, 0, 10000000000)) out.push(`${label}: invalid amount`);
  if (!isValidOptStr(data, 'paymentMode', 60)) out.push(`${label}: invalid paymentMode`);
  if (!isValidOptStr(data, 'referenceNo', 100)) out.push(`${label}: invalid referenceNo`);
  if (!isValidOptStr(data, 'notes', 500)) out.push(`${label}: invalid notes`);
  if (!isValidId(data.actorUid) || data.actorUid !== authUid) out.push(`${label}: invalid actorUid`);
  if (!isTimestampLike(data.createdAt)) out.push(`${label}: createdAt missing/invalid`);
  return out;
}

export function validateOldGoldExchangeDoc(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  const label = `oldGoldExchanges/${String(data.id || '?')}`;
  checkKeys(
    label,
    data,
    [
      'id', 'shopId', 'receiptNumber', 'customerId', 'customerName', 'description',
      'metalType', 'grossWeight', 'netWeight', 'testedPurityPercent',
      'finalAcceptedWeight', 'appliedRate', 'totalValue', 'status', 'staffUid',
      'createdAt', 'updatedAt',
    ],
    [
      'id', 'shopId', 'receiptNumber', 'customerId', 'customerName', 'customerPhone',
      'description', 'metalType', 'claimedPurity', 'testedPurityPercent',
      'grossWeight', 'stoneWeight', 'netWeight', 'deductionPercent',
      'finalAcceptedWeight', 'appliedRate', 'totalValue', 'testingNotes',
      'linkedInvoiceId', 'status', 'staffUid', 'staffName', 'exchangeDate',
      'createdAt', 'updatedAt',
    ],
    out
  );
  if (!isValidId(data.id)) out.push(`${label}: invalid id`);
  if (!isValidId(data.shopId)) out.push(`${label}: invalid shopId`);
  if (!isValidStr(data.receiptNumber, 1, 64)) out.push(`${label}: invalid receiptNumber`);
  if (!isValidId(data.customerId)) out.push(`${label}: invalid customerId`);
  if (!isValidStr(data.customerName, 1, 160)) out.push(`${label}: invalid customerName`);
  if (!isValidOptStr(data, 'customerPhone', 40)) out.push(`${label}: invalid customerPhone`);
  if (!isValidStr(data.description, 1, 500)) out.push(`${label}: invalid description`);
  if (!['gold', 'silver', 'platinum'].includes(String(data.metalType))) {
    out.push(`${label}: invalid metalType`);
  }
  if (!isValidOptStr(data, 'claimedPurity', 48)) out.push(`${label}: invalid claimedPurity`);
  if (!isValidNum(data.testedPurityPercent, 0, 100)) out.push(`${label}: invalid testedPurityPercent`);
  if (!isValidNum(data.grossWeight, 0, 1000000)) out.push(`${label}: invalid grossWeight`);
  if ('stoneWeight' in data && data.stoneWeight != null && !isValidNum(data.stoneWeight, 0, 1000000)) {
    out.push(`${label}: invalid stoneWeight`);
  }
  if (!isValidNum(data.netWeight, 0, 1000000)) out.push(`${label}: invalid netWeight`);
  if ('deductionPercent' in data && data.deductionPercent != null && !isValidNum(data.deductionPercent, 0, 100)) {
    out.push(`${label}: invalid deductionPercent`);
  }
  if (!isValidNum(data.finalAcceptedWeight, 0, 1000000)) out.push(`${label}: invalid finalAcceptedWeight`);
  if (!isValidNum(data.appliedRate, 0, 1000000)) out.push(`${label}: invalid appliedRate`);
  if (!isValidNum(data.totalValue, 0, 1000000000)) out.push(`${label}: invalid totalValue`);
  if (!isValidOptStr(data, 'testingNotes', 1000)) out.push(`${label}: invalid testingNotes`);
  if (!isValidOptStr(data, 'linkedInvoiceId', 128)) out.push(`${label}: invalid linkedInvoiceId`);
  if (!['recorded', 'adjusted_in_bill', 'settled_cash', 'cancelled'].includes(String(data.status))) {
    out.push(`${label}: invalid status`);
  }
  if (!isValidId(data.staffUid)) out.push(`${label}: invalid staffUid`);
  if (!isValidOptStr(data, 'staffName', 160)) out.push(`${label}: invalid staffName`);
  if (!isValidOptStr(data, 'exchangeDate', 32)) out.push(`${label}: invalid exchangeDate`);
  if (!isTimestampLike(data.createdAt)) out.push(`${label}: createdAt missing/invalid`);
  if (!isTimestampLike(data.updatedAt)) out.push(`${label}: updatedAt missing/invalid`);
  return out;
}
