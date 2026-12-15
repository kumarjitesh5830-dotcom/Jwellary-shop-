import React, { useState } from 'react';
import { Check, Gem, Palette, RotateCcw, Upload } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { useApp } from '../context/AppContext';
import type { InvoiceTemplateStyle } from '../types/erp';

const TEMPLATE_OPTIONS: Array<{
  key: InvoiceTemplateStyle;
  label: string;
  desc: string;
  previewBg: string;
  previewText: string;
}> = [
  {
    key: 'classic_luxury',
    label: 'Classic Luxury',
    desc: 'Deep obsidian header with champagne gold typography.',
    previewBg: '#141311',
    previewText: '#F5F1E8',
  },
  {
    key: 'minimal_premium',
    label: 'Minimal Premium',
    desc: 'Crisp gallery white header with thin hairline rules.',
    previewBg: '#FFFFFF',
    previewText: '#141311',
  },
  {
    key: 'modern_gold',
    label: 'Modern Gold',
    desc: 'Warm charcoal header paired with antique brass tables.',
    previewBg: '#1C1917',
    previewText: '#CFA75E',
  },
  {
    key: 'traditional_jewellery',
    label: 'Traditional Jewellery',
    desc: 'Heritage burgundy header inspired by royal Indian ateliers.',
    previewBg: '#4A1818',
    previewText: '#FDF6E9',
  },
];

export const BrandingStudioView: React.FC = () => {
  const { shop, role, notify, logAudit } = useApp();

  const [appName, setAppName] = useState(shop?.appName || shop?.name || 'Aurelia Atelier');
  const [shopName, setShopName] = useState(shop?.name || '');
  const [phone, setPhone] = useState(shop?.phone || '');
  const [email, setEmail] = useState(shop?.email || '');
  const [address, setAddress] = useState(shop?.address || '');
  const [logoDataUrl, setLogoDataUrl] = useState(shop?.logoDataUrl || '');
  const [primaryColor, setPrimaryColor] = useState(shop?.branding?.primaryColor || '#141311');
  const [accentColor, setAccentColor] = useState(shop?.branding?.accentColor || '#9E7430');
  const [invoiceTemplate, setInvoiceTemplate] = useState<InvoiceTemplateStyle>(
    shop?.branding?.invoiceTemplate || 'classic_luxury'
  );
  const [upiId, setUpiId] = useState(shop?.branding?.upiId || '');
  const [invoiceFooterText, setInvoiceFooterText] = useState(
    shop?.branding?.invoiceFooterText || 'Thank you for choosing fine craftsmanship.'
  );
  const [termsAndConditions, setTermsAndConditions] = useState(
    shop?.branding?.termsAndConditions ||
      '100% BIS Hallmarked purity guarantee. Subject to local jurisdiction.'
  );
  const [returnPolicy, setReturnPolicy] = useState(
    shop?.branding?.returnPolicy ||
      'Exchange at prevailing metal rate less stone & making deductions.'
  );
  const [showCreatorAttributionOnPdf, setShowCreatorAttributionOnPdf] = useState(
    shop?.branding?.showCreatorAttributionOnPdf !== false
  );
  const [saving, setSaving] = useState(false);

  const isOwner = role === 'owner';

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 125000) {
      notify({
        type: 'error',
        title: 'Logo exceeds 125 KB',
        description: 'Please upload a compact PNG or JPG logo under 125 KB.',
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
            description: 'Please choose a smaller compressed image.',
          });
          return;
        }
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetDefaults = () => {
    setPrimaryColor('#141311');
    setAccentColor('#9E7430');
    setInvoiceTemplate('classic_luxury');
    setInvoiceFooterText('Thank you for choosing fine craftsmanship.');
    setTermsAndConditions('100% BIS Hallmarked purity guarantee. Subject to local jurisdiction.');
    setReturnPolicy('Exchange at prevailing metal rate less stone & making deductions.');
    setShowCreatorAttributionOnPdf(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !isOwner) return;
    if (!shopName.trim() || phone.trim().length < 5 || !address.trim()) {
      notify({
        type: 'error',
        title: 'Required shop fields missing',
        description: 'Shop name, phone (5+ chars), and address cannot be empty.',
      });
      return;
    }

    setSaving(true);
    try {
      await updateDoc(doc(db, 'shops', shop.id), {
        appName: (appName.trim() || shopName.trim()).slice(0, 100),
        name: shopName.trim().slice(0, 140),
        phone: phone.trim().slice(0, 30),
        email: email.trim().slice(0, 160),
        address: address.trim().slice(0, 300),
        logoDataUrl: (logoDataUrl || '').slice(0, 180000),
        branding: {
          primaryColor,
          accentColor,
          invoiceTemplate,
          invoiceFooterText: invoiceFooterText.trim(),
          termsAndConditions: termsAndConditions.trim(),
          returnPolicy: returnPolicy.trim(),
          showCreatorAttributionOnPdf,
          upiId: upiId.trim(),
        },
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        action: 'update',
        module: 'branding',
        entityId: shop.id,
        summary: `Updated shop branding & invoice template (${invoiceTemplate})`,
      });
      notify({ type: 'success', title: 'Branding settings saved' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}`);
    } finally {
      setSaving(false);
    }
  };

  const selectedTpl =
    TEMPLATE_OPTIONS.find((t) => t.key === invoiceTemplate) || TEMPLATE_OPTIONS[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Custom Branding Studio
          </h1>
          <p className="text-sm text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Tailor your boutique identity, A4 PDF invoice design, UPI QR payee, and policy terms.
          </p>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs font-medium cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Palette &amp; Terms
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Form */}
        <form
          onSubmit={handleSave}
          className="xl:col-span-3 rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Workspace / App Title</label>
              <input
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Legal Showroom Name *</label>
              <input
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Showroom Phone *</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Showroom Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Showroom Address *</label>
            <input
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
            />
          </div>

          {/* Logo & Colors */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block font-medium mb-1">Boutique Logo (&lt;150KB)</label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer hover:border-[#9E7430]">
                  <Upload className="w-3.5 h-3.5" />
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl('')}
                    className="text-red-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">Primary Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="w-9 h-9 rounded border border-[#E7E1D6] cursor-pointer"
                />
                <span className="font-mono">{primaryColor}</span>
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">Accent Gold Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="w-9 h-9 rounded border border-[#E7E1D6] cursor-pointer"
                />
                <span className="font-mono">{accentColor}</span>
              </div>
            </div>
          </div>

          {/* Invoice Template Selector */}
          <div>
            <label className="block font-medium mb-2">PDF Invoice Template</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {TEMPLATE_OPTIONS.map((tpl) => {
                const selected = invoiceTemplate === tpl.key;
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => setInvoiceTemplate(tpl.key)}
                    className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                      selected
                        ? 'border-[#9E7430] ring-1 ring-[#9E7430] bg-[#FAF8F4] dark:bg-[#1E1C19]'
                        : 'border-[#E7E1D6] dark:border-[#2A2722]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{tpl.label}</span>
                      {selected && <Check className="w-4 h-4 text-[#9E7430]" />}
                    </div>
                    <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92] mt-1">
                      {tpl.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">UPI ID (Embedded as QR on Invoices)</label>
              <input
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="showroom@okicici"
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Invoice Footer Note</label>
              <input
                value={invoiceFooterText}
                onChange={(e) => setInvoiceFooterText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Terms &amp; Conditions</label>
            <textarea
              rows={2}
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
            />
          </div>

          <div>
            <label className="block font-medium mb-1">Buyback / Exchange Policy</label>
            <textarea
              rows={2}
              value={returnPolicy}
              onChange={(e) => setReturnPolicy(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showCreatorAttributionOnPdf}
              onChange={(e) => setShowCreatorAttributionOnPdf(e.target.checked)}
            />
            <span>Include subtle &ldquo;Crafted by Jitesh Kumar&rdquo; credit in PDF document footer</span>
          </label>

          {isOwner && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
              >
                <Palette className="w-4 h-4" />
                {saving ? 'Applying Branding...' : 'Save Brand Identity'}
              </button>
            </div>
          )}
        </form>

        {/* Live Preview Panel */}
        <div className="xl:col-span-2 space-y-4">
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 space-y-4">
            <h2 className="text-sm font-semibold">Live Invoice Header Preview</h2>
            <div className="rounded-xl overflow-hidden border border-[#E7E1D6] dark:border-[#2A2722] shadow-sm">
              <div
                style={{
                  backgroundColor: selectedTpl.previewBg,
                  color: selectedTpl.previewText,
                }}
                className="p-5 flex items-start justify-between gap-4 border-b border-[#E7E1D6]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {logoDataUrl ? (
                    <img
                      src={logoDataUrl}
                      alt="Logo"
                      className="w-11 h-11 rounded object-contain bg-white/10 p-1 shrink-0"
                    />
                  ) : (
                    <div
                      style={{ backgroundColor: accentColor }}
                      className="w-11 h-11 rounded-lg flex items-center justify-center text-white shrink-0"
                    >
                      <Gem className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-display text-lg font-bold truncate uppercase">
                      {shopName || 'YOUR JEWELLERY HOUSE'}
                    </p>
                    <p className="text-[11px] opacity-80 truncate">{address || 'Showroom Address'}</p>
                    <p className="text-[11px] opacity-80">
                      Tel: {phone || '—'} {shop?.gstin ? `· GSTIN: ${shop.gstin}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p style={{ color: accentColor }} className="text-xs font-bold tracking-wider">
                    TAX INVOICE
                  </p>
                  <p className="text-[11px] font-mono opacity-85 mt-1">
                    {shop?.invoicePrefix || 'INV'}-0001
                  </p>
                </div>
              </div>

              <div className="p-4 bg-white text-[#141311] text-[11px] space-y-3">
                <div className="flex justify-between border-b border-stone-200 pb-2">
                  <span className="font-medium">22K Bridal Necklace (18.450g Net)</span>
                  <span className="font-mono font-semibold">Rs. 1,54,820.00</span>
                </div>
                <div className="text-[10px] text-stone-500 space-y-1">
                  <p>Terms: {termsAndConditions}</p>
                  <p>Exchange: {returnPolicy}</p>
                  {upiId && <p className="font-mono">UPI Pay QR: {upiId}</p>}
                </div>
                <div className="pt-2 border-t border-stone-200 flex items-center justify-between text-[10px] text-stone-400">
                  <span>{invoiceFooterText}</span>
                  {showCreatorAttributionOnPdf && <span>Crafted by Jitesh Kumar</span>}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
