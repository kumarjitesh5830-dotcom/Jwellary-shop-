import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import type {
  CustomOrder,
  Customer,
  CustomerLedgerEntry,
  Expense,
  Invoice,
  Karigar,
  KarigarJob,
  MetalRateLog,
  OldGoldExchange,
  Product,
  Purchase,
  RepairOrder,
  Shop,
  Supplier,
} from '../types/erp';
import { numberToWordsINR, roundMoney } from './math';

interface TemplatePalette {
  headerBg: [number, number, number];
  headerText: [number, number, number];
  accent: [number, number, number];
  tableHeadBg: [number, number, number];
  tableHeadText: [number, number, number];
  subtleBg: [number, number, number];
  zebraBg: [number, number, number];
  border: [number, number, number];
}

function getTemplatePalette(shop: Shop): TemplatePalette {
  const style = shop.branding?.invoiceTemplate || 'classic_luxury';
  switch (style) {
    case 'minimal_premium':
      return {
        headerBg: [255, 255, 255],
        headerText: [20, 19, 17],
        accent: [72, 68, 62],
        tableHeadBg: [242, 239, 233],
        tableHeadText: [20, 19, 17],
        subtleBg: [250, 249, 247],
        zebraBg: [252, 251, 249],
        border: [214, 209, 200],
      };
    case 'modern_gold':
      return {
        headerBg: [24, 22, 20],
        headerText: [245, 241, 232],
        accent: [186, 138, 56],
        tableHeadBg: [158, 116, 48],
        tableHeadText: [255, 255, 255],
        subtleBg: [251, 248, 241],
        zebraBg: [253, 251, 246],
        border: [224, 209, 180],
      };
    case 'traditional_jewellery':
      return {
        headerBg: [74, 24, 24],
        headerText: [253, 246, 233],
        accent: [176, 126, 48],
        tableHeadBg: [92, 32, 32],
        tableHeadText: [253, 246, 233],
        subtleBg: [253, 249, 242],
        zebraBg: [254, 252, 248],
        border: [222, 199, 166],
      };
    case 'classic_luxury':
    default:
      return {
        headerBg: [20, 19, 17],
        headerText: [245, 241, 232],
        accent: [164, 121, 50],
        tableHeadBg: [34, 31, 28],
        tableHeadText: [236, 217, 176],
        subtleBg: [250, 248, 244],
        zebraBg: [252, 251, 248],
        border: [222, 214, 200],
      };
  }
}

function createHighResPdf(orientation: 'portrait' | 'landscape' = 'portrait'): jsPDF {
  return new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
    precision: 4,
    floatPrecision: 4,
  });
}

function pdfCurrency(amount: number, currency = 'INR'): string {
  const num = Number(amount) || 0;
  const isNeg = num < 0;
  const safe = roundMoney(Math.abs(num));
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  const code = currency === 'INR' ? 'Rs.' : currency || 'Rs.';
  return `${isNeg ? '- ' : ''}${code} ${formatted}`;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Document';
}

function savePdfSafely(doc: jsPDF, filename: string): void {
  try {
    const blob = doc.output('blob');
    const pdfBlob =
      blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
    const url = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 15000);
  } catch {
    doc.save(filename);
  }
}

/**
 * Synchronously reads natural pixel width/height from PNG or JPEG base64 DataURLs
 * so shop logos render without stretching or distortion.
 */
function getPngOrJpegDimensions(dataUrl: string): { width: number; height: number; format: 'PNG' | 'JPEG' } | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx).toLowerCase();
    const isPng = header.includes('image/png');
    const isJpeg = header.includes('image/jpeg') || header.includes('image/jpg');
    if (!isPng && !isJpeg) return null;

    const b64 = dataUrl.slice(commaIdx + 1, commaIdx + 2048);
    const binary = atob(b64);
    const len = binary.length;

    if (isPng && len >= 24) {
      const width =
        (binary.charCodeAt(16) << 24) |
        (binary.charCodeAt(17) << 16) |
        (binary.charCodeAt(18) << 8) |
        binary.charCodeAt(19);
      const height =
        (binary.charCodeAt(20) << 24) |
        (binary.charCodeAt(21) << 16) |
        (binary.charCodeAt(22) << 8) |
        binary.charCodeAt(23);
      if (width > 0 && height > 0) return { width, height, format: 'PNG' };
    }

    if (isJpeg && len >= 4) {
      let i = 2;
      while (i + 9 < len) {
        if (binary.charCodeAt(i) !== 0xff) break;
        const marker = binary.charCodeAt(i + 1);
        if (
          marker === 0xc0 ||
          marker === 0xc1 ||
          marker === 0xc2 ||
          marker === 0xc3
        ) {
          const height = (binary.charCodeAt(i + 5) << 8) | binary.charCodeAt(i + 6);
          const width = (binary.charCodeAt(i + 7) << 8) | binary.charCodeAt(i + 8);
          if (width > 0 && height > 0) return { width, height, format: 'JPEG' };
          break;
        }
        const segLen = (binary.charCodeAt(i + 2) << 8) | binary.charCodeAt(i + 3);
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Converts any image DataURL (PNG, JPEG, WebP, SVG) into a crisp high-resolution PNG
 * scaled up to maxDim px for 300+ DPI print quality inside async PDF generators.
 */
async function rasterizeHighResLogoPng(dataUrl: string, maxDim = 900): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 300;
        const natH = img.naturalHeight || 300;
        const scale = Math.min(maxDim / natW, maxDim / natH, 3);
        const targetW = Math.max(120, Math.round(natW * Math.max(1, scale)));
        const targetH = Math.max(120, Math.round(natH * Math.max(1, scale)));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function appendPdfFooter(doc: jsPDF, shop: Shop, pageNumber: number, totalPages: number): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setDrawColor(218, 212, 200);
  doc.setLineWidth(0.25);
  doc.line(14, pageHeight - 15, pageWidth - 14, pageHeight - 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(115, 110, 102);
  const leftNote = shop.branding?.invoiceFooterText || 'Thank you for your patronage.';
  doc.text(leftNote.slice(0, 82), 14, pageHeight - 9.5);

  if (shop.branding?.showCreatorAttributionOnPdf !== false) {
    doc.setTextColor(145, 140, 132);
    doc.text('Crafted by Jitesh Kumar', pageWidth / 2, pageHeight - 9.5, { align: 'center' });
  }

  doc.setTextColor(115, 110, 102);
  doc.text(`Page ${pageNumber} of ${totalPages}`, pageWidth - 14, pageHeight - 9.5, {
    align: 'right',
  });
}

function finalizeFooters(doc: jsPDF, shop: Shop): void {
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    appendPdfFooter(doc, shop, p, totalPages);
  }
}

function drawShopHeader(
  doc: jsPDF,
  shop: Shop,
  palette: TemplatePalette,
  docLabel: string,
  metaLines: Array<[string, string]>,
  preparedLogoUrl?: string | null
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const isLightHeader = shop.branding?.invoiceTemplate === 'minimal_premium';
  const headerH = 40;

  doc.setFillColor(...palette.headerBg);
  doc.rect(0, 0, pageWidth, headerH, 'F');

  // Crisp gold/accent bar at bottom of header
  doc.setFillColor(...palette.accent);
  doc.rect(0, headerH - 1.2, pageWidth, 1.2, 'F');

  let textStartX = 14;
  const logoCandidate = preparedLogoUrl || shop.logoDataUrl;
  if (logoCandidate && logoCandidate.startsWith('data:image/')) {
    const dim = getPngOrJpegDimensions(logoCandidate);
    if (dim) {
      try {
        const boxMax = 24;
        const ratio = dim.width / dim.height;
        const drawW = ratio >= 1 ? boxMax : boxMax * ratio;
        const drawH = ratio >= 1 ? boxMax / ratio : boxMax;
        const offsetX = 14 + (boxMax - drawW) / 2;
        const offsetY = 7.5 + (boxMax - drawH) / 2;
        doc.addImage(logoCandidate, dim.format, offsetX, offsetY, drawW, drawH, undefined, 'NONE');
        textStartX = 43;
      } catch {
        textStartX = 14;
      }
    }
  }

  const leftMaxWidth = pageWidth - textStartX - 68;
  doc.setTextColor(...palette.headerText);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  const titleLines = doc.splitTextToSize((shop.name || 'JEWELLERY ATELIER').toUpperCase(), leftMaxWidth);
  doc.text(titleLines.slice(0, 2), textStartX, 13);

  const afterTitleY = 13 + Math.min(2, titleLines.length) * 5.6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const addrLine = `${shop.address || ''}${shop.state ? `, ${shop.state}` : ''}${shop.pincode ? ` - ${shop.pincode}` : ''}`;
  const wrappedAddr = doc.splitTextToSize(addrLine, leftMaxWidth);
  doc.text(wrappedAddr.slice(0, 2), textStartX, afterTitleY);

  const contactY = afterTitleY + Math.min(2, wrappedAddr.length) * 4 + 1;
  const contactLine = `Tel: ${shop.phone || '—'}${shop.email ? `  |  ${shop.email}` : ''}${shop.gstin ? `  |  GSTIN: ${shop.gstin}` : ''}`;
  const wrappedContact = doc.splitTextToSize(contactLine, leftMaxWidth);
  doc.text(wrappedContact.slice(0, 1), textStartX, Math.min(contactY, headerH - 4.5));

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  const badgeColor: [number, number, number] = isLightHeader ? palette.accent : [236, 208, 152];
  doc.setTextColor(...badgeColor);
  doc.text(docLabel, pageWidth - 14, 12.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(...palette.headerText);
  metaLines.forEach(([label, value], i) => {
    doc.text(`${label}: ${String(value ?? '—')}`, pageWidth - 14, 19 + i * 5.2, { align: 'right' });
  });

  return headerH + 6;
}

function triggerHiddenIframePrint(doc: jsPDF, fallbackFilename: string): void {
  try {
    doc.autoPrint();
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        savePdfSafely(doc, fallbackFilename);
      }
      window.setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(url);
      }, 60000);
    };
  } catch {
    savePdfSafely(doc, fallbackFilename);
  }
}

export async function generateInvoicePdf(
  invoice: Invoice,
  shop: Shop,
  options: { duplicateCopy?: boolean; mode?: 'download' | 'preview' | 'print' } = {}
): Promise<string | void> {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const highResLogo = shop.logoDataUrl ? await rasterizeHighResLogoPng(shop.logoDataUrl, 900) : null;

  const docTitle =
    invoice.docType === 'quotation'
      ? 'QUOTATION / ESTIMATE'
      : invoice.docType === 'credit_note'
        ? 'CREDIT NOTE'
        : options.duplicateCopy
          ? 'TAX INVOICE (DUPLICATE)'
          : 'TAX INVOICE';

  let y = drawShopHeader(
    doc,
    shop,
    palette,
    docTitle,
    [
      ['Invoice No', invoice.invoiceNumber],
      ['Date', invoice.invoiceDate],
      ['Status', (invoice.status || 'paid').toUpperCase()],
    ],
    highResLogo
  );

  // Customer & Billing Block
  const custAddrLines = invoice.customerAddress
    ? doc.splitTextToSize(invoice.customerAddress, (pageWidth - 40) / 2)
    : [];
  const blockH = Math.max(26, 19 + Math.min(2, custAddrLines.length) * 4.2);

  doc.setFillColor(...palette.subtleBg);
  doc.setDrawColor(...palette.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(14, y, pageWidth - 28, blockH, 1.5, 1.5, 'FD');

  doc.setTextColor(95, 90, 82);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('BILLED TO', 18, y + 5.5);
  doc.text('PAYMENT & REFERENCE', pageWidth / 2 + 4, y + 5.5);

  doc.setTextColor(20, 19, 17);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text((invoice.customerName || 'Walk-in Customer').slice(0, 60), 18, y + 11.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.text(`Phone: ${invoice.customerPhone || '—'}`, 18, y + 16);
  if (custAddrLines.length > 0) {
    doc.text(custAddrLines.slice(0, 2), 18, y + 20.6);
  }

  doc.text(`Payment Mode: ${invoice.paymentMode || 'Cash'}`, pageWidth / 2 + 4, y + 11.2);
  doc.text(`Due Date: ${invoice.dueDate || 'Immediate'}`, pageWidth / 2 + 4, y + 16);
  if (invoice.customerGstin) {
    doc.text(`Customer GSTIN: ${invoice.customerGstin}`, pageWidth / 2 + 4, y + 20.8);
  } else if (invoice.createdByName) {
    doc.text(`Billed By: ${invoice.createdByName.slice(0, 42)}`, pageWidth / 2 + 4, y + 20.8);
  }

  y += blockH + 5;

  const items = invoice.items || [];
  const totalGross = items.reduce((s, it) => s + (it.grossWeight || 0), 0);
  const totalStone = items.reduce((s, it) => s + (it.stoneWeight || 0), 0);
  const totalNet = items.reduce((s, it) => s + (it.netWeight || 0), 0);

  const tableRows = items.map((item, idx) => [
    String(idx + 1),
    `${item.productName}${item.quantity > 1 ? ` (x${item.quantity})` : ''}\nSKU: ${item.sku}${item.huid ? ` | HUID: ${item.huid}` : ''}`,
    `${(item.metalType || '').toUpperCase()} ${item.purity || ''}`,
    `${(item.grossWeight || 0).toFixed(3)}g`,
    `${(item.stoneWeight || 0).toFixed(3)}g`,
    `${(item.netWeight || 0).toFixed(3)}g`,
    pdfCurrency(item.appliedRatePerGram || 0, shop.currency),
    pdfCurrency((item.wastageAmount || 0) + (item.makingAmount || 0), shop.currency),
    pdfCurrency(item.stoneCharges || 0, shop.currency),
    pdfCurrency(item.taxableValue || 0, shop.currency),
    pdfCurrency(item.gstAmount || 0, shop.currency),
    pdfCurrency(item.lineTotal || 0, shop.currency),
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [
      [
        '#',
        'Item & Hallmark',
        'Metal',
        'Gross',
        'Stone',
        'Net Wt',
        'Rate/g',
        'Wst+Mkg',
        'Stone Chg',
        'Taxable',
        'GST',
        'Total',
      ],
    ],
    body: tableRows,
    foot: [
      [
        '',
        `TOTAL (${items.length} Line${items.length === 1 ? '' : 's'})`,
        '',
        `${totalGross.toFixed(3)}g`,
        `${totalStone.toFixed(3)}g`,
        `${totalNet.toFixed(3)}g`,
        '',
        '',
        '',
        pdfCurrency(invoice.subtotal || invoice.taxableValue || 0, shop.currency),
        pdfCurrency(invoice.totalTax || 0, shop.currency),
        pdfCurrency(invoice.grandTotal || 0, shop.currency),
      ],
    ],
    theme: 'grid',
    styles: {
      fontSize: 7.2,
      cellPadding: 2,
      textColor: [24, 23, 20],
      lineColor: palette.border,
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: palette.tableHeadBg,
      textColor: palette.tableHeadText,
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    footStyles: {
      fillColor: palette.subtleBg,
      textColor: [20, 19, 17],
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    alternateRowStyles: {
      fillColor: palette.zebraBg,
    },
    columnStyles: {
      0: { cellWidth: 6, halign: 'center' },
      1: { cellWidth: 36 },
      2: { cellWidth: 16 },
      3: { cellWidth: 13, halign: 'right' },
      4: { cellWidth: 12, halign: 'right' },
      5: { cellWidth: 13, halign: 'right' },
      6: { cellWidth: 16, halign: 'right' },
      7: { cellWidth: 17, halign: 'right' },
      8: { cellWidth: 14, halign: 'right' },
      9: { cellWidth: 17, halign: 'right' },
      10: { cellWidth: 13, halign: 'right' },
      11: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
    },
  });

  const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  y = (lastTable?.finalY ?? y + 40) + 6;

  // Build financial summary lines first so we know exact height needed
  const summaryLines: Array<[string, string, boolean?]> = [
    ['Taxable Value', pdfCurrency(invoice.taxableValue || 0, shop.currency)],
    ['Discount', `- ${pdfCurrency(invoice.discount || 0, shop.currency)}`],
  ];
  if ((invoice.igst || 0) > 0) {
    summaryLines.push(['IGST', pdfCurrency(invoice.igst, shop.currency)]);
  } else {
    summaryLines.push(['CGST', pdfCurrency(invoice.cgst || 0, shop.currency)]);
    summaryLines.push(['SGST', pdfCurrency(invoice.sgst || 0, shop.currency)]);
  }
  summaryLines.push(['Round-off', pdfCurrency(invoice.roundOff || 0, shop.currency)]);
  if ((invoice.oldGoldCredit || 0) > 0) {
    summaryLines.push(['Old Gold Adjustment', `- ${pdfCurrency(invoice.oldGoldCredit, shop.currency)}`]);
  }
  if ((invoice.advanceAdjusted || 0) > 0) {
    summaryLines.push(['Advance Adjusted', `- ${pdfCurrency(invoice.advanceAdjusted, shop.currency)}`]);
  }
  summaryLines.push(['GRAND TOTAL', pdfCurrency(invoice.grandTotal || 0, shop.currency), true]);
  summaryLines.push(['Amount Paid', pdfCurrency(invoice.amountPaid || 0, shop.currency)]);
  summaryLines.push(['Balance Due', pdfCurrency(invoice.balanceDue || 0, shop.currency), true]);

  const boxH = summaryLines.length * 5.6 + 6;
  const neededBottomH = Math.max(boxH, 48) + 26;
  if (y + neededBottomH > pageHeight - 18) {
    doc.addPage();
    y = 18;
  }

  // Left: Amount in Words + Notes + Terms + High-DPI QR
  const leftBoxW = 104;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(70, 66, 60);
  doc.text('AMOUNT IN WORDS', 14, y + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(20, 19, 17);
  const wordsLines = doc.splitTextToSize(numberToWordsINR(invoice.grandTotal || 0), leftBoxW);
  doc.text(wordsLines, 14, y + 9);

  let leftY = y + 9 + wordsLines.length * 4 + 3;
  if (invoice.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(70, 66, 60);
    doc.text('INVOICE NOTES', 14, leftY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    const noteLines = doc.splitTextToSize(invoice.notes, leftBoxW - 26);
    doc.text(noteLines.slice(0, 3), 14, leftY + 3.8);
    leftY += 4 + Math.min(3, noteLines.length) * 3.6 + 2;
  }

  const termY = leftY;
  if (shop.branding?.termsAndConditions) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(70, 66, 60);
    doc.text('TERMS & EXCHANGE POLICY', 14, termY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    const termsText = `${shop.branding.termsAndConditions}${shop.branding.returnPolicy ? ` | ${shop.branding.returnPolicy}` : ''}`;
    const termLines = doc.splitTextToSize(termsText, leftBoxW - 28);
    doc.text(termLines.slice(0, 5), 14, termY + 4);
  }

  // High-resolution 600px QR Code embedded losslessly
  try {
    const dueOrTotal = (invoice.balanceDue || 0) > 0 ? invoice.balanceDue : invoice.grandTotal || 0;
    const upiUri = shop.branding?.upiId
      ? `upi://pay?pa=${encodeURIComponent(shop.branding.upiId)}&pn=${encodeURIComponent(shop.name)}&am=${Number(dueOrTotal).toFixed(2)}&cu=${shop.currency}&tn=${encodeURIComponent(invoice.invoiceNumber)}`
      : `${shop.name} | ${invoice.invoiceNumber} | ${pdfCurrency(invoice.grandTotal || 0, shop.currency)}`;
    const qrDataUrl = await QRCode.toDataURL(upiUri, {
      margin: 1,
      width: 600,
      errorCorrectionLevel: 'H',
    });
    const qrY = Math.min(termY - 1, pageHeight - 54);
    doc.addImage(qrDataUrl, 'PNG', 94, qrY, 23, 23, undefined, 'NONE');
  } catch {
    // non-fatal QR fallback
  }

  // Right: Financial Summary Box
  const sumX = 122;
  const sumW = pageWidth - 14 - sumX;
  doc.setFillColor(...palette.subtleBg);
  doc.setDrawColor(...palette.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(sumX, y, sumW, boxH, 1.5, 1.5, 'FD');

  summaryLines.forEach(([lbl, val, bold], idx) => {
    const lineY = y + 6 + idx * 5.6;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 8.8 : 8);
    doc.setTextColor(bold ? 20 : 65, bold ? 19 : 62, bold ? 17 : 58);
    doc.text(lbl, sumX + 4, lineY);
    doc.text(val, sumX + sumW - 4, lineY, { align: 'right' });
  });

  // Signatures positioned safely above footer
  const sigY = Math.min(Math.max(y + boxH + 16, 250), pageHeight - 25);
  doc.setDrawColor(160, 155, 146);
  doc.setLineWidth(0.25);
  doc.line(14, sigY, 68, sigY);
  doc.line(pageWidth - 68, sigY, pageWidth - 14, sigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(80, 76, 70);
  doc.text('Customer Signature', 41, sigY + 4.5, { align: 'center' });
  doc.text(`For ${shop.name}`, pageWidth - 41, sigY + 4.5, { align: 'center' });

  finalizeFooters(doc, shop);

  const fileSuffix = options.duplicateCopy ? '_DUPLICATE' : '';
  const filename = `${sanitizeFileName(invoice.invoiceNumber)}${fileSuffix}.pdf`;

  if (options.mode === 'preview') {
    const blob = doc.output('blob');
    const pdfBlob =
      blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
    return URL.createObjectURL(pdfBlob);
  }
  if (options.mode === 'print') {
    triggerHiddenIframePrint(doc, filename);
    return;
  }
  savePdfSafely(doc, filename);
}

export function generateOldGoldReceiptPdf(exchange: OldGoldExchange, shop: Shop): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'OLD GOLD EXCHANGE RECEIPT', [
    ['Receipt No', exchange.receiptNumber],
    ['Date', exchange.exchangeDate || '—'],
    ['Tested By', exchange.staffName || 'Authorized Staff'],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Field', 'Recorded Specification']],
    body: [
      ['Customer Name', `${exchange.customerName} (${exchange.customerPhone || 'N/A'})`],
      ['Item Description', exchange.description],
      ['Metal Type', (exchange.metalType || 'gold').toUpperCase()],
      ['Claimed Purity', exchange.claimedPurity || 'Not specified'],
      ['Tested Purity (%)', `${(exchange.testedPurityPercent || 0).toFixed(2)}%`],
      ['Gross Weight', `${(exchange.grossWeight || 0).toFixed(3)} g`],
      ['Stone / Dust Weight', `${(exchange.stoneWeight || 0).toFixed(3)} g`],
      ['Net Metal Weight', `${(exchange.netWeight || 0).toFixed(3)} g`],
      ['Melting / Testing Deduction', `${(exchange.deductionPercent || 0).toFixed(2)}%`],
      ['Final Accepted Pure Weight', `${(exchange.finalAcceptedWeight || 0).toFixed(3)} g`],
      ['Applied Rate per Gram', pdfCurrency(exchange.appliedRate, shop.currency)],
      ['Total Accepted Value', pdfCurrency(exchange.totalValue, shop.currency)],
      ['Status', (exchange.status || 'recorded').replace(/_/g, ' ').toUpperCase()],
      ['Testing Notes', exchange.testingNotes || '—'],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 9, cellPadding: 3, lineColor: palette.border, lineWidth: 0.2 },
  });

  const sigY = 240;
  doc.setDrawColor(160, 155, 146);
  doc.line(14, sigY, 72, sigY);
  doc.line(138, sigY, 196, sigY);
  doc.setFontSize(8.5);
  doc.text('Customer Acknowledgement', 43, sigY + 5, { align: 'center' });
  doc.text('Authorized Assayer / Staff', 167, sigY + 5, { align: 'center' });
  finalizeFooters(doc, shop);
  savePdfSafely(doc, `${sanitizeFileName(exchange.receiptNumber)}.pdf`);
}

export function generateRepairReceiptPdf(repair: RepairOrder, shop: Shop): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'JEWELLERY REPAIR RECEIPT', [
    ['Job ID', repair.jobId],
    ['Status', (repair.status || 'received').toUpperCase()],
    ['Delivery Date', repair.deliveryDate || 'TBD'],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Detail', 'Value']],
    body: [
      ['Customer', `${repair.customerName} (${repair.customerPhone || '—'})`],
      ['Item Description', repair.itemDescription],
      ['Metal & Purity', `${repair.metalType || '—'} ${repair.purity || ''}`],
      ['Received Weight', `${(repair.receivedWeight || 0).toFixed(3)} g`],
      ['Problem / Work Required', repair.problemDescription],
      ['Assigned Karigar', repair.assignedKarigarName || 'Unassigned'],
      ['Estimated Cost', pdfCurrency(repair.estimatedCost, shop.currency)],
      ['Final Charges', pdfCurrency(repair.finalCharges ?? repair.estimatedCost, shop.currency)],
      ['Advance Paid', pdfCurrency(repair.advancePaid ?? 0, shop.currency)],
      ['Payment Status', (repair.paymentStatus || 'unpaid').toUpperCase()],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 9, cellPadding: 3, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `${sanitizeFileName(repair.jobId)}.pdf`);
}

export function generateCustomOrderReceiptPdf(order: CustomOrder, shop: Shop): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'CUSTOM ORDER BOOKING SLIP', [
    ['Order No', order.orderNumber],
    ['Stage', (order.status || 'new').replace(/_/g, ' ').toUpperCase()],
    ['Delivery', order.expectedDeliveryDate || 'TBD'],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Specification', 'Recorded Details']],
    body: [
      ['Customer Name', `${order.customerName} (${order.customerPhone || '—'})`],
      ['Design Reference', order.designRef || 'Bespoke'],
      ['Jewellery Specification', order.description],
      ['Metal & Purity', `${order.metalType || 'Gold'} ${order.purity || '22K'}`],
      ['Estimated Weight', `${(order.estimatedWeight || 0).toFixed(3)} g`],
      ['Estimated Value', pdfCurrency(order.estimatedPrice, shop.currency)],
      ['Advance Paid', pdfCurrency(order.advancePaid, shop.currency)],
      ['Remaining Balance', pdfCurrency(order.remainingPayment, shop.currency)],
      ['Assigned Karigar', order.assignedKarigarName || 'Not yet assigned'],
      ['Notes', order.notes || '—'],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 9, cellPadding: 3, lineColor: palette.border, lineWidth: 0.2 },
  });

  const sigY = 238;
  doc.setDrawColor(160, 155, 146);
  doc.line(14, sigY, 72, sigY);
  doc.line(138, sigY, 196, sigY);
  doc.setFontSize(8.5);
  doc.text('Customer Signature', 43, sigY + 5, { align: 'center' });
  doc.text(`For ${shop.name}`, 167, sigY + 5, { align: 'center' });
  finalizeFooters(doc, shop);
  savePdfSafely(doc, `${sanitizeFileName(order.orderNumber)}.pdf`);
}

export async function generateProductTagPdf(product: Product, shop: Shop): Promise<void> {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const highResLogo = shop.logoDataUrl ? await rasterizeHighResLogoPng(shop.logoDataUrl, 900) : null;
  const y = drawShopHeader(
    doc,
    shop,
    palette,
    'JEWELLERY TAG & SPECIFICATION',
    [
      ['SKU', product.sku],
      ['Barcode', product.barcode || product.sku],
      ['Status', (product.status || 'in_stock').replace(/_/g, ' ').toUpperCase()],
    ],
    highResLogo
  );

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Attribute', 'Specification']],
    body: [
      ['Product Name', product.name],
      ['Category / Type', `${(product.category || '').toUpperCase()} ${product.jewelleryType ? `(${product.jewelleryType})` : ''}`],
      ['Metal & Purity', `${(product.metalType || '').toUpperCase()} · ${product.purity}`],
      ['HUID Hallmark', product.huid || '—'],
      ['Gross / Stone / Net Wt', `${(product.grossWeight || 0).toFixed(3)}g / ${(product.stoneWeight || 0).toFixed(3)}g / ${(product.netWeight || 0).toFixed(3)}g`],
      ['Wastage', `${product.wastageValue ?? 0} ${product.wastageType === 'gram' ? 'g' : '%'}`],
      ['Making Charges', `${pdfCurrency(product.makingCharges || 0, shop.currency)} (${product.makingChargeType || 'per_gram'})`],
      ['Stone Charges', pdfCurrency(product.stoneCharges || 0, shop.currency)],
      ['Stock Quantity', `${product.quantity} ${product.unit}`],
      ['Tag / Selling Price', product.sellingPrice ? pdfCurrency(product.sellingPrice, shop.currency) : 'Calculated at live metal rate'],
      ['Supplier / Collection', `${product.supplierName || '—'} · ${product.collectionName || '—'}`],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 9, cellPadding: 2.8, lineColor: palette.border, lineWidth: 0.2 },
  });

  const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 90;

  try {
    const qrDataUrl = await QRCode.toDataURL(
      JSON.stringify({
        id: product.id,
        sku: product.sku,
        purity: product.purity,
        netWt: product.netWeight,
        huid: product.huid || '',
      }),
      { width: 600, margin: 1, errorCorrectionLevel: 'H' }
    );
    doc.addImage(qrDataUrl, 'PNG', 14, lastY + 8, 34, 34, undefined, 'NONE');

    const canvas = document.createElement('canvas');
    JsBarcode(canvas, product.barcode || product.sku, {
      format: 'CODE128',
      width: 4,
      height: 140,
      displayValue: true,
      fontSize: 30,
      margin: 10,
      background: '#ffffff',
      lineColor: '#141311',
    });
    const barcodeUrl = canvas.toDataURL('image/png');
    doc.addImage(barcodeUrl, 'PNG', 54, lastY + 10, 84, 28, undefined, 'NONE');
  } catch {
    // non-fatal barcode fallback
  }

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `Tag_${sanitizeFileName(product.sku)}.pdf`);
}

export function generatePurchaseVoucherPdf(purchase: Purchase, shop: Shop): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, `SUPPLIER ${(purchase.entryType || 'purchase').toUpperCase()} VOUCHER`, [
    ['Ref #', purchase.purchaseNumber],
    ['Date', purchase.purchaseDate],
    ['Type', (purchase.entryType || 'purchase').toUpperCase()],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Field', 'Details']],
    body: [
      ['Supplier', purchase.supplierName],
      ['Product / Lot Details', purchase.productDetails || '—'],
      ['Metal & Purity', `${purchase.metalType || '—'} ${purchase.purity || ''}`],
      ['Weight', purchase.weight ? `${purchase.weight.toFixed(3)} g` : '—'],
      ['Purchase Rate / g', purchase.purchaseRate ? pdfCurrency(purchase.purchaseRate, shop.currency) : '—'],
      ['Making Charges', pdfCurrency(purchase.makingCharges || 0, shop.currency)],
      ['Tax / GST', pdfCurrency(purchase.taxAmount || 0, shop.currency)],
      ['Total Cost', pdfCurrency(purchase.totalCost, shop.currency)],
      ['Amount Paid', pdfCurrency(purchase.amountPaid, shop.currency)],
      ['Outstanding Balance', pdfCurrency(purchase.outstandingBalance, shop.currency)],
      ['Notes', purchase.notes || '—'],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 9, cellPadding: 3, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `${sanitizeFileName(purchase.purchaseNumber)}.pdf`);
}

export function generateExpenseVoucherPdf(expense: Expense, shop: Shop): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'EXPENSE PAYMENT VOUCHER', [
    ['Date', expense.expenseDate],
    ['Category', (expense.category || 'other').toUpperCase()],
    ['Mode', expense.paymentMethod],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Particulars', 'Details']],
    body: [
      ['Expense Title', expense.title],
      ['Category', (expense.category || 'other').toUpperCase()],
      ['Amount', pdfCurrency(expense.amount, shop.currency)],
      ['Amount in Words', numberToWordsINR(expense.amount)],
      ['Payment Method', expense.paymentMethod],
      ['Recurring Schedule', expense.isRecurring ? expense.recurringInterval || 'Yes' : 'One-time'],
      ['Notes', expense.notes || '—'],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 9, cellPadding: 3, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `Expense_${sanitizeFileName(expense.title)}_${expense.expenseDate}.pdf`);
}

export function generateKarigarJobSlipPdf(job: KarigarJob, shop: Shop): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'KARIGAR JOB ISSUE & RETURN SLIP', [
    ['Job Ref', job.jobRef],
    ['Karigar', job.karigarName],
    ['Status', (job.status || 'issued').replace(/_/g, ' ').toUpperCase()],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Job Metric', 'Recorded Value']],
    body: [
      ['Karigar Name', job.karigarName],
      ['Metal & Purity', `${job.metalType || 'Gold'} ${job.purity || '22K'}`],
      ['Weight Issued', `${(job.weightIssued || 0).toFixed(3)} g`],
      ['Weight Returned', `${(job.weightReturned || 0).toFixed(3)} g`],
      ['Wastage Recorded', `${(job.wastageRecorded || 0).toFixed(3)} g`],
      ['Discrepancy Weight', `${(job.discrepancyWeight ?? 0).toFixed(3)} g`],
      ['Approved By', job.discrepancyApprovedBy || '—'],
      ['Labour Charges', pdfCurrency(job.labourCharges, shop.currency)],
      ['Amount Paid', pdfCurrency(job.amountPaid || 0, shop.currency)],
      ['Payment Status', (job.paymentStatus || 'unpaid').toUpperCase()],
      ['Notes', job.notes || '—'],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 9, cellPadding: 3, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `KarigarJob_${sanitizeFileName(job.jobRef)}.pdf`);
}

export function generateCustomerLedgerPdf(
  customer: Customer,
  entries: CustomerLedgerEntry[],
  shop: Shop
): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'CUSTOMER STATEMENT', [
    ['Customer', customer.name],
    ['Phone', customer.phone],
    ['Generated', new Date().toISOString().slice(0, 10)],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Total Spending', 'Outstanding Balance', 'Advance Balance']],
    body: [
      [
        pdfCurrency(customer.totalSpending, shop.currency),
        pdfCurrency(customer.outstandingAmount, shop.currency),
        pdfCurrency(customer.advanceBalance, shop.currency),
      ],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    styles: { fontSize: 9, lineColor: palette.border, lineWidth: 0.2 },
  });

  const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 25;

  autoTable(doc, {
    startY: lastY + 6,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Type', 'Mode', 'Reference', 'Notes', 'Amount']],
    body: entries.map((e) => [
      (e.entryType || '').toUpperCase(),
      e.paymentMode || '—',
      e.referenceNo || '—',
      e.notes || '—',
      pdfCurrency(e.amount, shop.currency),
    ]),
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 8.5, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `Ledger_${sanitizeFileName(customer.name)}.pdf`);
}

export function generateKarigarStatementPdf(
  karigar: Karigar,
  jobs: KarigarJob[],
  shop: Shop
): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'KARIGAR RECONCILIATION', [
    ['Karigar', karigar.name],
    ['Phone', karigar.phone],
    ['Issued / Returned', `${(karigar.totalIssuedWeight || 0).toFixed(3)}g / ${(karigar.totalReturnedWeight || 0).toFixed(3)}g`],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Job Ref', 'Metal', 'Issued', 'Returned', 'Wastage', 'Discrepancy', 'Labour', 'Status']],
    body: jobs.map((j) => [
      j.jobRef,
      `${j.metalType || ''} ${j.purity || ''}`,
      `${(j.weightIssued || 0).toFixed(3)}g`,
      `${(j.weightReturned || 0).toFixed(3)}g`,
      `${(j.wastageRecorded || 0).toFixed(3)}g`,
      `${(j.discrepancyWeight ?? 0).toFixed(3)}g`,
      pdfCurrency(j.labourCharges, shop.currency),
      (j.status || '').toUpperCase(),
    ]),
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 8, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `Karigar_${sanitizeFileName(karigar.name)}.pdf`);
}

export function generateSupplierStatementPdf(
  supplier: Supplier,
  purchases: Purchase[],
  shop: Shop
): void {
  const doc = createHighResPdf('portrait');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, 'SUPPLIER LEDGER STATEMENT', [
    ['Supplier', supplier.businessName],
    ['GSTIN', supplier.gstin || '—'],
    ['Outstanding', pdfCurrency(supplier.outstandingBalance, shop.currency)],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Ref #', 'Date', 'Type', 'Details', 'Weight', 'Total Cost', 'Paid', 'Balance']],
    body: purchases.map((p) => [
      p.purchaseNumber,
      p.purchaseDate,
      (p.entryType || '').toUpperCase(),
      p.productDetails || '—',
      p.weight ? `${p.weight.toFixed(3)}g` : '—',
      pdfCurrency(p.totalCost, shop.currency),
      pdfCurrency(p.amountPaid, shop.currency),
      pdfCurrency(p.outstandingBalance, shop.currency),
    ]),
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 8, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `Supplier_${sanitizeFileName(supplier.businessName)}.pdf`);
}

export function generateMetalRatesReportPdf(shop: Shop, logs: MetalRateLog[]): void {
  const doc = createHighResPdf('landscape');
  const palette = getTemplatePalette(shop);
  const active = shop.activeRates;
  const y = drawShopHeader(doc, shop, palette, 'DAILY METAL RATES & AUDIT LOG', [
    ['Generated', new Date().toISOString().slice(0, 10)],
    ['Source', (active?.source || 'manual').toUpperCase()],
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['24K Market', '24K Shop', '22K Shop', '20K Shop', '18K Shop', '14K Shop', 'Silver Shop', 'Platinum']],
    body: [
      [
        pdfCurrency(active?.gold24kMarket || 0, shop.currency),
        pdfCurrency(active?.gold24kShop || 0, shop.currency),
        pdfCurrency(active?.gold22kShop || 0, shop.currency),
        pdfCurrency(active?.gold20kShop || 0, shop.currency),
        pdfCurrency(active?.gold18kShop || 0, shop.currency),
        pdfCurrency(active?.gold14kShop || 0, shop.currency),
        pdfCurrency(active?.silverShop || 0, shop.currency),
        pdfCurrency(active?.platinumShop || 0, shop.currency),
      ],
    ],
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    styles: { fontSize: 8.5, lineColor: palette.border, lineWidth: 0.2 },
  });

  const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 25;

  autoTable(doc, {
    startY: lastY + 6,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [['Updated By', 'Source', '24K Shop', '22K Shop', '18K Shop', 'Silver Shop', 'Notes']],
    body: logs.map((l) => [
      l.updatedByName || 'Staff',
      (l.source || 'manual').toUpperCase(),
      pdfCurrency(l.gold24kShop, shop.currency),
      pdfCurrency(l.gold22kShop, shop.currency),
      pdfCurrency(l.gold18kShop, shop.currency),
      pdfCurrency(l.silverShop, shop.currency),
      l.notes || '—',
    ]),
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 8, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `Metal_Rates_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generateBusinessReportPdf(
  title: string,
  headers: string[],
  rows: string[][],
  shop: Shop
): void {
  const doc = createHighResPdf('landscape');
  const palette = getTemplatePalette(shop);
  const y = drawShopHeader(doc, shop, palette, title.toUpperCase(), [
    ['Generated', new Date().toISOString().slice(0, 10)],
    ['Financial Year', shop.financialYear || 'Current'],
  ]);

  const safeRows =
    rows.length > 0
      ? rows.map((r) => r.map((cell) => String(cell ?? '—')))
      : [headers.map((_, i) => (i === 0 ? 'No records found' : '—'))];

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [headers],
    body: safeRows,
    headStyles: { fillColor: palette.tableHeadBg, textColor: palette.tableHeadText },
    alternateRowStyles: { fillColor: palette.zebraBg },
    styles: { fontSize: 8, cellPadding: 2.5, lineColor: palette.border, lineWidth: 0.2 },
  });

  finalizeFooters(doc, shop);
  savePdfSafely(doc, `${sanitizeFileName(title)}.pdf`);
}

export function generateExpenseReportPdf(expenses: Expense[], shop: Shop): void {
  generateBusinessReportPdf(
    'Expense Financial Report',
    ['Date', 'Title', 'Category', 'Payment Method', 'Recurring', 'Amount'],
    expenses.map((e) => [
      e.expenseDate,
      e.title,
      (e.category || 'other').toUpperCase(),
      e.paymentMethod,
      e.isRecurring ? e.recurringInterval || 'Yes' : 'No',
      pdfCurrency(e.amount, shop.currency),
    ]),
    shop
  );
}
