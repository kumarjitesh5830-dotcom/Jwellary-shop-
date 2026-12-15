import type { Timestamp } from 'firebase/firestore';

export type AppLanguage = 'en' | 'hi';
export type AppTheme = 'light' | 'dark';

export type StaffRole = 'owner' | 'manager' | 'accountant' | 'salesperson' | 'inventory_manager';

export type ModuleKey =
  | 'dashboard'
  | 'rates'
  | 'inventory'
  | 'billing'
  | 'old_gold'
  | 'customers'
  | 'custom_orders'
  | 'repairs'
  | 'karigars'
  | 'suppliers'
  | 'expenses'
  | 'analytics'
  | 'branding'
  | 'settings';

export interface RolePermissions {
  canCreateSale: boolean;
  canApplyDiscount: boolean;
  canEditRates: boolean;
  canManageInventory: boolean;
  canDeleteRecords: boolean;
  canViewProfit: boolean;
  canManageExpenses: boolean;
  canManageBranding: boolean;
  canManageUsers: boolean;
  canExportData: boolean;
}

export const DEFAULT_ROLE_PERMISSIONS: Record<StaffRole, RolePermissions> = {
  owner: {
    canCreateSale: true,
    canApplyDiscount: true,
    canEditRates: true,
    canManageInventory: true,
    canDeleteRecords: true,
    canViewProfit: true,
    canManageExpenses: true,
    canManageBranding: true,
    canManageUsers: true,
    canExportData: true,
  },
  manager: {
    canCreateSale: true,
    canApplyDiscount: true,
    canEditRates: true,
    canManageInventory: true,
    canDeleteRecords: false,
    canViewProfit: true,
    canManageExpenses: true,
    canManageBranding: false,
    canManageUsers: false,
    canExportData: true,
  },
  accountant: {
    canCreateSale: true,
    canApplyDiscount: false,
    canEditRates: false,
    canManageInventory: false,
    canDeleteRecords: false,
    canViewProfit: true,
    canManageExpenses: true,
    canManageBranding: false,
    canManageUsers: false,
    canExportData: true,
  },
  salesperson: {
    canCreateSale: true,
    canApplyDiscount: false,
    canEditRates: false,
    canManageInventory: false,
    canDeleteRecords: false,
    canViewProfit: false,
    canManageExpenses: false,
    canManageBranding: false,
    canManageUsers: false,
    canExportData: false,
  },
  inventory_manager: {
    canCreateSale: false,
    canApplyDiscount: false,
    canEditRates: false,
    canManageInventory: true,
    canDeleteRecords: false,
    canViewProfit: false,
    canManageExpenses: false,
    canManageBranding: false,
    canManageUsers: false,
    canExportData: true,
  },
};

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  activeShopId?: string;
  language?: AppLanguage;
  theme?: AppTheme;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export type InvoiceTemplateStyle =
  | 'classic_luxury'
  | 'minimal_premium'
  | 'modern_gold'
  | 'traditional_jewellery';

export interface ActiveRatesSnapshot {
  gold24kMarket: number;
  gold24kShop: number;
  gold22kShop: number;
  gold20kShop: number;
  gold18kShop: number;
  gold14kShop: number;
  silverMarket: number;
  silverShop: number;
  platinumShop: number;
  source: 'manual' | 'api';
  apiUrl?: string;
  updatedByName: string;
  updatedAtIso: string;
}

export interface PricingFormulaConfig {
  wastageBase: 'net_weight' | 'gross_weight';
  makingOnWastage: boolean;
  roundOffMode: 'nearest_1' | 'nearest_5' | 'nearest_10' | 'none';
  interstateIgstDefault: boolean;
  maxSalespersonDiscountPercent: number;
}

export interface ShopBrandingConfig {
  primaryColor: string;
  accentColor: string;
  invoiceTemplate: InvoiceTemplateStyle;
  invoiceFooterText: string;
  termsAndConditions: string;
  returnPolicy: string;
  showCreatorAttributionOnPdf: boolean;
  upiId?: string;
}

export interface NotificationsConfig {
  lowStockAlerts: boolean;
  paymentReminders: boolean;
  repairDueAlerts: boolean;
  rateUpdateReminderHours: number;
}

export interface Shop {
  id: string;
  ownerId: string;
  name: string;
  ownerName: string;
  logoDataUrl?: string;
  appName?: string;
  address: string;
  phone: string;
  email?: string;
  gstin?: string;
  state: string;
  pincode?: string;
  currency: string;
  invoicePrefix: string;
  nextInvoiceSeq: number;
  financialYear?: string;
  gstEnabled: boolean;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  makingGstRate: number;
  defaultPaymentMethods: string[];
  puritySettings: string[];
  pricingFormula: PricingFormulaConfig;
  branding: ShopBrandingConfig;
  activeRates: ActiveRatesSnapshot;
  notificationsConfig: NotificationsConfig;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface ShopMember {
  uid: string;
  shopId: string;
  name: string;
  email: string;
  role: StaffRole;
  permissions?: RolePermissions;
  status: 'active' | 'suspended';
  inviteId?: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface StaffInvite {
  id: string;
  shopId: string;
  shopName: string;
  email: string;
  name: string;
  role: Exclude<StaffRole, 'owner'>;
  permissions?: RolePermissions;
  status: 'pending' | 'accepted' | 'revoked';
  invitedBy: string;
  claimedByUid?: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export type ProductCategory =
  | 'gold'
  | 'silver'
  | 'diamond'
  | 'platinum'
  | 'gemstone'
  | 'coins_bars'
  | 'custom'
  | 'other';

export type MetalType = 'gold' | 'silver' | 'platinum' | 'mixed' | 'other';
export type WeightUnit = 'gram' | 'mg' | 'carat' | 'piece' | 'other';

export interface Product {
  id: string;
  shopId: string;
  name: string;
  sku: string;
  barcode: string;
  category: ProductCategory;
  jewelleryType?: string;
  collectionName?: string;
  designName?: string;
  metalType: MetalType;
  purity: string;
  unit: WeightUnit;
  grossWeight: number;
  stoneWeight: number;
  netWeight: number;
  wastageType?: 'percent' | 'gram';
  wastageValue?: number;
  makingChargeType?: 'per_gram' | 'fixed' | 'percent';
  makingCharges?: number;
  stoneCharges?: number;
  purchaseCost?: number;
  sellingPrice?: number;
  quantity: number;
  minStockAlert?: number;
  huid?: string;
  supplierName?: string;
  purchaseDate?: string;
  imageUrl?: string;
  description?: string;
  status: 'in_stock' | 'low_stock' | 'sold' | 'archived';
  createdBy: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface StockMovement {
  id: string;
  shopId: string;
  productId: string;
  productName?: string;
  movementType: 'opening' | 'purchase' | 'sale' | 'return' | 'adjustment' | 'archive';
  quantityDelta: number;
  weightDelta?: number;
  referenceId?: string;
  notes?: string;
  actorUid: string;
  createdAt?: Timestamp | Date;
}

export interface MetalRateLog {
  id: string;
  shopId: string;
  gold24kMarket?: number;
  gold24kShop: number;
  gold22kShop: number;
  gold20kShop?: number;
  gold18kShop: number;
  gold14kShop?: number;
  silverMarket?: number;
  silverShop: number;
  platinumShop?: number;
  source: 'manual' | 'api';
  notes?: string;
  updatedByUid: string;
  updatedByName?: string;
  createdAt?: Timestamp | Date;
}

export interface Customer {
  id: string;
  shopId: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  gstin?: string;
  birthday?: string;
  totalSpending: number;
  outstandingAmount: number;
  advanceBalance: number;
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface CustomerLedgerEntry {
  id: string;
  shopId: string;
  customerId: string;
  customerName?: string;
  entryType: 'debit' | 'credit' | 'payment' | 'advance' | 'refund' | 'exchange_credit';
  amount: number;
  paymentMode?: string;
  referenceNo?: string;
  notes?: string;
  actorUid: string;
  createdAt?: Timestamp | Date;
}

export interface InvoiceLineItem {
  productId: string;
  productName: string;
  sku: string;
  huid?: string;
  category: ProductCategory;
  metalType: MetalType;
  purity: string;
  unit: WeightUnit;
  quantity: number;
  grossWeight: number;
  stoneWeight: number;
  netWeight: number;
  appliedRatePerGram: number;
  wastageType: 'percent' | 'gram';
  wastageValue: number;
  wastageAmount: number;
  makingChargeType: 'per_gram' | 'fixed' | 'percent';
  makingRate: number;
  makingAmount: number;
  stoneCharges: number;
  metalValue: number;
  taxableValue: number;
  gstRate: number;
  gstAmount: number;
  lineTotal: number;
  purchaseCostEstimate: number;
}

export interface Invoice {
  id: string;
  shopId: string;
  invoiceNumber: string;
  docType: 'invoice' | 'quotation' | 'credit_note';
  invoiceDate: string;
  dueDate?: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerGstin?: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  roundOff: number;
  oldGoldCredit: number;
  advanceAdjusted: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  paymentMode: string;
  paymentBreakdown?: Record<string, number>;
  oldGoldExchangeId?: string;
  notes?: string;
  status: 'paid' | 'partial' | 'unpaid' | 'cancelled' | 'quotation';
  amendmentOf?: string;
  cancelReason?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface OldGoldExchange {
  id: string;
  shopId: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  description: string;
  metalType: 'gold' | 'silver' | 'platinum';
  claimedPurity?: string;
  testedPurityPercent: number;
  grossWeight: number;
  stoneWeight: number;
  netWeight: number;
  deductionPercent: number;
  finalAcceptedWeight: number;
  appliedRate: number;
  totalValue: number;
  testingNotes?: string;
  linkedInvoiceId?: string;
  status: 'recorded' | 'adjusted_in_bill' | 'settled_cash' | 'cancelled';
  staffUid: string;
  staffName?: string;
  exchangeDate: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface CustomOrder {
  id: string;
  shopId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  designRef?: string;
  description: string;
  metalType?: string;
  purity?: string;
  estimatedWeight: number;
  estimatedPrice: number;
  advancePaid: number;
  remainingPayment: number;
  expectedDeliveryDate?: string;
  assignedKarigarId?: string;
  assignedKarigarName?: string;
  imageUrl?: string;
  notes?: string;
  status:
    | 'new'
    | 'design_pending'
    | 'approved'
    | 'in_production'
    | 'quality_check'
    | 'ready'
    | 'delivered'
    | 'cancelled';
  createdBy: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface RepairOrder {
  id: string;
  shopId: string;
  jobId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  itemDescription: string;
  metalType?: string;
  purity?: string;
  receivedWeight: number;
  problemDescription: string;
  estimatedCost: number;
  finalCharges?: number;
  advancePaid?: number;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  deliveryDate?: string;
  assignedKarigarId?: string;
  assignedKarigarName?: string;
  imageUrl?: string;
  status: 'received' | 'inspection' | 'repairing' | 'quality_check' | 'ready' | 'delivered';
  createdBy: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Karigar {
  id: string;
  shopId: string;
  name: string;
  phone: string;
  specialty?: string;
  address?: string;
  totalIssuedWeight: number;
  totalReturnedWeight: number;
  balanceLabourDue: number;
  status: 'active' | 'inactive';
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface KarigarJob {
  id: string;
  shopId: string;
  karigarId: string;
  karigarName: string;
  jobRef: string;
  metalType?: string;
  purity?: string;
  weightIssued: number;
  weightReturned: number;
  wastageRecorded: number;
  discrepancyWeight?: number;
  discrepancyApprovedBy?: string;
  makingCharges?: number;
  labourCharges: number;
  amountPaid?: number;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  status: 'issued' | 'in_progress' | 'returned' | 'reconciled' | 'discrepancy_review';
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Supplier {
  id: string;
  shopId: string;
  name: string;
  businessName: string;
  phone: string;
  email?: string;
  gstin?: string;
  address?: string;
  category?: string;
  outstandingBalance: number;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Purchase {
  id: string;
  shopId: string;
  purchaseNumber: string;
  purchaseDate: string;
  supplierId: string;
  supplierName: string;
  entryType: 'purchase' | 'return' | 'payment';
  productDetails?: string;
  metalType?: string;
  purity?: string;
  weight?: number;
  purchaseRate?: number;
  makingCharges?: number;
  taxAmount?: number;
  totalCost: number;
  amountPaid: number;
  outstandingBalance: number;
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export type ExpenseCategory =
  | 'daily'
  | 'rent'
  | 'salaries'
  | 'electricity'
  | 'marketing'
  | 'repairs'
  | 'transport'
  | 'other';

export interface Expense {
  id: string;
  shopId: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  paymentMethod: string;
  expenseDate: string;
  isRecurring: boolean;
  recurringInterval?: string;
  receiptRef?: string;
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp | Date;
}

export interface NotificationItem {
  id: string;
  shopId: string;
  type: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  isDismissed: boolean;
  targetModule?: ModuleKey;
  createdAt?: Timestamp | Date;
}

export interface AuditLog {
  id: string;
  shopId: string;
  action: string;
  module: string;
  entityId?: string;
  summary: string;
  actorUid: string;
  actorName?: string;
  actorRole?: string;
  createdAt?: Timestamp | Date;
}
