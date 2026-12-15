import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Gem,
  LogOut,
  Receipt,
  Scale,
  Upload,
  UserCheck,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { generateSafeId } from '../lib/math';
import { useApp } from '../context/AppContext';
import { DEFAULT_ROLE_PERMISSIONS, type Shop } from '../types/erp';

const PAYMENT_OPTIONS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Customer Credit'];
const PURITY_OPTIONS = ['24K (999)', '22K (916)', '20K (833)', '18K (750)', '14K (585)', 'Silver 999', 'Silver 925'];

export const ShopSetupWizard: React.FC = () => {
  const {
    user,
    userProfile,
    pendingInvites,
    acceptInvite,
    refreshUserAndShop,
    notify,
    logout,
  } = useApp();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Identity
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState(
    userProfile?.displayName || user?.displayName || ''
  );
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [logoDataUrl, setLogoDataUrl] = useState('');

  // Step 2: Address & Tax
  const [address, setAddress] = useState('');
  const [stateName, setStateName] = useState('Maharashtra');
  const [pincode, setPincode] = useState('');
  const [gstin, setGstin] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [financialYear, setFinancialYear] = useState('2026-2027');

  // Step 3: Rates, GST & Purities
  const [gstEnabled, setGstEnabled] = useState(true);
  const [cgstRate, setCgstRate] = useState('1.5');
  const [sgstRate, setSgstRate] = useState('1.5');
  const [igstRate, setIgstRate] = useState('3');
  const [selectedPayments, setSelectedPayments] = useState<string[]>([
    'Cash',
    'UPI',
    'Card',
    'Bank Transfer',
  ]);
  const [selectedPurities, setSelectedPurities] = useState<string[]>([
    '24K (999)',
    '22K (916)',
    '18K (750)',
    'Silver 999',
  ]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 120 * 1024) {
      notify({
        type: 'error',
        title: 'Logo too large',
        description: 'Please upload an image under 120 KB for fast PDF rendering.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (reader.result.length > 180000) {
          notify({
            type: 'error',
            title: 'Encoded logo exceeds size limit',
            description: 'Please upload a smaller compressed PNG or JPG logo.',
          });
          return;
        }
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleItem = (list: string[], setList: (v: string[]) => void, item: string) => {
    if (list.includes(item)) {
      if (list.length > 1) setList(list.filter((x) => x !== item));
    } else {
      setList([...list, item]);
    }
  };

  const handleCompleteSetup = async () => {
    if (!user) return;
    if (!shopName.trim() || !ownerName.trim() || !address.trim() || phone.trim().length < 5 || !stateName.trim()) {
      notify({
        type: 'error',
        title: 'Valid required fields missing',
        description: 'Please enter Shop Name, Owner Name, Phone (5+ digits), State, and Address.',
      });
      return;
    }

    setSubmitting(true);
    const shopId = generateSafeId('shop');
    const nowIso = new Date().toISOString();

    const newShop: Omit<Shop, 'createdAt' | 'updatedAt'> = {
      id: shopId,
      ownerId: user.uid,
      name: shopName.trim().slice(0, 140),
      appName: shopName.trim().slice(0, 100),
      ownerName: ownerName.trim().slice(0, 120),
      logoDataUrl: (logoDataUrl || '').slice(0, 180000),
      address: address.trim().slice(0, 300),
      phone: phone.trim().slice(0, 30),
      email: email.trim().slice(0, 160),
      gstin: gstin.trim().toUpperCase().slice(0, 20),
      state: (stateName.trim() || 'India').slice(0, 80),
      pincode: pincode.trim().slice(0, 16),
      currency: (currency.trim() || 'INR').slice(0, 10),
      invoicePrefix: (invoicePrefix.trim().toUpperCase() || 'INV').slice(0, 16),
      nextInvoiceSeq: 1,
      financialYear: financialYear.trim().slice(0, 24),
      gstEnabled,
      cgstRate: Math.max(0, Math.min(50, parseFloat(cgstRate) || 0)),
      sgstRate: Math.max(0, Math.min(50, parseFloat(sgstRate) || 0)),
      igstRate: Math.max(0, Math.min(50, parseFloat(igstRate) || 0)),
      makingGstRate: 5,
      defaultPaymentMethods: selectedPayments.slice(0, 12),
      puritySettings: selectedPurities.slice(0, 15),
      pricingFormula: {
        wastageBase: 'net_weight',
        makingOnWastage: false,
        roundOffMode: 'nearest_1',
        interstateIgstDefault: false,
        maxSalespersonDiscountPercent: 5,
      },
      branding: {
        primaryColor: '#9E7430',
        accentColor: '#1C1917',
        invoiceTemplate: 'classic_luxury',
        invoiceFooterText: `Thank you for choosing ${shopName.trim()}.`.slice(0, 300),
        termsAndConditions: 'Goods once sold will be exchanged as per prevailing store policy. Subject to local jurisdiction.',
        returnPolicy: '100% value exchange on hallmarked gold ornaments.',
        showCreatorAttributionOnPdf: true,
        upiId: '',
      },
      activeRates: {
        gold24kMarket: 0,
        gold24kShop: 0,
        gold22kShop: 0,
        gold20kShop: 0,
        gold18kShop: 0,
        gold14kShop: 0,
        silverMarket: 0,
        silverShop: 0,
        platinumShop: 0,
        source: 'manual',
        updatedByName: ownerName.trim().slice(0, 120),
        updatedAtIso: nowIso,
      },
      notificationsConfig: {
        lowStockAlerts: true,
        paymentReminders: true,
        repairDueAlerts: true,
        rateUpdateReminderHours: 24,
      },
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'shops', shopId), {
        ...newShop,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'shops', shopId, 'members', user.uid), {
        uid: user.uid,
        shopId,
        name: ownerName.trim().slice(0, 120),
        email: (user.email || email).toLowerCase().slice(0, 160),
        role: 'owner',
        permissions: DEFAULT_ROLE_PERMISSIONS.owner,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', user.uid), {
        activeShopId: shopId,
        displayName: ownerName.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      notify({
        type: 'success',
        title: `${shopName.trim()} is ready`,
        description: 'Next step: enter today’s gold & silver rates in Metal Rates.',
      });
      await refreshUserAndShop();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0E0D] text-[#141311] dark:text-[#F5F1E8] py-8 px-4 sm:px-8">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-[#CFA75E] dark:text-[#141311] flex items-center justify-center">
              <Gem className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-semibold">
                Atelier Onboarding
              </h1>
              <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                Configure your authentic store profile, tax rules & invoice setup
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 text-xs text-[#6F6A62] dark:text-[#A49D92] hover:text-[#141311] dark:hover:text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>

        {/* Pending Staff Invites Card */}
        {pendingInvites.length > 0 && (
          <div className="mb-6 bg-white dark:bg-[#171614] border border-[#9E7430]/50 rounded-xl p-6">
            <div className="flex items-center gap-2 text-[#9E7430] dark:text-[#CFA75E] mb-3">
              <UserCheck className="w-4 h-4" />
              <h2 className="text-sm font-semibold">
                Pending Staff Invitations for {user?.email}
              </h2>
            </div>
            <div className="space-y-3">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-[#FAF8F4] dark:bg-[#1E1C19] border border-[#E7E1D6] dark:border-[#2A2722]"
                >
                  <div>
                    <p className="text-sm font-semibold">{inv.shopName}</p>
                    <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                      Assigned Role: {inv.role.replace('_', ' ').toUpperCase()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void acceptInvite(inv)}
                    className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
                  >
                    Accept & Enter Shop
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stepper Header */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          {[
            { n: 1, label: 'Store Identity', icon: Building2 },
            { n: 2, label: 'Location & Billing', icon: Receipt },
            { n: 3, label: 'Tax & Purities', icon: Scale },
          ].map(({ n, label, icon: Icon }) => {
            const active = step === n;
            const done = step > n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => {
                  if (n < step) setStep(n as 1 | 2 | 3);
                }}
                className={`flex items-center gap-2.5 p-3.5 rounded-xl border text-left transition cursor-pointer ${
                  active
                    ? 'border-[#9E7430] bg-white dark:bg-[#171614]'
                    : done
                      ? 'border-emerald-700/30 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-[#E7E1D6] dark:border-[#2A2722] bg-white/60 dark:bg-[#171614]/60 opacity-70'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-medium shrink-0 ${
                    done
                      ? 'bg-emerald-700 text-white'
                      : active
                        ? 'bg-[#9E7430] text-white'
                        : 'bg-[#E7E1D6] dark:bg-[#2A2722]'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92]">
                    Step 0{n}
                  </p>
                  <p className="text-xs font-semibold truncate">{label}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Form Card */}
        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 sm:p-8">
          {step === 1 && (
            <div className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Jewellery Shop Name *
                  </label>
                  <input
                    type="text"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="e.g. Ratna Heritage Jewellers"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Owner / Proprietor Name *
                  </label>
                  <input
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Full name"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Business Phone *
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Business Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contact@yourshop.com"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Shop Logo (Optional — used on PDF invoices)
                </label>
                <div className="flex items-center gap-4">
                  {logoDataUrl ? (
                    <img
                      src={logoDataUrl}
                      alt="Shop logo preview"
                      className="w-16 h-16 rounded-lg object-contain border border-[#E7E1D6] dark:border-[#2A2722] p-1 bg-white"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-lg border border-dashed border-[#D8CEBE] dark:border-[#342F28] flex items-center justify-center text-[#8A8378]">
                      <Gem className="w-5 h-5" />
                    </div>
                  )}
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs font-medium hover:border-[#9E7430] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload PNG / JPG (&le;120KB)</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="flex justify-end pt-4 border-t border-[#E7E1D6] dark:border-[#2A2722]">
                <button
                  type="button"
                  onClick={() => {
                    if (!shopName.trim() || !ownerName.trim() || !phone.trim()) {
                      notify({
                        type: 'error',
                        title: 'Please fill shop name, owner name, and phone',
                      });
                      return;
                    }
                    setStep(2);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium cursor-pointer"
                >
                  Continue
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Showroom Full Address *
                </label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Shop No., Street, Market / Landmark, City"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm focus:outline-none focus:border-[#9E7430]"
                />
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5">State *</label>
                  <input
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5">Pincode</label>
                  <input
                    type="text"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    placeholder="400002"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="27AAAAA0000A1Z5"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1.5">Currency</label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-sm"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="AED">AED</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Invoice Prefix *
                  </label>
                  <input
                    type="text"
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                    placeholder="RHJ"
                    maxLength={12}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Financial Year
                  </label>
                  <input
                    type="text"
                    value={financialYear}
                    onChange={(e) => setFinancialYear(e.target.value)}
                    placeholder="2026-2027"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono focus:outline-none focus:border-[#9E7430]"
                  />
                </div>
              </div>

              <div className="flex justify-between pt-4 border-t border-[#E7E1D6] dark:border-[#2A2722]">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-sm font-medium cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!address.trim() || !stateName.trim()) {
                      notify({
                        type: 'error',
                        title: 'Address and State are required',
                      });
                      return;
                    }
                    setStep(3);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium cursor-pointer"
                >
                  Continue
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between p-4 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722]">
                <div>
                  <p className="text-sm font-semibold">Enable GST Tax Calculation</p>
                  <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
                    Standard Indian jewellery GST is 3% (1.5% CGST + 1.5% SGST). Consult your tax advisor to confirm applicability.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={gstEnabled}
                  onChange={(e) => setGstEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#9E7430] cursor-pointer"
                />
              </div>

              {gstEnabled && (
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1.5">CGST (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={cgstRate}
                      onChange={(e) => setCgstRate(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5">SGST (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={sgstRate}
                      onChange={(e) => setSgstRate(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5">IGST (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={igstRate}
                      onChange={(e) => setIgstRate(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-medium mb-2">Default Payment Methods</p>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_OPTIONS.map((pm) => {
                    const active = selectedPayments.includes(pm);
                    return (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => toggleItem(selectedPayments, setSelectedPayments, pm)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                          active
                            ? 'border-[#9E7430] bg-[#9E7430]/10 text-[#9E7430] dark:text-[#CFA75E]'
                            : 'border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]'
                        }`}
                      >
                        {pm}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium mb-2">Active Gold & Silver Purities</p>
                <div className="flex flex-wrap gap-2">
                  {PURITY_OPTIONS.map((pur) => {
                    const active = selectedPurities.includes(pur);
                    return (
                      <button
                        key={pur}
                        type="button"
                        onClick={() => toggleItem(selectedPurities, setSelectedPurities, pur)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                          active
                            ? 'border-[#9E7430] bg-[#9E7430]/10 text-[#9E7430] dark:text-[#CFA75E]'
                            : 'border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]'
                        }`}
                      >
                        {pur}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-between pt-4 border-t border-[#E7E1D6] dark:border-[#2A2722]">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-sm font-medium cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCompleteSetup()}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  {submitting ? 'Provisioning Shop...' : 'Launch Jewellery ERP'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
