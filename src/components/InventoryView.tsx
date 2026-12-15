import React, { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import {
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Archive,
  Barcode,
  Download,
  Edit3,
  Eye,
  History,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  formatCurrency,
  formatWeight,
  generateSafeId,
  roundMoney,
  roundWeight,
} from '../lib/math';
import { generateBusinessReportPdf, generateProductTagPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { MetalType, Product, ProductCategory, WeightUnit } from '../types/erp';

const CATEGORY_CARDS: Array<{
  key: ProductCategory;
  label: string;
  image?: string;
}> = [
  { key: 'gold', label: 'Gold Jewellery', image: '/src/assets/images/cat_gold_necklace_1797343841367.jpg' },
  { key: 'diamond', label: 'Diamond Jewellery', image: '/src/assets/images/cat_diamond_ring_1797343837204.jpg' },
  { key: 'silver', label: 'Silver Jewellery', image: '/src/assets/images/cat_silver_ornament_1797343837674.jpg' },
  { key: 'coins_bars', label: 'Coins & Bars', image: '/src/assets/images/cat_gold_coins_1797343841415.jpg' },
  { key: 'platinum', label: 'Platinum Jewellery' },
  { key: 'gemstone', label: 'Gemstone Jewellery' },
  { key: 'custom', label: 'Custom Jewellery' },
  { key: 'other', label: 'Other' },
];

const BarcodeTagPreview: React.FC<{ product: Product; shopName: string; currency: string }> = ({
  product,
  shopName,
  currency,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [qrUrl, setQrUrl] = useState('');

  useEffect(() => {
    if (svgRef.current) {
      try {
        JsBarcode(svgRef.current, product.barcode || product.sku, {
          format: 'CODE128',
          width: 1.5,
          height: 42,
          displayValue: true,
          fontSize: 11,
          margin: 4,
        });
      } catch {
        // fallback if barcode contains non-standard chars
      }
    }
    void QRCode.toDataURL(
      JSON.stringify({
        id: product.id,
        sku: product.sku,
        purity: product.purity,
        netWt: product.netWeight,
        huid: product.huid || '',
      }),
      { width: 96, margin: 1 }
    ).then(setQrUrl);
  }, [product]);

  return (
    <div className="border border-[#D8CEBE] rounded-xl p-4 bg-white text-[#141311] space-y-2 max-w-sm mx-auto">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-[#6F6A62]">{shopName}</p>
          <p className="text-sm font-semibold">{product.name}</p>
          <p className="text-xs font-mono text-[#57524A]">
            {product.purity} · Net {product.netWeight.toFixed(3)}g · Gross {product.grossWeight.toFixed(3)}g
          </p>
          {product.huid && (
            <p className="text-[11px] font-mono text-[#9E7430]">HUID: {product.huid}</p>
          )}
        </div>
        {qrUrl && <img src={qrUrl} alt="Product QR" className="w-16 h-16 shrink-0" />}
      </div>
      <div className="flex justify-center pt-1">
        <svg ref={svgRef} className="max-w-full" />
      </div>
      {product.sellingPrice ? (
        <p className="text-center font-mono text-xs font-semibold">
          Tag Price: {formatCurrency(product.sellingPrice, currency)}
        </p>
      ) : null}
    </div>
  );
};

export const InventoryView: React.FC = () => {
  const {
    shop,
    user,
    permissions,
    products,
    stockMovements,
    invoices,
    notify,
    logAudit,
  } = useApp();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [purityFilter, setPurityFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<string>('active');
  const [sortBy, setSortBy] = useState<'date' | 'weight' | 'price'>('date');

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [tagProduct, setTagProduct] = useState<Product | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form Fields
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState<ProductCategory>('gold');
  const [jewelleryType, setJewelleryType] = useState('Necklace');
  const [collectionName, setCollectionName] = useState('');
  const [designName, setDesignName] = useState('');
  const [metalType, setMetalType] = useState<MetalType>('gold');
  const [purity, setPurity] = useState('22K');
  const [customPurity, setCustomPurity] = useState('');
  const [unit, setUnit] = useState<WeightUnit>('gram');
  const [grossWeight, setGrossWeight] = useState('10.000');
  const [stoneWeight, setStoneWeight] = useState('0');
  const [wastageType, setWastageType] = useState<'percent' | 'gram'>('percent');
  const [wastageValue, setWastageValue] = useState('8');
  const [makingChargeType, setMakingChargeType] = useState<'per_gram' | 'fixed' | 'percent'>('per_gram');
  const [makingCharges, setMakingCharges] = useState('650');
  const [stoneCharges, setStoneCharges] = useState('0');
  const [purchaseCost, setPurchaseCost] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [quantity, setQuantity] = useState('1');
  const [minStockAlert, setMinStockAlert] = useState('1');
  const [huid, setHuid] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [imageUrl, setImageUrl] = useState('');
  const [description, setDescription] = useState('');

  const computedNetWeight = useMemo(() => {
    const g = parseFloat(grossWeight) || 0;
    const s = parseFloat(stoneWeight) || 0;
    return roundWeight(Math.max(0, g - s));
  }, [grossWeight, stoneWeight]);

  const openAddForm = () => {
    setEditingProduct(null);
    const code = `${shop?.invoicePrefix || 'JW'}-${Date.now().toString().slice(-6)}`;
    setName('');
    setSku(code);
    setBarcode(code);
    setCategory('gold');
    setJewelleryType('Ring');
    setCollectionName('');
    setDesignName('');
    setMetalType('gold');
    setPurity('22K');
    setCustomPurity('');
    setUnit('gram');
    setGrossWeight('0');
    setStoneWeight('0');
    setWastageType('percent');
    setWastageValue('8');
    setMakingChargeType('per_gram');
    setMakingCharges('650');
    setStoneCharges('0');
    setPurchaseCost('0');
    setSellingPrice('0');
    setQuantity('1');
    setMinStockAlert('1');
    setHuid('');
    setSupplierName('');
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setImageUrl('');
    setDescription('');
    setFormOpen(true);
  };

  const openEditForm = (p: Product) => {
    setEditingProduct(p);
    setName(p.name);
    setSku(p.sku);
    setBarcode(p.barcode);
    setCategory(p.category);
    setJewelleryType(p.jewelleryType || '');
    setCollectionName(p.collectionName || '');
    setDesignName(p.designName || '');
    setMetalType(p.metalType);
    const stdPurities = ['24K', '22K', '20K', '18K', '14K', '999', '925'];
    if (stdPurities.includes(p.purity)) {
      setPurity(p.purity);
      setCustomPurity('');
    } else {
      setPurity('custom');
      setCustomPurity(p.purity);
    }
    setUnit(p.unit);
    setGrossWeight(String(p.grossWeight));
    setStoneWeight(String(p.stoneWeight));
    setWastageType(p.wastageType || 'percent');
    setWastageValue(String(p.wastageValue ?? 0));
    setMakingChargeType(p.makingChargeType || 'per_gram');
    setMakingCharges(String(p.makingCharges ?? 0));
    setStoneCharges(String(p.stoneCharges ?? 0));
    setPurchaseCost(String(p.purchaseCost ?? 0));
    setSellingPrice(String(p.sellingPrice ?? 0));
    setQuantity(String(p.quantity));
    setMinStockAlert(String(p.minStockAlert ?? 1));
    setHuid(p.huid || '');
    setSupplierName(p.supplierName || '');
    setPurchaseDate(p.purchaseDate || '');
    setImageUrl(p.imageUrl || '');
    setDescription(p.description || '');
    setFormOpen(true);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 125 * 1024) {
      notify({
        type: 'error',
        title: 'Image exceeds 125 KB',
        description: 'Please compress the image under 125 KB for rapid catalog sync.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (reader.result.length > 180000) {
          notify({
            type: 'error',
            title: 'Encoded image exceeds size limit',
            description: 'Please choose a smaller compressed image.',
          });
          return;
        }
        setImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user) return;
    const finalPurity = purity === 'custom' ? customPurity.trim() : purity;
    if (!name.trim() || !sku.trim() || !barcode.trim() || !finalPurity) {
      notify({
        type: 'error',
        title: 'Missing required fields',
        description: 'Name, SKU, Barcode, and Purity are required.',
      });
      return;
    }

    // Duplicate SKU / Barcode safeguard
    const duplicate = products.find(
      (p) =>
        p.id !== editingProduct?.id &&
        (p.sku.toLowerCase() === sku.trim().toLowerCase() ||
          p.barcode.toLowerCase() === barcode.trim().toLowerCase())
    );
    if (duplicate) {
      notify({
        type: 'error',
        title: 'Duplicate SKU or Barcode detected',
        description: `Already assigned to ${duplicate.name} (${duplicate.sku}).`,
      });
      return;
    }

    setSaving(true);
    const qtyNum = Math.max(0, Math.round(parseFloat(quantity) || 0));
    const minAlert = Math.max(0, Math.round(parseFloat(minStockAlert) || 0));
    const status: Product['status'] =
      qtyNum === 0 ? 'sold' : qtyNum <= minAlert ? 'low_stock' : 'in_stock';

    const prodId = editingProduct ? editingProduct.id : generateSafeId('prod');
    const payload = {
      id: prodId,
      shopId: shop.id,
      name: name.trim().slice(0, 140),
      sku: sku.trim().slice(0, 64),
      barcode: barcode.trim().slice(0, 64),
      category,
      jewelleryType: jewelleryType.trim().slice(0, 64),
      collectionName: collectionName.trim().slice(0, 80),
      designName: designName.trim().slice(0, 80),
      metalType,
      purity: finalPurity.slice(0, 32),
      unit,
      grossWeight: Math.max(0, roundWeight(parseFloat(grossWeight) || 0)),
      stoneWeight: Math.max(0, roundWeight(parseFloat(stoneWeight) || 0)),
      netWeight: Math.max(0, computedNetWeight),
      wastageType,
      wastageValue: Math.max(0, roundWeight(parseFloat(wastageValue) || 0)),
      makingChargeType,
      makingCharges: Math.max(0, roundMoney(parseFloat(makingCharges) || 0)),
      stoneCharges: Math.max(0, roundMoney(parseFloat(stoneCharges) || 0)),
      purchaseCost: Math.max(0, roundMoney(parseFloat(purchaseCost) || 0)),
      sellingPrice: Math.max(0, roundMoney(parseFloat(sellingPrice) || 0)),
      quantity: Math.min(1000000, qtyNum),
      minStockAlert: minAlert,
      huid: huid.trim().toUpperCase().slice(0, 32),
      supplierName: supplierName.trim().slice(0, 120),
      purchaseDate: purchaseDate.slice(0, 32),
      imageUrl: (imageUrl || '').slice(0, 180000),
      description: description.trim().slice(0, 500),
      status,
      createdBy: editingProduct ? editingProduct.createdBy : user.uid,
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      if (editingProduct) {
        batch.update(doc(db, 'shops', shop.id, 'products', prodId), payload);
        const delta = qtyNum - editingProduct.quantity;
        if (delta !== 0) {
          const movId = generateSafeId('mov');
          batch.set(doc(db, 'shops', shop.id, 'stockMovements', movId), {
            id: movId,
            shopId: shop.id,
            productId: prodId,
            productName: payload.name,
            movementType: 'adjustment',
            quantityDelta: delta,
            weightDelta: roundWeight(delta * payload.netWeight),
            notes: 'Manual inventory edit',
            actorUid: user.uid,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        batch.set(doc(db, 'shops', shop.id, 'products', prodId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        const movId = generateSafeId('mov');
        batch.set(doc(db, 'shops', shop.id, 'stockMovements', movId), {
          id: movId,
          shopId: shop.id,
          productId: prodId,
          productName: payload.name,
          movementType: 'opening',
          quantityDelta: qtyNum,
          weightDelta: roundWeight(qtyNum * payload.netWeight),
          notes: 'Initial catalog entry',
          actorUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();

      await logAudit({
        action: editingProduct ? 'EDIT_PRODUCT' : 'ADD_PRODUCT',
        module: 'inventory',
        entityId: prodId,
        summary: `${editingProduct ? 'Updated' : 'Added'} ${payload.name} (${payload.sku}) · Net ${payload.netWeight}g`,
      });

      notify({
        type: 'success',
        title: editingProduct ? 'Product updated' : 'Product added to vault',
      });
      setFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/products/${prodId}`);
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveOrDelete = async (p: Product) => {
    if (!shop?.id || !user) return;
    const isReferencedInInvoice = invoices.some((inv) =>
      inv.items.some((it) => it.productId === p.id)
    );
    const batch = writeBatch(db);
    if (isReferencedInInvoice || !permissions.canDeleteRecords) {
      batch.update(doc(db, 'shops', shop.id, 'products', p.id), {
        status: 'archived',
        updatedAt: serverTimestamp(),
      });
      const movId = generateSafeId('mov');
      batch.set(doc(db, 'shops', shop.id, 'stockMovements', movId), {
        id: movId,
        shopId: shop.id,
        productId: p.id,
        productName: p.name,
        movementType: 'archive',
        quantityDelta: 0,
        notes: isReferencedInInvoice
          ? 'Archived (protected due to invoice history)'
          : 'Archived by staff',
        actorUid: user.uid,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await logAudit({
        action: 'ARCHIVE_PRODUCT',
        module: 'inventory',
        entityId: p.id,
        summary: `Archived ${p.name} (${p.sku})`,
      });
      notify({
        type: 'info',
        title: `${p.name} archived`,
        description: isReferencedInInvoice
          ? 'Preserved in archive because it is linked to finalized invoices.'
          : 'Moved out of active inventory.',
      });
    } else {
      if (!window.confirm(`Permanently delete ${p.name} (${p.sku})?`)) return;
      batch.delete(doc(db, 'shops', shop.id, 'products', p.id));
      await batch.commit();
      await logAudit({
        action: 'DELETE_PRODUCT',
        module: 'inventory',
        entityId: p.id,
        summary: `Deleted unused product ${p.name} (${p.sku})`,
      });
      notify({ type: 'success', title: `${p.name} removed` });
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'SKU',
      'Barcode',
      'Name',
      'Category',
      'Metal',
      'Purity',
      'Unit',
      'GrossWt',
      'StoneWt',
      'NetWt',
      'Wastage',
      'Making',
      'StoneChg',
      'PurchaseCost',
      'SellingPrice',
      'Qty',
      'HUID',
      'Status',
    ];
    const rows = filteredProducts.map((p) => [
      p.sku,
      p.barcode,
      `"${p.name.replace(/"/g, '""')}"`,
      p.category,
      p.metalType,
      p.purity,
      p.unit,
      p.grossWeight,
      p.stoneWeight,
      p.netWeight,
      p.wastageValue ?? 0,
      p.makingCharges ?? 0,
      p.stoneCharges ?? 0,
      p.purchaseCost ?? 0,
      p.sellingPrice ?? 0,
      p.quantity,
      p.huid || '',
      p.status,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Inventory_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBulkCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !shop?.id || !user) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      notify({ type: 'error', title: 'CSV file is empty or missing header row' });
      return;
    }

    const batch = writeBatch(db);
    let imported = 0;
    for (let i = 1; i < Math.min(lines.length, 51); i++) {
      const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      const [cSku, cBarcode, cName, cCat, cMetal, cPurity, , cGross, cStone, , cWastage, cMaking, cStoneChg, cCost, cPrice, cQty, cHuid] = cols;
      if (!cName || !cSku) continue;
      if (products.some((p) => p.sku.toLowerCase() === cSku.toLowerCase())) continue;

      const gross = Math.max(0, Math.min(1000000, roundWeight(parseFloat(cGross) || 0)));
      const stone = Math.max(0, Math.min(1000000, roundWeight(parseFloat(cStone) || 0)));
      const net = Math.max(0, Math.min(1000000, roundWeight(Math.max(0, gross - stone))));
      const qty = Math.max(0, Math.min(1000000, Math.round(parseFloat(cQty) || 1)));
      const id = generateSafeId('prod');
      batch.set(doc(db, 'shops', shop.id, 'products', id), {
        id,
        shopId: shop.id,
        name: cName.slice(0, 140),
        sku: cSku.slice(0, 64),
        barcode: (cBarcode || cSku).slice(0, 64),
        category: (['gold', 'silver', 'diamond', 'platinum', 'gemstone', 'coins_bars', 'custom', 'other'].includes(cCat) ? cCat : 'gold') as ProductCategory,
        metalType: (['gold', 'silver', 'platinum', 'mixed', 'other'].includes(cMetal) ? cMetal : 'gold') as MetalType,
        purity: (cPurity || '22K').slice(0, 32),
        unit: 'gram',
        grossWeight: gross,
        stoneWeight: stone,
        netWeight: net,
        wastageType: 'percent',
        wastageValue: Math.max(0, Math.min(1000000, roundWeight(parseFloat(cWastage) || 0))),
        makingChargeType: 'per_gram',
        makingCharges: Math.max(0, Math.min(100000000, roundMoney(parseFloat(cMaking) || 0))),
        stoneCharges: Math.max(0, Math.min(100000000, roundMoney(parseFloat(cStoneChg) || 0))),
        purchaseCost: Math.max(0, Math.min(1000000000, roundMoney(parseFloat(cCost) || 0))),
        sellingPrice: Math.max(0, Math.min(1000000000, roundMoney(parseFloat(cPrice) || 0))),
        quantity: qty,
        minStockAlert: 1,
        huid: (cHuid || '').toUpperCase().slice(0, 32),
        status: qty === 0 ? 'sold' : 'in_stock',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      imported++;
    }

    if (imported > 0) {
      await batch.commit();
      notify({
        type: 'success',
        title: `Imported ${imported} jewellery item${imported > 1 ? 's' : ''}`,
      });
    } else {
      notify({ type: 'info', title: 'No new unique rows found in CSV' });
    }
    e.target.value = '';
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (stockFilter === 'active' && p.status === 'archived') return false;
        if (stockFilter === 'low_stock' && p.status !== 'low_stock') return false;
        if (stockFilter === 'sold' && p.status !== 'sold') return false;
        if (stockFilter === 'archived' && p.status !== 'archived') return false;
        if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
        if (purityFilter !== 'all' && p.purity !== purityFilter) return false;
        if (q) {
          return (
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q) ||
            (p.huid || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'weight') return b.netWeight - a.netWeight;
        if (sortBy === 'price') return (b.sellingPrice || 0) - (a.sellingPrice || 0);
        return 0;
      });
  }, [products, search, categoryFilter, purityFilter, stockFilter, sortBy]);

  const uniquePurities = useMemo(
    () => Array.from(new Set(products.map((p) => p.purity))).filter(Boolean),
    [products]
  );

  const valuation = useMemo(() => {
    const active = products.filter((p) => p.status !== 'archived');
    return {
      pieces: active.reduce((s, p) => s + p.quantity, 0),
      netWeight: roundWeight(active.reduce((s, p) => s + p.netWeight * p.quantity, 0)),
      totalValue: roundMoney(
        active.reduce((s, p) => s + (p.sellingPrice || p.purchaseCost || 0) * p.quantity, 0)
      ),
    };
  }, [products]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">
            Jewellery Inventory Vault
          </h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            {valuation.pieces} active pieces · {formatWeight(valuation.netWeight)} total net metal · Valuation {formatCurrency(valuation.totalValue, shop?.currency)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            Stock Movements
          </button>
          {shop && (
            <button
              type="button"
              onClick={() =>
                generateBusinessReportPdf(
                  `Jewellery Stock Report (${stockFilter})`,
                  ['SKU', 'Item Name', 'Category', 'Metal & Purity', 'Gross Wt', 'Net Wt', 'Tag Price', 'Qty', 'HUID', 'Status'],
                  filteredProducts.map((p) => [
                    p.sku,
                    p.name,
                    p.category.replace('_', ' '),
                    `${p.metalType.toUpperCase()} ${p.purity}`,
                    `${p.grossWeight.toFixed(3)}g`,
                    `${p.netWeight.toFixed(3)}g`,
                    p.sellingPrice ? formatCurrency(p.sellingPrice, shop.currency) : 'Live Rate',
                    String(p.quantity),
                    p.huid || '—',
                    p.status.replace('_', ' ').toUpperCase(),
                  ]),
                  shop
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430]" />
              Stock PDF
            </button>
          )}
          {permissions.canExportData && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {permissions.canManageInventory && (
            <>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Import CSV
                <input type="file" accept=".csv" onChange={handleBulkCsvImport} className="hidden" />
              </label>
              <button
                type="button"
                onClick={openAddForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Jewellery Item
              </button>
            </>
          )}
        </div>
      </div>

      {/* Category Visual Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {CATEGORY_CARDS.slice(0, 4).map((cat) => {
          const count = products.filter(
            (p) => p.category === cat.key && p.status !== 'archived'
          ).length;
          const active = categoryFilter === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : cat.key)}
              className={`group text-left rounded-xl overflow-hidden border transition cursor-pointer bg-white dark:bg-[#171614] ${
                active
                  ? 'border-[#9E7430] ring-1 ring-[#9E7430]'
                  : 'border-[#E7E1D6] dark:border-[#2A2722] hover:border-[#9E7430]/60'
              }`}
            >
              <div className="aspect-[4/3] bg-[#EFECE5] dark:bg-[#1E1C19] overflow-hidden">
                {cat.image && (
                  <img
                    src={cat.image}
                    alt={cat.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                )}
              </div>
              <div className="p-3.5 flex items-center justify-between">
                <span className="text-xs font-semibold">{cat.label}</span>
                <span className="font-mono text-xs text-[#6F6A62] dark:text-[#A49D92]">
                  {count}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-56">
          <Search className="w-4 h-4 text-[#8A8378] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, SKU, barcode, or HUID..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-xs focus:outline-none focus:border-[#9E7430]"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs"
        >
          <option value="all">All Categories</option>
          {CATEGORY_CARDS.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>

        <select
          value={purityFilter}
          onChange={(e) => setPurityFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs"
        >
          <option value="all">All Purities</option>
          {uniquePurities.map((pur) => (
            <option key={pur} value={pur}>
              {pur}
            </option>
          ))}
        </select>

        <select
          value={stockFilter}
          onChange={(e) => setStockFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs"
        >
          <option value="active">Active Stock</option>
          <option value="low_stock">Low Stock</option>
          <option value="sold">Sold Out</option>
          <option value="archived">Archived</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'date' | 'weight' | 'price')}
          className="px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs"
        >
          <option value="date">Sort: Latest</option>
          <option value="weight">Sort: Net Weight</option>
          <option value="price">Sort: Selling Price</option>
        </select>
      </div>

      {/* Inventory Table */}
      <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Package className="w-8 h-8 text-[#9E7430] mx-auto" />
            <p className="text-sm font-medium">No jewellery items match this filter</p>
            {permissions.canManageInventory && (
              <button
                type="button"
                onClick={openAddForm}
                className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
              >
                Add Jewellery Item
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] bg-[#FAF8F4] dark:bg-[#1B1917] text-[#6F6A62] dark:text-[#A49D92]">
                  <th className="text-left py-3 px-4 font-medium">Item / SKU / HUID</th>
                  <th className="text-left py-3 px-3 font-medium">Category &amp; Metal</th>
                  <th className="text-right py-3 px-3 font-medium">Gross</th>
                  <th className="text-right py-3 px-3 font-medium">Net Wt</th>
                  <th className="text-right py-3 px-3 font-medium">Making</th>
                  <th className="text-right py-3 px-3 font-medium">Tag Price</th>
                  <th className="text-right py-3 px-3 font-medium">Qty / Status</th>
                  <th className="text-right py-3 px-4 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {filteredProducts.map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-[#1E1C19]/70 transition"
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="w-9 h-9 rounded object-cover border border-[#E7E1D6] shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded bg-[#EFECE5] dark:bg-[#24211D] flex items-center justify-center text-[#9E7430] shrink-0">
                            <Package className="w-4 h-4" />
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-[#141311] dark:text-[#F5F1E8]">
                            {p.name}
                          </p>
                          <p className="text-[11px] font-mono text-[#6F6A62] dark:text-[#A49D92]">
                            {p.sku}
                            {p.huid ? ` · HUID ${p.huid}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <p className="capitalize">{p.category.replace('_', ' ')}</p>
                      <p className="text-[11px] text-[#6F6A62] dark:text-[#A49D92]">
                        {p.metalType} · {p.purity}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {p.grossWeight.toFixed(3)}g
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium">
                      {p.netWeight.toFixed(3)}g
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {p.makingCharges
                        ? `${formatCurrency(p.makingCharges, shop?.currency)} (${p.makingChargeType === 'per_gram' ? '/g' : p.makingChargeType})`
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {p.sellingPrice ? formatCurrency(p.sellingPrice, shop?.currency) : 'Live Rate'}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <p className="font-mono tabular-nums font-semibold">{p.quantity}</p>
                      <p
                        className={`text-[11px] uppercase ${
                          p.status === 'low_stock'
                            ? 'text-amber-700 dark:text-amber-400'
                            : p.status === 'sold' || p.status === 'archived'
                              ? 'text-[#8A8378]'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {p.status.replace('_', ' ')}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailProduct(p)}
                          title="View Details"
                          className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setTagProduct(p)}
                          title="Barcode & QR Tag"
                          className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                        >
                          <Barcode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => shop && void generateProductTagPdf(p, shop)}
                          title="Download Tag & Spec PDF"
                          className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 text-[#9E7430] dark:text-[#CFA75E] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {permissions.canManageInventory && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(p)}
                              title="Edit Product"
                              className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleArchiveOrDelete(p)}
                              title="Archive or Delete"
                              className="p-1.5 rounded hover:bg-red-500/10 text-red-700 dark:text-red-400 cursor-pointer"
                            >
                              {permissions.canDeleteRecords ? (
                                <Trash2 className="w-3.5 h-3.5" />
                              ) : (
                                <Archive className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </>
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

      {/* Add / Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-2xl font-semibold">
                {editingProduct ? 'Edit Jewellery Item' : 'Add Jewellery Item'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Royal Kundan Bridal Necklace"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">HUID / Hallmark</label>
                  <input
                    type="text"
                    value={huid}
                    onChange={(e) => setHuid(e.target.value.toUpperCase())}
                    placeholder="6-char HUID"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium mb-1">SKU *</label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Barcode *</label>
                  <input
                    type="text"
                    required
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Category *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ProductCategory)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    {CATEGORY_CARDS.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Jewellery Type</label>
                  <input
                    type="text"
                    value={jewelleryType}
                    onChange={(e) => setJewelleryType(e.target.value)}
                    placeholder="Ring / Bangle / Chain"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium mb-1">Metal Type *</label>
                  <select
                    value={metalType}
                    onChange={(e) => setMetalType(e.target.value as MetalType)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="gold">Gold</option>
                    <option value="silver">Silver</option>
                    <option value="platinum">Platinum</option>
                    <option value="mixed">Mixed</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Purity *</label>
                  <select
                    value={purity}
                    onChange={(e) => setPurity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="24K">24K</option>
                    <option value="22K">22K</option>
                    <option value="20K">20K</option>
                    <option value="18K">18K</option>
                    <option value="14K">14K</option>
                    <option value="999">999 (Pure Silver)</option>
                    <option value="925">925 (Sterling)</option>
                    <option value="custom">Custom Purity</option>
                  </select>
                </div>
                {purity === 'custom' && (
                  <div>
                    <label className="block font-medium mb-1">Custom Purity *</label>
                    <input
                      type="text"
                      value={customPurity}
                      onChange={(e) => setCustomPurity(e.target.value)}
                      placeholder="e.g. 950 / 16K"
                      className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-medium mb-1">Unit</label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as WeightUnit)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="gram">Gram (g)</option>
                    <option value="mg">Milligram (mg)</option>
                    <option value="carat">Carat (ct)</option>
                    <option value="piece">Piece (pc)</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium mb-1">Gross Weight *</label>
                  <input
                    type="number"
                    step="0.001"
                    value={grossWeight}
                    onChange={(e) => setGrossWeight(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Stone Weight</label>
                  <input
                    type="number"
                    step="0.001"
                    value={stoneWeight}
                    onChange={(e) => setStoneWeight(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Net Weight (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    value={computedNetWeight.toFixed(3)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E1D6] dark:border-[#2A2722] bg-[#FAF8F4] dark:bg-[#1E1C19] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Quantity *</label>
                  <input
                    type="number"
                    min="0"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium mb-1">Wastage Type</label>
                  <select
                    value={wastageType}
                    onChange={(e) => setWastageType(e.target.value as 'percent' | 'gram')}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="percent">Percent (%)</option>
                    <option value="gram">Fixed Gram</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Wastage Value</label>
                  <input
                    type="number"
                    step="0.01"
                    value={wastageValue}
                    onChange={(e) => setWastageValue(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Making Type</label>
                  <select
                    value={makingChargeType}
                    onChange={(e) =>
                      setMakingChargeType(e.target.value as 'per_gram' | 'fixed' | 'percent')
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614]"
                  >
                    <option value="per_gram">Per Gram</option>
                    <option value="fixed">Fixed Amount</option>
                    <option value="percent">Percent (%)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Making Charges</label>
                  <input
                    type="number"
                    step="0.01"
                    value={makingCharges}
                    onChange={(e) => setMakingCharges(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium mb-1">Stone Charges</label>
                  <input
                    type="number"
                    step="0.01"
                    value={stoneCharges}
                    onChange={(e) => setStoneCharges(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Purchase Cost</label>
                  <input
                    type="number"
                    step="0.01"
                    value={purchaseCost}
                    onChange={(e) => setPurchaseCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Tag / Selling Price</label>
                  <input
                    type="number"
                    step="0.01"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Low-Stock Alert At</label>
                  <input
                    type="number"
                    min="0"
                    value={minStockAlert}
                    onChange={(e) => setMinStockAlert(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Collection / Design</label>
                  <input
                    type="text"
                    value={collectionName}
                    onChange={(e) => setCollectionName(e.target.value)}
                    placeholder="Heritage Bridal"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Supplier Name</label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Purchase Date</label>
                  <input
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block font-medium mb-1">Description</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Artisan finish, polish, diamond clarity..."
                    className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Product Photo (&le;150KB)</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="block w-full text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E7E1D6] dark:border-[#2A2722]">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingProduct ? 'Save Changes' : 'Save to Vault'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-2xl font-semibold">{detailProduct.name}</h3>
                <p className="text-xs font-mono text-[#6F6A62]">
                  {detailProduct.sku} · Barcode {detailProduct.barcode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                className="p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {detailProduct.imageUrl && (
              <img
                src={detailProduct.imageUrl}
                alt={detailProduct.name}
                className="w-full h-48 object-cover rounded-lg border border-[#E7E1D6]"
              />
            )}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>Category: <span className="font-medium capitalize">{detailProduct.category}</span></div>
              <div>Metal &amp; Purity: <span className="font-medium">{detailProduct.metalType} {detailProduct.purity}</span></div>
              <div>Gross Weight: <span className="font-mono">{detailProduct.grossWeight.toFixed(3)}g</span></div>
              <div>Net Weight: <span className="font-mono font-semibold">{detailProduct.netWeight.toFixed(3)}g</span></div>
              <div>HUID: <span className="font-mono">{detailProduct.huid || '—'}</span></div>
              <div>Stock Qty: <span className="font-mono">{detailProduct.quantity}</span></div>
              <div>Supplier: <span>{detailProduct.supplierName || '—'}</span></div>
              <div>Purchase Cost: <span className="font-mono">{formatCurrency(detailProduct.purchaseCost || 0, shop?.currency)}</span></div>
            </div>
            {detailProduct.description && (
              <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{detailProduct.description}</p>
            )}
            {shop && (
              <div className="flex justify-end pt-2 border-t border-[#E7E1D6] dark:border-[#2A2722]">
                <button
                  type="button"
                  onClick={() => void generateProductTagPdf(detailProduct, shop)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Product Spec &amp; Barcode PDF
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Barcode / QR Tag Print Modal */}
      {tagProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Jewellery Tag &amp; Barcode</h3>
              <button type="button" onClick={() => setTagProduct(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <BarcodeTagPreview
              product={tagProduct}
              shopName={shop?.name || ''}
              currency={shop?.currency || 'INR'}
            />
            <div className="flex justify-end gap-2">
              {shop && (
                <button
                  type="button"
                  onClick={() => void generateProductTagPdf(tagProduct, shop)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#9E7430]" />
                  Download Tag PDF
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
              >
                Print Tag
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stock Movement Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
          <div className="w-full max-w-md bg-white dark:bg-[#171614] h-full border-l border-[#E7E1D6] dark:border-[#2A2722] p-6 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-xl font-semibold">Stock Movement Audit</h3>
              <div className="flex items-center gap-2">
                {shop && (
                  <button
                    type="button"
                    onClick={() =>
                      generateBusinessReportPdf(
                        'Stock Movement Audit',
                        ['Product', 'Movement Type', 'Qty Delta', 'Weight Delta', 'Notes'],
                        stockMovements.map((m) => [
                          m.productName || m.productId,
                          m.movementType.toUpperCase(),
                          m.quantityDelta >= 0 ? `+${m.quantityDelta}` : String(m.quantityDelta),
                          m.weightDelta !== undefined ? `${m.weightDelta.toFixed(3)}g` : '—',
                          m.notes || '—',
                        ]),
                        shop
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] text-xs cursor-pointer"
                  >
                    <Download className="w-3 h-3 text-[#9E7430]" /> PDF
                  </button>
                )}
                <button type="button" onClick={() => setHistoryOpen(false)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#E7E1D6] dark:divide-[#2A2722] text-xs">
              {stockMovements.length === 0 ? (
                <p className="text-[#8A8378] text-center py-8">No stock movements recorded yet.</p>
              ) : (
                stockMovements.map((m) => (
                  <div key={m.id} className="py-3 flex justify-between gap-3">
                    <div>
                      <p className="font-semibold">{m.productName || m.productId}</p>
                      <p className="text-[#6F6A62] dark:text-[#A49D92]">
                        {m.movementType.toUpperCase()} · {m.notes || '—'}
                      </p>
                    </div>
                    <span
                      className={`font-mono font-semibold ${
                        m.quantityDelta >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700'
                      }`}
                    >
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
