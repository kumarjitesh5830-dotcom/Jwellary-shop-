import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { TRANSLATIONS } from '../lib/i18n';
import { generateSafeId } from '../lib/math';
import {
  enqueueOfflineDraft,
  loadOfflineQueue,
  removeOfflineDraft,
  type OfflineDraftItem,
} from '../lib/offlineQueue';
import { useOnlineStatus } from '../components/PWAInstallButton';
import {
  DEFAULT_ROLE_PERMISSIONS,
  type AppLanguage,
  type AppTheme,
  type AuditLog,
  type Customer,
  type CustomerLedgerEntry,
  type CustomOrder,
  type Expense,
  type Invoice,
  type Karigar,
  type KarigarJob,
  type MetalRateLog,
  type NotificationItem,
  type OldGoldExchange,
  type Product,
  type Purchase,
  type RepairOrder,
  type RolePermissions,
  type Shop,
  type ShopMember,
  type StaffInvite,
  type StaffRole,
  type StockMovement,
  type Supplier,
  type UserProfile,
} from '../types/erp';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface AppContextValue {
  authReady: boolean;
  user: User | null;
  userProfile: UserProfile | null;
  shop: Shop | null;
  shopLoading: boolean;
  member: ShopMember | null;
  role: StaffRole;
  permissions: RolePermissions;
  pendingInvites: StaffInvite[];
  language: AppLanguage;
  theme: AppTheme;
  isOnline: boolean;
  offlineQueue: OfflineDraftItem[];
  t: (typeof TRANSLATIONS)['en'];

  // Live collections
  products: Product[];
  stockMovements: StockMovement[];
  metalRates: MetalRateLog[];
  customers: Customer[];
  customerLedger: CustomerLedgerEntry[];
  invoices: Invoice[];
  oldGoldExchanges: OldGoldExchange[];
  customOrders: CustomOrder[];
  repairs: RepairOrder[];
  karigars: Karigar[];
  karigarJobs: KarigarJob[];
  suppliers: Supplier[];
  purchases: Purchase[];
  expenses: Expense[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  members: ShopMember[];
  sentInvites: StaffInvite[];

  // Actions
  setLanguage: (lang: AppLanguage) => Promise<void>;
  setTheme: (theme: AppTheme) => Promise<void>;
  notify: (msg: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  toasts: ToastMessage[];
  logAudit: (params: {
    action: string;
    module: string;
    entityId?: string;
    summary: string;
  }) => Promise<void>;
  refreshUserAndShop: () => Promise<void>;
  acceptInvite: (invite: StaffInvite) => Promise<void>;
  queueOfflineDraft: (
    kind: OfflineDraftItem['kind'],
    payload: Record<string, unknown>
  ) => void;
  syncOfflineQueue: () => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [shopLoading, setShopLoading] = useState(false);
  const [member, setMember] = useState<ShopMember | null>(null);
  const [pendingInvites, setPendingInvites] = useState<StaffInvite[]>([]);

  const [language, setLanguageState] = useState<AppLanguage>(() => {
    const saved = localStorage.getItem('aurelia_lang');
    return saved === 'hi' ? 'hi' : 'en';
  });

  const [theme, setThemeState] = useState<AppTheme>(() => {
    const saved = localStorage.getItem('aurelia_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const isOnline = useOnlineStatus();
  const [offlineQueue, setOfflineQueue] = useState<OfflineDraftItem[]>(() =>
    loadOfflineQueue()
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Collections
  const [products, setProducts] = useState<Product[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [metalRates, setMetalRates] = useState<MetalRateLog[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerLedger, setCustomerLedger] = useState<CustomerLedgerEntry[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [oldGoldExchanges, setOldGoldExchanges] = useState<OldGoldExchange[]>([]);
  const [customOrders, setCustomOrders] = useState<CustomOrder[]>([]);
  const [repairs, setRepairs] = useState<RepairOrder[]>([]);
  const [karigars, setKarigars] = useState<Karigar[]>([]);
  const [karigarJobs, setKarigarJobs] = useState<KarigarJob[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [members, setMembers] = useState<ShopMember[]>([]);
  const [sentInvites, setSentInvites] = useState<StaffInvite[]>([]);

  // Apply theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('aurelia_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('aurelia_lang', language);
  }, [language]);

  // Apply custom shop branding colors dynamically via CSS variables
  useEffect(() => {
    const root = document.documentElement;
    if (shop?.branding?.primaryColor) {
      root.style.setProperty('--accent-primary', shop.branding.primaryColor);
    }
    if (shop?.branding?.accentColor) {
      root.style.setProperty('--accent-secondary', shop.branding.accentColor);
    }
    if (shop?.appName || shop?.name) {
      document.title = `${shop.appName || shop.name} — Jewellery ERP`;
    }
  }, [shop]);

  const notify = useCallback((msg: Omit<ToastMessage, 'id'>) => {
    const id = generateSafeId('toast');
    setToasts((prev) => [...prev.slice(-4), { ...msg, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const loadShopAndProfile = useCallback(async (currentUser: User) => {
    if (!currentUser.emailVerified) {
      setUserProfile(null);
      setShop(null);
      setMember(null);
      return;
    }

    setShopLoading(true);
    try {
      const userRef = doc(db, 'users', currentUser.uid);
      let profileSnap;
      try {
        profileSnap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${currentUser.uid}`);
      }

      let activeShopId: string | undefined;
      if (profileSnap && profileSnap.exists()) {
        const data = profileSnap.data() as UserProfile;
        setUserProfile(data);
        activeShopId = data.activeShopId;
        if (data.language) setLanguageState(data.language);
        if (data.theme) setThemeState(data.theme);
      } else {
        const newProfile: UserProfile = {
          uid: currentUser.uid,
          email: currentUser.email || '',
          displayName: currentUser.displayName || currentUser.email?.split('@')[0] || 'Owner',
          language: 'en',
          theme: 'light',
        };
        try {
          await setDoc(userRef, {
            ...newProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setUserProfile(newProfile);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}`);
        }
      }

      // Check pending staff invites matching user's email
      if (currentUser.email) {
        try {
          const invQ = query(
            collection(db, 'invites'),
            where('email', '==', currentUser.email.toLowerCase()),
            where('status', '==', 'pending'),
            limit(10)
          );
          const invSnap = await getDocs(invQ);
          setPendingInvites(
            invSnap.docs.map((d) => d.data() as StaffInvite)
          );
        } catch {
          setPendingInvites([]);
        }
      }

      // If no activeShopId on profile, check shops owned by this user
      if (!activeShopId) {
        try {
          const ownedQ = query(
            collection(db, 'shops'),
            where('ownerId', '==', currentUser.uid),
            limit(1)
          );
          const ownedSnap = await getDocs(ownedQ);
          if (!ownedSnap.empty) {
            activeShopId = ownedSnap.docs[0].id;
            await updateDoc(userRef, {
              activeShopId,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'shops');
        }
      }

      if (activeShopId) {
        try {
          const sSnap = await getDoc(doc(db, 'shops', activeShopId));
          if (sSnap.exists()) {
            const shopData = sSnap.data() as Shop;
            setShop(shopData);

            // Load RBAC member record
            const mSnap = await getDoc(
              doc(db, 'shops', activeShopId, 'members', currentUser.uid)
            );
            if (mSnap.exists()) {
              setMember(mSnap.data() as ShopMember);
            } else if (shopData.ownerId === currentUser.uid) {
              const ownerMember: ShopMember = {
                uid: currentUser.uid,
                shopId: activeShopId,
                name: currentUser.displayName || shopData.ownerName,
                email: currentUser.email || '',
                role: 'owner',
                permissions: DEFAULT_ROLE_PERMISSIONS.owner,
                status: 'active',
              };
              setMember(ownerMember);
            }
          } else {
            setShop(null);
            setMember(null);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `shops/${activeShopId}`);
        }
      } else {
        setShop(null);
        setMember(null);
      }
    } finally {
      setShopLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        void loadShopAndProfile(u);
      } else {
        setUserProfile(null);
        setShop(null);
        setMember(null);
        setPendingInvites([]);
      }
    });
    return unsub;
  }, [loadShopAndProfile]);

  const role: StaffRole = useMemo(() => {
    if (member?.role) return member.role;
    if (shop && user && shop.ownerId === user.uid) return 'owner';
    return 'salesperson';
  }, [member, shop, user]);

  const permissions: RolePermissions = useMemo(() => {
    if (member?.permissions) return member.permissions;
    return DEFAULT_ROLE_PERMISSIONS[role];
  }, [member, role]);

  // Live Firestore subscriptions scoped to active shop
  const shopId = shop?.id;
  const isVerified = Boolean(user?.emailVerified);

  useEffect(() => {
    if (!authReady || !user || !isVerified || !shopId) {
      setProducts([]);
      setStockMovements([]);
      setMetalRates([]);
      setCustomers([]);
      setCustomerLedger([]);
      setInvoices([]);
      setOldGoldExchanges([]);
      setCustomOrders([]);
      setRepairs([]);
      setKarigars([]);
      setKarigarJobs([]);
      setSuppliers([]);
      setPurchases([]);
      setExpenses([]);
      setNotifications([]);
      setAuditLogs([]);
      setMembers([]);
      setSentInvites([]);
      return;
    }

    setOfflineQueue(loadOfflineQueue(shopId));

    const unsubs: Array<() => void> = [];

    // Shop root doc live listener
    unsubs.push(
      onSnapshot(
        doc(db, 'shops', shopId),
        (snap) => {
          if (snap.exists()) setShop(snap.data() as Shop);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `shops/${shopId}`)
      )
    );

    const subOrdered = <T,>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      maxRows = 200
    ) => {
      const path = `shops/${shopId}/${colName}`;
      const q = query(
        collection(db, 'shops', shopId, colName),
        orderBy('createdAt', 'desc'),
        limit(maxRows)
      );
      unsubs.push(
        onSnapshot(
          q,
          (snap) => setter(snap.docs.map((d) => d.data() as T)),
          (err) => handleFirestoreError(err, OperationType.LIST, path)
        )
      );
    };

    subOrdered<Product>('products', setProducts, 300);
    subOrdered<StockMovement>('stockMovements', setStockMovements, 150);
    subOrdered<MetalRateLog>('metalRates', setMetalRates, 100);
    subOrdered<Customer>('customers', setCustomers, 300);
    subOrdered<CustomerLedgerEntry>('customerLedger', setCustomerLedger, 200);
    subOrdered<Invoice>('invoices', setInvoices, 300);
    subOrdered<OldGoldExchange>('oldGoldExchanges', setOldGoldExchanges, 150);
    subOrdered<CustomOrder>('customOrders', setCustomOrders, 150);
    subOrdered<RepairOrder>('repairs', setRepairs, 150);
    subOrdered<Karigar>('karigars', setKarigars, 100);
    subOrdered<KarigarJob>('karigarJobs', setKarigarJobs, 150);
    subOrdered<Supplier>('suppliers', setSuppliers, 100);
    subOrdered<Purchase>('purchases', setPurchases, 150);
    subOrdered<NotificationItem>('notifications', setNotifications, 50);
    subOrdered<ShopMember>('members', setMembers, 50);

    // Role-gated collections (only subscribe when role has access in Firestore rules)
    if (['owner', 'manager', 'accountant'].includes(role)) {
      subOrdered<Expense>('expenses', setExpenses, 200);
      subOrdered<AuditLog>('auditLogs', setAuditLogs, 150);
    } else {
      setExpenses([]);
      setAuditLogs([]);
    }

    if (role === 'owner') {
      const invQ = query(
        collection(db, 'invites'),
        where('shopId', '==', shopId),
        limit(50)
      );
      unsubs.push(
        onSnapshot(
          invQ,
          (snap) => setSentInvites(snap.docs.map((d) => d.data() as StaffInvite)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'invites')
        )
      );
    } else {
      setSentInvites([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, isVerified, shopId, role]);

  const logAudit = useCallback(
    async (params: {
      action: string;
      module: string;
      entityId?: string;
      summary: string;
    }) => {
      if (!shopId || !user) return;
      const logId = generateSafeId('log');
      const path = `shops/${shopId}/auditLogs/${logId}`;
      try {
        await setDoc(doc(db, 'shops', shopId, 'auditLogs', logId), {
          id: logId,
          shopId,
          action: params.action,
          module: params.module,
          entityId: params.entityId || '',
          summary: params.summary.slice(0, 300),
          actorUid: user.uid,
          actorName: userProfile?.displayName || user.displayName || user.email || 'Staff',
          actorRole: role,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log fallback if a non-privileged role lacks read access
        console.debug('Audit write skipped or queued for', path);
      }
    },
    [shopId, user, userProfile, role]
  );

  const setLanguage = useCallback(
    async (lang: AppLanguage) => {
      setLanguageState(lang);
      if (user?.uid && user.emailVerified) {
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            language: lang,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore offline preference failure
        }
      }
    },
    [user]
  );

  const setTheme = useCallback(
    async (nextTheme: AppTheme) => {
      setThemeState(nextTheme);
      if (user?.uid && user.emailVerified) {
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            theme: nextTheme,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore offline preference failure
        }
      }
    },
    [user]
  );

  const acceptInvite = useCallback(
    async (invite: StaffInvite) => {
      if (!user || !user.emailVerified) return;
      const batch = writeBatch(db);
      const memberRef = doc(db, 'shops', invite.shopId, 'members', user.uid);
      batch.set(memberRef, {
        uid: user.uid,
        shopId: invite.shopId,
        name: userProfile?.displayName || user.displayName || invite.name,
        email: (user.email || invite.email).toLowerCase(),
        role: invite.role,
        permissions: invite.permissions || DEFAULT_ROLE_PERMISSIONS[invite.role],
        status: 'active',
        inviteId: invite.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'invites', invite.id), {
        status: 'accepted',
        claimedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', user.uid), {
        activeShopId: invite.shopId,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        notify({
          type: 'success',
          title: `Joined ${invite.shopName}`,
          description: `Access granted as ${invite.role.replace('_', ' ')}.`,
        });
        await loadShopAndProfile(user);
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `shops/${invite.shopId}/members/${user.uid}`
        );
      }
    },
    [user, userProfile, notify, loadShopAndProfile]
  );

  const queueOfflineDraft = useCallback(
    (kind: OfflineDraftItem['kind'], payload: Record<string, unknown>) => {
      if (!shopId) return;
      const draft: OfflineDraftItem = {
        id: generateSafeId('draft'),
        shopId,
        kind,
        payload,
        createdAtIso: new Date().toISOString(),
        status: 'queued',
      };
      const updated = enqueueOfflineDraft(draft);
      setOfflineQueue(updated);
      notify({
        type: 'info',
        title: 'Saved to Offline Draft Queue',
        description: 'Changes will synchronize safely once connectivity returns.',
      });
    },
    [shopId, notify]
  );

  const syncOfflineQueue = useCallback(async () => {
    if (!isOnline || !shopId || !user || offlineQueue.length === 0) return;
    let syncedCount = 0;
    for (const item of offlineQueue) {
      if (item.status === 'conflict') continue;
      try {
        if (item.kind === 'customer') {
          const cid = generateSafeId('cust');
          await setDoc(doc(db, 'shops', shopId, 'customers', cid), {
            ...item.payload,
            id: cid,
            shopId,
            createdBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setOfflineQueue(removeOfflineDraft(item.id, shopId));
          syncedCount++;
        } else if (item.kind === 'expense') {
          const eid = generateSafeId('exp');
          await setDoc(doc(db, 'shops', shopId, 'expenses', eid), {
            ...item.payload,
            id: eid,
            shopId,
            createdBy: user.uid,
            createdAt: serverTimestamp(),
          });
          setOfflineQueue(removeOfflineDraft(item.id, shopId));
          syncedCount++;
        } else if (item.kind === 'quotation') {
          const qid = generateSafeId('quote');
          await setDoc(doc(db, 'shops', shopId, 'invoices', qid), {
            ...item.payload,
            id: qid,
            shopId,
            createdBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setOfflineQueue(removeOfflineDraft(item.id, shopId));
          syncedCount++;
        }
      } catch (err) {
        console.error('Offline sync error:', err);
      }
    }
    if (syncedCount > 0) {
      notify({
        type: 'success',
        title: `Synchronized ${syncedCount} offline draft${syncedCount > 1 ? 's' : ''}`,
      });
    }
  }, [isOnline, shopId, user, offlineQueue, notify]);

  useEffect(() => {
    if (isOnline && offlineQueue.length > 0 && shopId && user) {
      void syncOfflineQueue();
    }
  }, [isOnline, offlineQueue.length, shopId, user, syncOfflineQueue]);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const refreshUserAndShop = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      setUser(auth.currentUser);
      await loadShopAndProfile(auth.currentUser);
    }
  }, [loadShopAndProfile]);

  const value: AppContextValue = {
    authReady,
    user,
    userProfile,
    shop,
    shopLoading,
    member,
    role,
    permissions,
    pendingInvites,
    language,
    theme,
    isOnline,
    offlineQueue,
    t: TRANSLATIONS[language],
    products,
    stockMovements,
    metalRates,
    customers,
    customerLedger,
    invoices,
    oldGoldExchanges,
    customOrders,
    repairs,
    karigars,
    karigarJobs,
    suppliers,
    purchases,
    expenses,
    notifications,
    auditLogs,
    members,
    sentInvites,
    setLanguage,
    setTheme,
    notify,
    dismissToast,
    toasts,
    logAudit,
    refreshUserAndShop,
    acceptInvite,
    queueOfflineDraft,
    syncOfflineQueue,
    logout,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
