import type { AppLanguage, ModuleKey } from '../types/erp';

export const TRANSLATIONS: Record<
  AppLanguage,
  {
    appNameDefault: string;
    nav: Record<ModuleKey, string>;
    common: {
      searchPlaceholder: string;
      add: string;
      save: string;
      cancel: string;
      edit: string;
      delete: string;
      archive: string;
      exportCsv: string;
      downloadPdf: string;
      print: string;
      loading: string;
      noData: string;
      online: string;
      offline: string;
      signOut: string;
      craftedBy: string;
    };
    dashboard: {
      todaySales: string;
      todayRevenue: string;
      goldStock: string;
      silverStock: string;
      outstandingPayments: string;
      customerAdvances: string;
      grossProfit: string;
      monthlySales: string;
    };
  }
> = {
  en: {
    appNameDefault: 'Aurelia Atelier',
    nav: {
      dashboard: 'Dashboard',
      rates: 'Metal Rates',
      inventory: 'Inventory',
      billing: 'Billing & POS',
      old_gold: 'Old Gold Exchange',
      customers: 'Customers & CRM',
      custom_orders: 'Custom Orders',
      repairs: 'Repairs',
      karigars: 'Karigars',
      suppliers: 'Suppliers & Purchases',
      expenses: 'Expenses',
      analytics: 'Analytics & Reports',
      branding: 'Branding Studio',
      settings: 'Settings & RBAC',
    },
    common: {
      searchPlaceholder: 'Search products, customers, invoices, HUID...',
      add: 'Add New',
      save: 'Save Changes',
      cancel: 'Cancel',
      edit: 'Edit',
      delete: 'Delete',
      archive: 'Archive',
      exportCsv: 'Export CSV',
      downloadPdf: 'Download PDF',
      print: 'Print',
      loading: 'Loading records...',
      noData: 'No records found yet',
      online: 'Connected',
      offline: 'Offline Mode',
      signOut: 'Sign Out',
      craftedBy: 'Crafted by Jitesh Kumar',
    },
    dashboard: {
      todaySales: "Today's Sales",
      todayRevenue: "Today's Cash Collected",
      goldStock: 'Total Gold Stock',
      silverStock: 'Total Silver Stock',
      outstandingPayments: 'Outstanding Receivables',
      customerAdvances: 'Customer Advances',
      grossProfit: 'Estimated Gross Profit',
      monthlySales: 'Monthly Sales',
    },
  },
  hi: {
    appNameDefault: 'ऑरेलिया एटेलियर',
    nav: {
      dashboard: 'डैशबोर्ड',
      rates: 'सोना-चांदी भाव',
      inventory: 'इन्वेंटरी (स्टॉक)',
      billing: 'बिलिंग और पीओएस',
      old_gold: 'पुराना सोना एक्सचेंज',
      customers: 'ग्राहक और खाता',
      custom_orders: 'कस्टम ऑर्डर',
      repairs: 'मरम्मत कार्य',
      karigars: 'कारीगर प्रबंधन',
      suppliers: 'सप्लायर और खरीद',
      expenses: 'खर्च और वित्त',
      analytics: 'रिपोर्ट और विश्लेषण',
      branding: 'ब्रांडिंग स्टूडियो',
      settings: 'सेटिंग्स और बैकअप',
    },
    common: {
      searchPlaceholder: 'प्रोडक्ट, ग्राहक, बिल नंबर या HUID खोजें...',
      add: 'नया जोड़ें',
      save: 'सहेजें',
      cancel: 'रद्द करें',
      edit: 'संपादित करें',
      delete: 'हटाएं',
      archive: 'आर्काइव',
      exportCsv: 'CSV निर्यात',
      downloadPdf: 'PDF डाउनलोड',
      print: 'प्रिंट करें',
      loading: 'डेटा लोड हो रहा है...',
      noData: 'अभी कोई रिकॉर्ड नहीं है',
      online: 'ऑनलाइन',
      offline: 'ऑफ़लाइन मोड',
      signOut: 'लॉग आउट',
      craftedBy: 'Crafted by Jitesh Kumar',
    },
    dashboard: {
      todaySales: 'आज की बिक्री',
      todayRevenue: 'आज की नकद प्राप्ति',
      goldStock: 'कुल सोना स्टॉक',
      silverStock: 'कुल चांदी स्टॉक',
      outstandingPayments: 'बकाया राशि',
      customerAdvances: 'ग्राहक एडवांस',
      grossProfit: 'अनुमानित सकल लाभ',
      monthlySales: 'मासिक बिक्री',
    },
  },
};
