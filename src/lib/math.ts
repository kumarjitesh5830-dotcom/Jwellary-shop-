import type {
  ActiveRatesSnapshot,
  InvoiceLineItem,
  PricingFormulaConfig,
  Product,
} from '../types/erp';

/**
 * Round monetary amount to nearest paise (2 decimals) using integer arithmetic
 * to eliminate IEEE-754 floating-point drift.
 */
export function roundMoney(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Round metal weight to nearest milligram (3 decimals).
 */
export function roundWeight(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 1000) / 1000;
}

export function applyRoundOff(
  amount: number,
  mode: PricingFormulaConfig['roundOffMode']
): { roundedTotal: number; roundOffDelta: number } {
  const clean = roundMoney(amount);
  let target = clean;
  if (mode === 'nearest_1') {
    target = Math.round(clean);
  } else if (mode === 'nearest_5') {
    target = Math.round(clean / 5) * 5;
  } else if (mode === 'nearest_10') {
    target = Math.round(clean / 10) * 10;
  }
  const delta = roundMoney(target - clean);
  return { roundedTotal: roundMoney(target), roundOffDelta: delta };
}

export function resolveRateForProduct(
  product: Pick<Product, 'metalType' | 'purity' | 'sellingPrice' | 'netWeight'>,
  rates: ActiveRatesSnapshot
): number {
  const p = (product.purity || '').toUpperCase().trim();
  if (product.metalType === 'gold') {
    if (p.includes('24')) return rates.gold24kShop || 0;
    if (p.includes('22')) return rates.gold22kShop || 0;
    if (p.includes('20')) return rates.gold20kShop || Math.round((rates.gold24kShop || 0) * 0.833);
    if (p.includes('18')) return rates.gold18kShop || 0;
    if (p.includes('14')) return rates.gold14kShop || Math.round((rates.gold24kShop || 0) * 0.585);
    const numMatch = p.match(/(\d+(\.\d+)?)/);
    if (numMatch) {
      const val = parseFloat(numMatch[1]);
      if (val > 0 && val <= 24) {
        return roundMoney(((rates.gold24kShop || 0) * val) / 24);
      }
      if (val > 24 && val <= 100) {
        return roundMoney(((rates.gold24kShop || 0) * val) / 100);
      }
    }
    return rates.gold22kShop || rates.gold24kShop || 0;
  }
  if (product.metalType === 'silver') {
    return rates.silverShop || 0;
  }
  if (product.metalType === 'platinum') {
    return rates.platinumShop || 0;
  }
  if (product.sellingPrice && product.netWeight > 0) {
    return roundMoney(product.sellingPrice / product.netWeight);
  }
  return product.sellingPrice || 0;
}

export interface CalculateLineParams {
  product: Product;
  quantity: number;
  appliedRatePerGram: number;
  gstRatePercent: number;
  formula: PricingFormulaConfig;
  wastageTypeOverride?: 'percent' | 'gram';
  wastageValueOverride?: number;
  makingTypeOverride?: 'per_gram' | 'fixed' | 'percent';
  makingRateOverride?: number;
  stoneChargesOverride?: number;
}

export function calculateInvoiceLineItem(params: CalculateLineParams): InvoiceLineItem {
  const { product, quantity, appliedRatePerGram, gstRatePercent, formula } = params;
  const qty = Math.max(1, Math.round(quantity));

  const grossWeight = roundWeight(product.grossWeight * qty);
  const stoneWeight = roundWeight(product.stoneWeight * qty);
  const netWeight = roundWeight(Math.max(0, product.netWeight * qty));

  const wastageType = params.wastageTypeOverride ?? product.wastageType ?? 'percent';
  const wastageValue = params.wastageValueOverride ?? product.wastageValue ?? 0;

  const baseWeightForWastage =
    formula.wastageBase === 'gross_weight' ? grossWeight : netWeight;

  const wastageWeight =
    wastageType === 'gram'
      ? roundWeight(wastageValue * qty)
      : roundWeight((baseWeightForWastage * wastageValue) / 100);

  // Piece-based or fixed-price diamonds/gemstones with 0 metal weight use sellingPrice directly if rate is 0
  const metalValue =
    product.unit === 'piece' && netWeight === 0 && (product.sellingPrice ?? 0) > 0
      ? roundMoney((product.sellingPrice ?? 0) * qty)
      : roundMoney(netWeight * appliedRatePerGram);

  const wastageAmount = roundMoney(wastageWeight * appliedRatePerGram);

  const makingChargeType =
    params.makingTypeOverride ?? product.makingChargeType ?? 'per_gram';
  const makingRate = params.makingRateOverride ?? product.makingCharges ?? 0;

  let makingAmount = 0;
  const weightForMaking = formula.makingOnWastage
    ? roundWeight(netWeight + wastageWeight)
    : netWeight;

  if (makingChargeType === 'per_gram') {
    makingAmount = roundMoney(weightForMaking * makingRate);
  } else if (makingChargeType === 'fixed') {
    makingAmount = roundMoney(makingRate * qty);
  } else if (makingChargeType === 'percent') {
    makingAmount = roundMoney(((metalValue + wastageAmount) * makingRate) / 100);
  }

  const stoneCharges = roundMoney((params.stoneChargesOverride ?? product.stoneCharges ?? 0) * qty);

  const taxableValue = roundMoney(metalValue + wastageAmount + makingAmount + stoneCharges);
  const gstAmount = roundMoney((taxableValue * gstRatePercent) / 100);
  const lineTotal = roundMoney(taxableValue + gstAmount);

  return {
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    huid: product.huid || '',
    category: product.category,
    metalType: product.metalType,
    purity: product.purity,
    unit: product.unit,
    quantity: qty,
    grossWeight,
    stoneWeight,
    netWeight,
    appliedRatePerGram: roundMoney(appliedRatePerGram),
    wastageType,
    wastageValue,
    wastageAmount,
    makingChargeType,
    makingRate,
    makingAmount,
    stoneCharges,
    metalValue,
    taxableValue,
    gstRate: gstRatePercent,
    gstAmount,
    lineTotal,
    purchaseCostEstimate: roundMoney((product.purchaseCost ?? 0) * qty),
  };
}

export function formatCurrency(amount: number, currency = 'INR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${currency} ${safe.toFixed(2)}`;
  }
}

export function formatWeight(grams: number, unit = 'g'): string {
  const safe = Number.isFinite(grams) ? grams : 0;
  return `${safe.toFixed(3)} ${unit}`;
}

export function numberToWordsINR(amount: number): string {
  const num = Math.round(Math.abs(amount));
  if (num === 0) return 'Zero Rupees Only';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  const twoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`;
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return `${h ? ones[h] + ' Hundred' : ''}${h && rem ? ' ' : ''}${rem ? twoDigits(rem) : ''}`;
  };

  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const hundred = num % 1000;

  const parts: string[] = [];
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(threeDigits(hundred));

  return `${parts.join(' ')} Rupees Only`;
}

export function generateSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
