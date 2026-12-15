import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  Languages,
  Moon,
  Send,
  Shield,
  Sliders,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { sendPasswordResetEmail, updateProfile } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { generateSafeId } from '../lib/math';
import { generateBusinessReportPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import {
  DEFAULT_ROLE_PERMISSIONS,
  type PricingFormulaConfig,
  type StaffInvite,
  type StaffRole,
} from '../types/erp';

type SettingsTab = 'business' | 'team' | 'audit' | 'backup' | 'docs';

export const SettingsView: React.FC = () => {
  const {
    shop,
    user,
    userProfile,
    role,
    language,
    theme,
    setLanguage,
    setTheme,
    members,
    sentInvites,
    auditLogs,
    products,
    customers,
    invoices,
    oldGoldExchanges,
    customOrders,
    repairs,
    karigars,
    karigarJobs,
    suppliers,
    purchases,
    expenses,
    metalRates,
    notify,
    logAudit,
    refreshUserAndShop,
    logout,
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>('business');
  const isOwner = role === 'owner';

  // Business & Tax Form
  const [name, setName] = useState(shop?.name || '');
  const [ownerName, setOwnerName] = useState(shop?.ownerName || '');
  const [phone, setPhone] = useState(shop?.phone || '');
  const [email, setEmail] = useState(shop?.email || '');
  const [gstin, setGstin] = useState(shop?.gstin || '');
  const [address, setAddress] = useState(shop?.address || '');
  const [stateName, setStateName] = useState(shop?.state || '');
  const [pincode, setPincode] = useState(shop?.pincode || '');
  const [currency, setCurrency] = useState(shop?.currency || 'INR');
  const [invoicePrefix, setInvoicePrefix] = useState(shop?.invoicePrefix || 'INV');
  const [financialYear, setFinancialYear] = useState(shop?.financialYear || '2025-26');
  const [gstEnabled, setGstEnabled] = useState(shop?.gstEnabled ?? true);
  const [cgstRate, setCgstRate] = useState(String(shop?.cgstRate ?? 1.5));
  const [sgstRate, setSgstRate] = useState(String(shop?.sgstRate ?? 1.5));
  const [igstRate, setIgstRate] = useState(String(shop?.igstRate ?? 3));
  const [makingGstRate, setMakingGstRate] = useState(String(shop?.makingGstRate ?? 5));
  const [paymentMethodsStr, setPaymentMethodsStr] = useState(
    (shop?.defaultPaymentMethods || ['Cash', 'UPI', 'Card', 'Bank Transfer']).join(', ')
  );
  const [puritiesStr, setPuritiesStr] = useState(
    (shop?.puritySettings || ['24K', '22K', '20K', '18K', '14K', '999 Silver', '925 Sterling']).join(', ')
  );
  const [wastageBase, setWastageBase] = useState<PricingFormulaConfig['wastageBase']>(
    shop?.pricingFormula?.wastageBase || 'net_weight'
  );
  const [makingOnWastage, setMakingOnWastage] = useState(
    shop?.pricingFormula?.makingOnWastage ?? false
  );
  const [roundOffMode, setRoundOffMode] = useState<PricingFormulaConfig['roundOffMode']>(
    shop?.pricingFormula?.roundOffMode || 'nearest_1'
  );
  const [interstateIgstDefault, setInterstateIgstDefault] = useState(
    shop?.pricingFormula?.interstateIgstDefault ?? false
  );
  const [maxSalespersonDiscount, setMaxSalespersonDiscount] = useState(
    String(shop?.pricingFormula?.maxSalespersonDiscountPercent ?? 5)
  );
  const [lowStockAlerts, setLowStockAlerts] = useState(
    shop?.notificationsConfig?.lowStockAlerts ?? true
  );
  const [paymentReminders, setPaymentReminders] = useState(
    shop?.notificationsConfig?.paymentReminders ?? true
  );
  const [repairDueAlerts, setRepairDueAlerts] = useState(
    shop?.notificationsConfig?.repairDueAlerts ?? true
  );
  const [savingBusiness, setSavingBusiness] = useState(false);

  // Team Invite Form
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<StaffRole, 'owner'>>('salesperson');
  const [sendingInvite, setSendingInvite] = useState(false);

  // Audit Filter
  const [auditSearch, setAuditSearch] = useState('');

  // Profile & Backup
  const [profileName, setProfileName] = useState(
    userProfile?.displayName || user?.displayName || ''
  );
  const [profilePhone, setProfilePhone] = useState(userProfile?.phone || '');
  const [restoring, setRestoring] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter(
      (a) =>
        !q ||
        a.module.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        (a.actorName || '').toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !isOwner) return;
    if (!name.trim() || !ownerName.trim() || phone.trim().length < 5 || !address.trim() || !stateName.trim()) {
      notify({
        type: 'error',
        title: 'Valid required shop details missing',
        description: 'Shop name, owner name, phone (5+ chars), state, and address are required.',
      });
      return;
    }
    setSavingBusiness(true);
    try {
      await updateDoc(doc(db, 'shops', shop.id), {
        name: name.trim().slice(0, 140),
        ownerName: ownerName.trim().slice(0, 120),
        phone: phone.trim().slice(0, 30),
        email: email.trim().slice(0, 160),
        gstin: gstin.trim().toUpperCase().slice(0, 20),
        address: address.trim().slice(0, 300),
        state: stateName.trim().slice(0, 80),
        pincode: pincode.trim().slice(0, 16),
        currency: (currency.trim() || 'INR').slice(0, 10),
        invoicePrefix: (invoicePrefix.trim().toUpperCase() || 'INV').slice(0, 16),
        financialYear: financialYear.trim().slice(0, 24),
        gstEnabled,
        cgstRate: Math.max(0, Math.min(50, Number(cgstRate) || 0)),
        sgstRate: Math.max(0, Math.min(50, Number(sgstRate) || 0)),
        igstRate: Math.max(0, Math.min(50, Number(igstRate) || 0)),
        makingGstRate: Math.max(0, Math.min(50, Number(makingGstRate) || 0)),
        defaultPaymentMethods: paymentMethodsStr
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 12),
        puritySettings: puritiesStr
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 15),
        pricingFormula: {
          wastageBase,
          makingOnWastage,
          roundOffMode,
          interstateIgstDefault,
          maxSalespersonDiscountPercent: Math.max(0, Math.min(100, Number(maxSalespersonDiscount) || 0)),
        },
        notificationsConfig: {
          lowStockAlerts,
          paymentReminders,
          repairDueAlerts,
          rateUpdateReminderHours: shop.notificationsConfig?.rateUpdateReminderHours ?? 24,
        },
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        action: 'update',
        module: 'settings',
        entityId: shop.id,
        summary: 'Updated shop GST, invoicing, and pricing formula configuration',
      });
      notify({ type: 'success', title: 'Business & Tax configuration updated' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}`);
    } finally {
      setSavingBusiness(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user || !isOwner) return;
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!inviteName.trim() || !cleanEmail.includes('@')) {
      notify({ type: 'error', title: 'Enter a valid staff name and email address' });
      return;
    }
    setSendingInvite(true);
    const id = generateSafeId('inv');
    try {
      await setDoc(doc(db, 'invites', id), {
        id,
        shopId: shop.id,
        shopName: shop.name,
        email: cleanEmail,
        name: inviteName.trim(),
        role: inviteRole,
        permissions: DEFAULT_ROLE_PERMISSIONS[inviteRole],
        status: 'pending',
        invitedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        action: 'invite',
        module: 'settings',
        entityId: id,
        summary: `Invited ${inviteName.trim()} (${cleanEmail}) as ${inviteRole}`,
      });
      notify({
        type: 'success',
        title: 'Staff invite created',
        description: `When ${cleanEmail} signs in with a verified account, they can accept the invite automatically.`,
      });
      setInviteName('');
      setInviteEmail('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `invites/${id}`);
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRevokeInvite = async (inv: StaffInvite) => {
    if (!isOwner) return;
    try {
      await updateDoc(doc(db, 'invites', inv.id), {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
      notify({ type: 'info', title: `Invite revoked for ${inv.email}` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `invites/${inv.id}`);
    }
  };

  const handleUpdateMemberRole = async (
    uid: string,
    memberName: string,
    nextRole: StaffRole,
    nextStatus: 'active' | 'suspended'
  ) => {
    if (!shop?.id || !isOwner) return;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'members', uid), {
        name: memberName,
        role: nextRole,
        permissions: DEFAULT_ROLE_PERMISSIONS[nextRole],
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        action: 'rbac_update',
        module: 'settings',
        entityId: uid,
        summary: `Updated ${memberName} to role=${nextRole}, status=${nextStatus}`,
      });
      notify({ type: 'success', title: 'Member permissions updated' });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `shops/${shop.id}/members/${uid}`
      );
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profileName.trim()) return;
    try {
      await updateProfile(user, { displayName: profileName.trim() });
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: profileName.trim(),
        phone: profilePhone.trim(),
        updatedAt: serverTimestamp(),
      });
      await refreshUserAndShop();
      notify({ type: 'success', title: 'User profile updated' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handlePasswordReset = async () => {
    if (!user?.email) return;
    try {
      await sendPasswordResetEmail(auth, user.email);
      notify({
        type: 'success',
        title: 'Password reset email sent',
        description: `Check ${user.email} for the reset link.`,
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Could not send reset email',
        description: err instanceof Error ? err.message : 'Check Firebase Auth setup.',
      });
    }
  };

  const handleExportFullBackup = () => {
    if (!shop) return;
    const bundle = {
      exportedAt: new Date().toISOString(),
      version: '1.0',
      shopId: shop.id,
      shop,
      collections: {
        products,
        customers,
        invoices,
        oldGoldExchanges,
        customOrders,
        repairs,
        karigars,
        karigarJobs,
        suppliers,
        purchases,
        expenses,
        metalRates,
      },
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${shop.name.replace(/\s+/g, '_')}_ERP_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify({ type: 'success', title: 'Complete shop JSON backup downloaded' });
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !shop?.id || !user || !isOwner) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        collections?: Record<string, Array<Record<string, unknown>>>;
      };
      if (!parsed.collections) {
        throw new Error('Invalid backup structure (missing collections object).');
      }

      const targetCols = [
        'products',
        'customers',
        'suppliers',
        'karigars',
        'customOrders',
        'repairs',
      ] as const;

      let restored = 0;
      const batch = writeBatch(db);
      for (const colKey of targetCols) {
        const items = parsed.collections[colKey];
        if (!Array.isArray(items)) continue;
        for (const item of items.slice(0, 60)) {
          const rid = String(item.id || generateSafeId(colKey.slice(0, 3))).replace(
            /[^a-zA-Z0-9_-]/g,
            ''
          );
          const { createdAt: _c, updatedAt: _u, ...rest } = item;
          batch.set(
            doc(db, 'shops', shop.id, colKey, rid),
            {
              ...rest,
              id: rid,
              shopId: shop.id,
              ...(colKey !== 'suppliers' && colKey !== 'karigars'
                ? { createdBy: user.uid }
                : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          restored++;
        }
      }

      await batch.commit();
      await logAudit({
        action: 'restore_backup',
        module: 'settings',
        summary: `Restored ${restored} master records from JSON backup`,
      });
      notify({
        type: 'success',
        title: `Restored ${restored} records safely`,
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Restore failed',
        description: err instanceof Error ? err.message : 'Invalid JSON backup file.',
      });
    } finally {
      setRestoring(false);
      e.target.value = '';
    }
  };

  const handleDeleteShopData = async () => {
    if (!shop?.id || !isOwner || deleteConfirmText !== shop.name) return;
    try {
      const subCols = [
        'products',
        'customers',
        'invoices',
        'oldGoldExchanges',
        'customOrders',
        'repairs',
        'karigars',
        'karigarJobs',
        'suppliers',
        'purchases',
        'expenses',
        'notifications',
      ];
      for (const colName of subCols) {
        const snap = await getDocs(collection(db, 'shops', shop.id, colName));
        for (const d of snap.docs) {
          await deleteDoc(d.ref);
        }
      }
      await deleteDoc(doc(db, 'shops', shop.id));
      if (user) {
        await updateDoc(doc(db, 'users', user.uid), {
          activeShopId: '',
          updatedAt: serverTimestamp(),
        });
      }
      notify({ type: 'info', title: 'Shop data deleted' });
      await logout();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shops/${shop.id}`);
    }
  };

  const exportAuditCsv = () => {
    const rows = filteredAudit.map((a) =>
      [
        a.module,
        a.action,
        `"${a.summary.replace(/"/g, '""')}"`,
        a.actorName || '',
        a.actorRole || '',
      ].join(',')
    );
    const csv = ['Module,Action,Summary,Actor,Role', ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AuditLogs_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
          Settings, RBAC &amp; Documentation
        </h1>
        <p className="text-sm text-[#6F6A62] dark:text-[#A49D92] mt-1">
          Configure tax formulas, staff permissions, immutable audit trails, backups, and setup docs.
        </p>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-2 border-b border-[#E7E1D6] dark:border-[#2A2722] pb-3">
        {(
          [
            ['business', 'Business & Tax', Sliders],
            ['team', 'Team & RBAC', Users],
            ['audit', 'Audit Logs', Shield],
            ['backup', 'Backup & Account', Database],
            ['docs', 'Setup & Delivery Guide', BookOpen],
          ] as Array<[SettingsTab, string, React.ComponentType<{ className?: string }>]>
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition ${
              tab === key
                ? 'bg-[#141311] text-white dark:bg-[#CFA75E] dark:text-[#141311]'
                : 'bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62] dark:text-[#A49D92]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* 1. BUSINESS, GST & FORMULA */}
      {tab === 'business' && (
        <form
          onSubmit={handleSaveBusiness}
          className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-6 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-medium mb-1">Shop Name *</label>
              <input
                disabled={!isOwner}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Owner Name *</label>
              <input
                disabled={!isOwner}
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">GSTIN</label>
              <input
                disabled={!isOwner}
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Phone *</label>
              <input
                disabled={!isOwner}
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Email</label>
              <input
                disabled={!isOwner}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">State &amp; Pincode</label>
              <div className="flex gap-2">
                <input
                  disabled={!isOwner}
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
                <input
                  disabled={!isOwner}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  className="w-24 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Address *</label>
            <input
              disabled={!isOwner}
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-[#E7E1D6] dark:border-[#2A2722]">
            <div>
              <label className="block font-medium mb-1">Currency</label>
              <input
                disabled={!isOwner}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Invoice Prefix</label>
              <input
                disabled={!isOwner}
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Financial Year</label>
              <input
                disabled={!isOwner}
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                <input
                  disabled={!isOwner}
                  type="checkbox"
                  checked={gstEnabled}
                  onChange={(e) => setGstEnabled(e.target.checked)}
                />
                Enable GST Billing
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium mb-1">CGST (%)</label>
              <input
                disabled={!isOwner}
                type="number"
                step="0.1"
                value={cgstRate}
                onChange={(e) => setCgstRate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">SGST (%)</label>
              <input
                disabled={!isOwner}
                type="number"
                step="0.1"
                value={sgstRate}
                onChange={(e) => setSgstRate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">IGST (%)</label>
              <input
                disabled={!isOwner}
                type="number"
                step="0.1"
                value={igstRate}
                onChange={(e) => setIgstRate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Job-Work / Making GST (%)</label>
              <input
                disabled={!isOwner}
                type="number"
                step="0.1"
                value={makingGstRate}
                onChange={(e) => setMakingGstRate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
              />
            </div>
          </div>

          {/* Jewellery Calculation Formula */}
          <div className="pt-3 border-t border-[#E7E1D6] dark:border-[#2A2722] space-y-3">
            <p className="font-semibold text-sm">Jewellery Pricing &amp; Calculation Engine</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-medium mb-1">Wastage Calculation Base</label>
                <select
                  disabled={!isOwner}
                  value={wastageBase}
                  onChange={(e) =>
                    setWastageBase(e.target.value as PricingFormulaConfig['wastageBase'])
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                >
                  <option value="net_weight">Net Weight (Standard)</option>
                  <option value="gross_weight">Gross Weight</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Invoice Round-off</label>
                <select
                  disabled={!isOwner}
                  value={roundOffMode}
                  onChange={(e) =>
                    setRoundOffMode(e.target.value as PricingFormulaConfig['roundOffMode'])
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                >
                  <option value="nearest_1">Nearest 1</option>
                  <option value="nearest_5">Nearest 5</option>
                  <option value="nearest_10">Nearest 10</option>
                  <option value="none">Exact Paise (No Round-off)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Max Salesperson Discount (%)</label>
                <input
                  disabled={!isOwner}
                  type="number"
                  step="0.5"
                  min="0"
                  max="50"
                  value={maxSalespersonDiscount}
                  onChange={(e) => setMaxSalespersonDiscount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  disabled={!isOwner}
                  type="checkbox"
                  checked={makingOnWastage}
                  onChange={(e) => setMakingOnWastage(e.target.checked)}
                />
                Apply Making Charge on (Net Weight + Wastage)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  disabled={!isOwner}
                  type="checkbox"
                  checked={interstateIgstDefault}
                  onChange={(e) => setInterstateIgstDefault(e.target.checked)}
                />
                Default to IGST on new bills
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Payment Modes (comma separated)</label>
              <input
                disabled={!isOwner}
                value={paymentMethodsStr}
                onChange={(e) => setPaymentMethodsStr(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Purity Presets (comma separated)</label>
              <input
                disabled={!isOwner}
                value={puritiesStr}
                onChange={(e) => setPuritiesStr(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-2 border-t border-[#E7E1D6] dark:border-[#2A2722]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                disabled={!isOwner}
                type="checkbox"
                checked={lowStockAlerts}
                onChange={(e) => setLowStockAlerts(e.target.checked)}
              />
              Low-stock alerts
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                disabled={!isOwner}
                type="checkbox"
                checked={paymentReminders}
                onChange={(e) => setPaymentReminders(e.target.checked)}
              />
              Customer payment due alerts
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                disabled={!isOwner}
                type="checkbox"
                checked={repairDueAlerts}
                onChange={(e) => setRepairDueAlerts(e.target.checked)}
              />
              Repair due alerts
            </label>
          </div>

          {isOwner && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingBusiness}
                className="px-5 py-2.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
              >
                {savingBusiness ? 'Saving...' : 'Save Configuration'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* 2. TEAM & RBAC */}
      {tab === 'team' && (
        <div className="space-y-6">
          {isOwner && (
            <form
              onSubmit={handleCreateInvite}
              className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-5 space-y-4 text-xs"
            >
              <h2 className="text-sm font-semibold">Invite Staff Member</h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  required
                  placeholder="Staff Full Name"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
                <input
                  required
                  type="email"
                  placeholder="Staff Email Address"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
                <select
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as Exclude<StaffRole, 'owner'>)
                  }
                  className="px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                >
                  <option value="manager">Manager</option>
                  <option value="accountant">Accountant</option>
                  <option value="salesperson">Salesperson</option>
                  <option value="inventory_manager">Inventory Manager</option>
                </select>
                <button
                  type="submit"
                  disabled={sendingInvite}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingInvite ? 'Sending...' : 'Create Invite'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E7E1D6] dark:border-[#2A2722] text-sm font-semibold">
              Active Team Members ({members.length})
            </div>
            <div className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722] text-xs">
              {members.map((m) => (
                <div
                  key={m.uid}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold flex items-center gap-2">
                      <UserCheck className="w-3.5 h-3.5 text-[#9E7430]" />
                      {m.name}
                    </p>
                    <p className="text-[#6F6A62] dark:text-[#A49D92]">{m.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isOwner && m.uid !== shop?.ownerId ? (
                      <>
                        <select
                          value={m.role}
                          onChange={(e) =>
                            void handleUpdateMemberRole(
                              m.uid,
                              m.name,
                              e.target.value as StaffRole,
                              m.status
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614]"
                        >
                          <option value="manager">Manager</option>
                          <option value="accountant">Accountant</option>
                          <option value="salesperson">Salesperson</option>
                          <option value="inventory_manager">Inventory Manager</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateMemberRole(
                              m.uid,
                              m.name,
                              m.role,
                              m.status === 'active' ? 'suspended' : 'active'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
                        >
                          {m.status === 'active' ? 'Suspend' : 'Reactivate'}
                        </button>
                      </>
                    ) : (
                      <span className="font-mono uppercase text-[#9E7430]">
                        {m.role} · {m.status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {isOwner && sentInvites.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E7E1D6] dark:border-[#2A2722] text-sm font-semibold">
                Staff Invitations ({sentInvites.length})
              </div>
              <div className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722] text-xs">
                {sentInvites.map((inv) => (
                  <div key={inv.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">
                        {inv.name} · <span className="text-[#8A8378]">{inv.email}</span>
                      </p>
                      <p className="text-[11px] text-[#6F6A62]">
                        Role: {inv.role} · Status: {inv.status}
                      </p>
                    </div>
                    {inv.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv)}
                        className="text-red-600 hover:underline cursor-pointer"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter audit trail by module, action, or staff..."
              className="px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs w-72"
            />
            <div className="flex flex-wrap items-center gap-2">
              {shop && (
                <button
                  type="button"
                  onClick={() =>
                    generateBusinessReportPdf(
                      'Shop Audit Trail Log',
                      ['Module', 'Action', 'Summary', 'Actor', 'Role'],
                      filteredAudit.map((a) => [
                        a.module.toUpperCase(),
                        a.action,
                        a.summary,
                        a.actorName || '—',
                        a.actorRole || '—',
                      ]),
                      shop
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#9E7430]" />
                  Export Audit PDF
                </button>
              )}
              <button
                type="button"
                onClick={exportAuditCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-white dark:bg-[#171614] text-xs font-medium cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Audit CSV
              </button>
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] overflow-x-auto">
            {filteredAudit.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8A8378]">
                No audit entries available for your role or filter.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-[#FAF8F4] dark:bg-[#1E1C19] border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]">
                  <tr>
                    <th className="px-4 py-3 text-left">Module</th>
                    <th className="px-4 py-3 text-left">Action</th>
                    <th className="px-4 py-3 text-left">Summary</th>
                    <th className="px-4 py-3 text-left">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                  {filteredAudit.map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 capitalize font-medium">{log.module}</td>
                      <td className="px-4 py-2.5 font-mono">{log.action}</td>
                      <td className="px-4 py-2.5">{log.summary}</td>
                      <td className="px-4 py-2.5 text-[#6F6A62]">
                        {log.actorName} ({log.actorRole})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 4. BACKUP, PREFERENCES & ACCOUNT */}
      {tab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {/* Preferences & Profile */}
          <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-5">
            <h2 className="text-sm font-semibold">Personal Profile &amp; Preferences</h2>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void setLanguage(language === 'en' ? 'hi' : 'en')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
              >
                <Languages className="w-4 h-4 text-[#9E7430]" />
                Language: {language === 'en' ? 'English' : 'हिन्दी (Hindi)'}
              </button>
              <button
                type="button"
                onClick={() => void setTheme(theme === 'light' ? 'dark' : 'light')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-[#CFA75E]" />}
                Theme: {theme === 'light' ? 'Warm Ivory Light' : 'Obsidian Dark'}
              </button>
            </div>

            <form onSubmit={handleUpdateProfile} className="space-y-3 pt-2 border-t border-[#E7E1D6] dark:border-[#2A2722]">
              <div>
                <label className="block font-medium mb-1">Display Name</label>
                <input
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Personal Phone</label>
                <input
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  Update Profile
                </button>
                <button
                  type="button"
                  onClick={() => void handlePasswordReset()}
                  className="px-4 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer"
                >
                  Send Password Reset Email
                </button>
              </div>
            </form>
          </div>

          {/* Backup, Restore & Danger Zone */}
          <div className="space-y-4">
            <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-4">
              <h2 className="text-sm font-semibold">Full Shop JSON Backup &amp; Restore</h2>
              <p className="text-[#6F6A62] dark:text-[#A49D92]">
                Export your entire inventory, customers, invoices, old gold, repairs, karigars, and expenses as portable JSON, or restore master catalogues.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleExportFullBackup}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Export Complete Backup
                </button>
                {shop && (
                  <button
                    type="button"
                    onClick={() =>
                      generateBusinessReportPdf(
                        'Shop Master Summary & Record Counts',
                        ['Category / Setting', 'Recorded Value'],
                        [
                          ['Shop Name', shop.name],
                          ['Owner', shop.ownerName],
                          ['GSTIN', shop.gstin || '—'],
                          ['Financial Year', shop.financialYear || '—'],
                          ['Inventory Items', String(products.length)],
                          ['Customers', String(customers.length)],
                          ['Sales Invoices & Quotations', String(invoices.length)],
                          ['Old Gold Exchanges', String(oldGoldExchanges.length)],
                          ['Custom Orders', String(customOrders.length)],
                          ['Repair Jobs', String(repairs.length)],
                          ['Karigars & Jobs', `${karigars.length} artisans / ${karigarJobs.length} jobs`],
                          ['Suppliers & Purchases', `${suppliers.length} suppliers / ${purchases.length} entries`],
                          ['Expense Entries', String(expenses.length)],
                          ['Rate History Entries', String(metalRates.length)],
                        ],
                        shop
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] font-medium cursor-pointer hover:border-[#9E7430]"
                  >
                    <Download className="w-4 h-4 text-[#9E7430]" />
                    Shop Summary PDF
                  </button>
                )}
                {isOwner && (
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] cursor-pointer hover:border-[#9E7430]">
                    <Upload className="w-4 h-4" />
                    {restoring ? 'Restoring...' : 'Restore from JSON'}
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleRestoreBackup}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>

            {isOwner && shop && (
              <div className="rounded-xl bg-white dark:bg-[#171614] border border-red-300 dark:border-red-900/50 p-6 space-y-3">
                <h2 className="text-sm font-semibold text-red-700 dark:text-red-400">
                  Danger Zone: Delete Shop Data
                </h2>
                <p className="text-[#6F6A62] dark:text-[#A49D92]">
                  Type <span className="font-mono font-semibold">{shop.name}</span> to permanently erase this showroom workspace.
                </p>
                <div className="flex gap-2">
                  <input
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Type exact shop name..."
                    className="flex-1 px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-transparent"
                  />
                  <button
                    type="button"
                    disabled={deleteConfirmText !== shop.name}
                    onClick={() => void handleDeleteShopData()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Erase Shop
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. SETUP DOCS & DELIVERY GUIDE */}
      {tab === 'docs' && (
        <div className="rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-6 text-xs leading-relaxed">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E1D6] dark:border-[#2A2722] pb-4">
            <div>
              <h2 className="font-display text-xl font-semibold">
                {shop?.appName || 'Aurelia Atelier'} — Setup &amp; Operations Handbook
              </h2>
              <p className="text-[#6F6A62] dark:text-[#A49D92]">
                Production configuration, Firestore security rules, and verification checklist · Crafted by Jitesh Kumar
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#9E7430]" />
                1. Firebase Auth &amp; Security Enforcement
              </h3>
              <p className="text-[#6F6A62] dark:text-[#A49D92]">
                Ensure Google Sign-In and Email/Password providers are enabled in Firebase Authentication. Every operation enforces verified email sessions, strict shop-scoped RBAC (<span className="font-mono">/shops/&#123;shopId&#125;/members</span>), immutable line items on finalized invoices, and append-only stock/ledger audit trails.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#9E7430]" />
                2. Daily Metal Rates &amp; Billing Accuracy
              </h3>
              <p className="text-[#6F6A62] dark:text-[#A49D92]">
                Update 24K/22K/18K gold and silver rates in Metal Rates each morning before POS billing. Historical invoices preserve the exact rate snapshot used at checkout, and all calculations round deterministically to paise (2 decimals) and milligrams (3 decimals).
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#9E7430]" />
                3. Staff Onboarding via Invites
              </h3>
              <p className="text-[#6F6A62] dark:text-[#A49D92]">
                Owners create staff invites in Settings &rarr; Team &amp; RBAC using the employee&apos;s exact email address. When the staff member signs in and verifies their email, the pending invite banner lets them join the showroom with their assigned role immediately.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#9E7430]" />
                4. Offline PWA &amp; A4 PDF Generation
              </h3>
              <p className="text-[#6F6A62] dark:text-[#A49D92]">
                Install the app to desktop or tablet using the Install button in the top bar. Firestore persistent multi-tab cache keeps catalogues readable offline, while Quotations, Customers, and Expenses queue safely in local draft storage until connectivity returns.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
