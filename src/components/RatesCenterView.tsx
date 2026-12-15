import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, Coins, Download, Globe, History, RefreshCw } from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { formatCurrency, generateSafeId, roundMoney } from '../lib/math';
import { generateMetalRatesReportPdf } from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';

export const RatesCenterView: React.FC = () => {
  const { shop, user, userProfile, permissions, metalRates, notify, logAudit } = useApp();
  const active = shop?.activeRates;

  const [gold24kMarket, setGold24kMarket] = useState(
    String(active?.gold24kMarket || '')
  );
  const [gold24kShop, setGold24kShop] = useState(String(active?.gold24kShop || ''));
  const [gold22kShop, setGold22kShop] = useState(String(active?.gold22kShop || ''));
  const [gold20kShop, setGold20kShop] = useState(String(active?.gold20kShop || ''));
  const [gold18kShop, setGold18kShop] = useState(String(active?.gold18kShop || ''));
  const [gold14kShop, setGold14kShop] = useState(String(active?.gold14kShop || ''));
  const [silverMarket, setSilverMarket] = useState(String(active?.silverMarket || ''));
  const [silverShop, setSilverShop] = useState(String(active?.silverShop || ''));
  const [platinumShop, setPlatinumShop] = useState(String(active?.platinumShop || ''));
  const [apiUrl, setApiUrl] = useState(active?.apiUrl || '');
  const [notes, setNotes] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fetchingApi, setFetchingApi] = useState(false);
  const [rateSource, setRateSource] = useState<'manual' | 'api'>(
    active?.source || 'manual'
  );

  const hoursOld = active?.updatedAtIso
    ? (Date.now() - new Date(active.updatedAtIso).getTime()) / 3600000
    : 999;
  const isOutdated =
    !active?.gold24kShop ||
    hoursOld > (shop?.notificationsConfig?.rateUpdateReminderHours ?? 24);

  const handleAutoDerivePurities = (val24: string) => {
    setGold24kShop(val24);
    const num = parseFloat(val24);
    if (Number.isFinite(num) && num > 0) {
      setGold22kShop(String(roundMoney(num * 0.916)));
      setGold20kShop(String(roundMoney(num * 0.833)));
      setGold18kShop(String(roundMoney(num * 0.75)));
      setGold14kShop(String(roundMoney(num * 0.585)));
    }
  };

  const handleFetchFromApi = async () => {
    if (!apiUrl.trim()) {
      notify({
        type: 'info',
        title: 'No External Rate API Configured',
        description:
          'Enter an authenticated JSON rate feed URL returning gold24k/silver per gram, or enter your store rates manually below.',
      });
      return;
    }
    setFetchingApi(true);
    try {
      const res = await fetch(apiUrl.trim());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, number>;
      if (typeof json.gold24k === 'number') {
        setGold24kMarket(String(json.gold24k));
        handleAutoDerivePurities(String(json.gold24k));
      }
      if (typeof json.silver === 'number') {
        setSilverMarket(String(json.silver));
        setSilverShop(String(json.silver));
      }
      setRateSource('api');
      notify({
        type: 'success',
        title: 'Rates fetched from configured API',
        description: 'Review and confirm before publishing to store billing.',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'External API fetch failed',
        description: err instanceof Error ? err.message : 'Check CORS or endpoint format.',
      });
    } finally {
      setFetchingApi(false);
    }
  };

  const handleSaveRates = async () => {
    if (!shop?.id || !user) return;
    const g24 = roundMoney(parseFloat(gold24kShop) || 0);
    const g22 = roundMoney(parseFloat(gold22kShop) || 0);
    const g18 = roundMoney(parseFloat(gold18kShop) || 0);
    const sil = roundMoney(parseFloat(silverShop) || 0);

    if (g24 <= 0 || g22 <= 0 || g18 <= 0 || sil <= 0) {
      notify({
        type: 'error',
        title: 'Invalid metal rates',
        description: '24K, 22K, 18K gold and silver rates must be greater than zero.',
      });
      return;
    }

    setSaving(true);
    const rateId = generateSafeId('rate');
    const nowIso = new Date().toISOString();
    const actorName = userProfile?.displayName || user.displayName || user.email || 'Staff';

    const snapshot = {
      gold24kMarket: roundMoney(parseFloat(gold24kMarket) || g24),
      gold24kShop: g24,
      gold22kShop: g22,
      gold20kShop: roundMoney(parseFloat(gold20kShop) || g24 * 0.833),
      gold18kShop: g18,
      gold14kShop: roundMoney(parseFloat(gold14kShop) || g24 * 0.585),
      silverMarket: roundMoney(parseFloat(silverMarket) || sil),
      silverShop: sil,
      platinumShop: roundMoney(parseFloat(platinumShop) || 0),
      source: rateSource,
      apiUrl: apiUrl.trim(),
      updatedByName: actorName,
      updatedAtIso: nowIso,
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'shops', shop.id, 'metalRates', rateId), {
        id: rateId,
        shopId: shop.id,
        gold24kMarket: snapshot.gold24kMarket,
        gold24kShop: snapshot.gold24kShop,
        gold22kShop: snapshot.gold22kShop,
        gold20kShop: snapshot.gold20kShop,
        gold18kShop: snapshot.gold18kShop,
        gold14kShop: snapshot.gold14kShop,
        silverMarket: snapshot.silverMarket,
        silverShop: snapshot.silverShop,
        platinumShop: snapshot.platinumShop,
        source: rateSource,
        notes: notes.trim(),
        updatedByUid: user.uid,
        updatedByName: actorName,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'shops', shop.id), {
        activeRates: snapshot,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await logAudit({
        action: 'UPDATE_RATES',
        module: 'rates',
        entityId: rateId,
        summary: `Updated rates: 24K=${g24}, 22K=${g22}, 18K=${g18}, Silver=${sil}`,
      });

      setConfirmOpen(false);
      setNotes('');
      notify({
        type: 'success',
        title: 'Store rates published',
        description: 'Historical invoices remain locked at their original transaction rates.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/metalRates`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">
            Gold &amp; Silver Rate Center
          </h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Manage market reference vs shop selling rates. Historical invoices always preserve their original applied rate.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {isOutdated ? (
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
              <AlertCircle className="w-4 h-4" />
              {active?.gold24kShop ? 'Rate Outdated' : 'Rates Not Set'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              {active?.source === 'api' ? 'Live API Feed' : 'Manually Verified'}
            </span>
          )}
          {shop && (
            <button
              type="button"
              onClick={() => generateMetalRatesReportPdf(shop, metalRates)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] font-medium hover:border-[#9E7430] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430] dark:text-[#CFA75E]" />
              Rates &amp; History PDF
            </button>
          )}
        </div>
      </div>

      {/* Current Active Rate Board */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          ['24K Gold (999)', active?.gold24kShop || 0],
          ['22K Gold (916)', active?.gold22kShop || 0],
          ['18K Gold (750)', active?.gold18kShop || 0],
          ['Silver (999)', active?.silverShop || 0],
          ['Platinum (950)', active?.platinumShop || 0],
        ].map(([label, val]) => (
          <div
            key={String(label)}
            className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-4"
          >
            <p className="text-xs text-[#6F6A62] dark:text-[#A49D92]">{label} / g</p>
            <p className="font-mono text-xl font-semibold mt-1 tabular-nums">
              {formatCurrency(Number(val), shop?.currency)}
            </p>
          </div>
        ))}
      </div>

      {/* Rate Configuration & Entry */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Coins className="w-4 h-4 text-[#9E7430]" />
              Update Daily Store Selling Rates (Per Gram)
            </h2>
            <span className="text-xs text-[#6F6A62] dark:text-[#A49D92]">
              No fabricated live prices
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                24K Market Reference Rate
              </label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={gold24kMarket}
                onChange={(e) => setGold24kMarket(e.target.value)}
                placeholder="e.g. 7650"
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                24K Shop Selling Rate *
              </label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={gold24kShop}
                onChange={(e) => handleAutoDerivePurities(e.target.value)}
                placeholder="Auto-calculates 22K/18K"
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">22K Shop Rate *</label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={gold22kShop}
                onChange={(e) => setGold22kShop(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">18K Shop Rate *</label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={gold18kShop}
                onChange={(e) => setGold18kShop(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">20K Shop Rate</label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={gold20kShop}
                onChange={(e) => setGold20kShop(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">14K Shop Rate</label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={gold14kShop}
                onChange={(e) => setGold14kShop(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Silver Market Rate</label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={silverMarket}
                onChange={(e) => setSilverMarket(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Silver Shop Rate *</label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={silverShop}
                onChange={(e) => setSilverShop(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Platinum Shop Rate</label>
              <input
                type="number"
                step="0.01"
                disabled={!permissions.canEditRates}
                value={platinumShop}
                onChange={(e) => setPlatinumShop(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Change Reason / Note</label>
              <input
                type="text"
                disabled={!permissions.canEditRates}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Morning IBJA opening adjustment"
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-sm"
              />
            </div>
          </div>

          {permissions.canEditRates ? (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="px-5 py-2.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-sm font-medium cursor-pointer"
              >
                Review &amp; Publish Rates
              </button>
            </div>
          ) : (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Only Owners and Managers can modify store bullion rates.
            </p>
          )}
        </div>

        {/* Optional External Rate API Setup */}
        <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#9E7430]" />
            <h2 className="text-base font-semibold">Authentic Rate API Setup</h2>
          </div>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] leading-relaxed">
            If your bullion dealer or market provider supplies a JSON rate endpoint (returning <code className="font-mono">gold24k</code> and <code className="font-mono">silver</code> per gram), enter it here. Otherwise use manual rate entry—we never fabricate market prices.
          </p>
          <div>
            <label className="block text-xs font-medium mb-1">Endpoint URL</label>
            <input
              type="url"
              disabled={!permissions.canEditRates}
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://rates.yourdomain.com/latest.json"
              className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent text-xs font-mono"
            />
          </div>
          <button
            type="button"
            disabled={!permissions.canEditRates || fetchingApi}
            onClick={() => void handleFetchFromApi()}
            className="w-full py-2 px-4 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs font-medium flex items-center justify-center gap-2 hover:border-[#9E7430] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetchingApi ? 'animate-spin' : ''}`} />
            {fetchingApi ? 'Fetching...' : 'Fetch Live Rates'}
          </button>
        </div>
      </div>

      {/* Historical Rate Audit Table */}
      <div className="bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <History className="w-4 h-4 text-[#9E7430]" />
          <h3 className="text-sm font-semibold">Historical Rate Log</h3>
        </div>
        {metalRates.length === 0 ? (
          <p className="text-xs text-[#8A8378] py-6 text-center">
            No rate updates logged yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62] dark:text-[#A49D92]">
                  <th className="text-left py-2">Updated By</th>
                  <th className="text-left py-2">Source</th>
                  <th className="text-right py-2">24K Shop</th>
                  <th className="text-right py-2">22K Shop</th>
                  <th className="text-right py-2">18K Shop</th>
                  <th className="text-right py-2">Silver Shop</th>
                  <th className="text-left py-2 pl-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                {metalRates.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 font-medium">{r.updatedByName || 'Staff'}</td>
                    <td className="py-2.5 uppercase text-[11px]">{r.source}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(r.gold24kShop, shop?.currency)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(r.gold22kShop, shop?.currency)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(r.gold18kShop, shop?.currency)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(r.silverShop, shop?.currency)}
                    </td>
                    <td className="py-2.5 pl-4 text-[#6F6A62] dark:text-[#A49D92]">
                      {r.notes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">
              Confirm Store Rate Update
            </h3>
            <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] leading-relaxed">
              New POS invoices will immediately use these rates. All existing historical invoices remain permanently locked at their original transaction rates.
            </p>
            <div className="bg-[#FAF8F4] dark:bg-[#1E1C19] rounded-lg p-3.5 text-xs space-y-1.5 font-mono">
              <div className="flex justify-between">
                <span>24K Gold:</span>
                <span>{formatCurrency(parseFloat(gold24kShop) || 0, shop?.currency)}/g</span>
              </div>
              <div className="flex justify-between">
                <span>22K Gold:</span>
                <span>{formatCurrency(parseFloat(gold22kShop) || 0, shop?.currency)}/g</span>
              </div>
              <div className="flex justify-between">
                <span>18K Gold:</span>
                <span>{formatCurrency(parseFloat(gold18kShop) || 0, shop?.currency)}/g</span>
              </div>
              <div className="flex justify-between">
                <span>Silver:</span>
                <span>{formatCurrency(parseFloat(silverShop) || 0, shop?.currency)}/g</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveRates()}
                className="px-5 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Publishing...' : 'Confirm & Apply'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
