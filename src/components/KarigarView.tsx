import React, { useMemo, useState } from 'react';
import {
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Hammer,
  Plus,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { formatCurrency, generateSafeId, roundMoney, roundWeight } from '../lib/math';
import {
  generateBusinessReportPdf,
  generateKarigarJobSlipPdf,
  generateKarigarStatementPdf,
} from '../lib/pdfGenerator';
import { useApp } from '../context/AppContext';
import type { Karigar, KarigarJob } from '../types/erp';

export const KarigarView: React.FC = () => {
  const {
    shop,
    user,
    userProfile,
    permissions,
    karigars,
    karigarJobs,
    notify,
    logAudit,
  } = useApp();

  const [selectedKarigar, setSelectedKarigar] = useState<Karigar | null>(null);
  const [karigarModal, setKarigarModal] = useState(false);
  const [jobModal, setJobModal] = useState(false);
  const [reconcileJob, setReconcileJob] = useState<KarigarJob | null>(null);

  // Add Karigar Form
  const [kName, setKName] = useState('');
  const [kPhone, setKPhone] = useState('');
  const [kSpecialty, setKSpecialty] = useState('Filigree & Bridal Sets');
  const [kAddress, setKAddress] = useState('');

  // Issue Metal Job Form
  const [jobRef, setJobRef] = useState('');
  const [metalType, setMetalType] = useState('Gold');
  const [purity, setPurity] = useState('22K');
  const [weightIssued, setWeightIssued] = useState('20.000');
  const [labourCharges, setLabourCharges] = useState('4500');
  const [jobNotes, setJobNotes] = useState('');

  // Reconcile Return Form
  const [retWeight, setRetWeight] = useState('');
  const [retWastage, setRetWastage] = useState('');
  const [retPaid, setRetPaid] = useState('');
  const [approveDiscrepancy, setApproveDiscrepancy] = useState(false);

  const activeKarigar = useMemo(
    () =>
      selectedKarigar
        ? karigars.find((k) => k.id === selectedKarigar.id) || selectedKarigar
        : null,
    [karigars, selectedKarigar]
  );

  const activeJobs = useMemo(
    () =>
      activeKarigar
        ? karigarJobs.filter((j) => j.karigarId === activeKarigar.id)
        : karigarJobs,
    [activeKarigar, karigarJobs]
  );

  const handleCreateKarigar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !kName.trim() || !kPhone.trim()) return;
    const id = generateSafeId('kar');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'karigars', id), {
        id,
        shopId: shop.id,
        name: kName.trim(),
        phone: kPhone.trim(),
        specialty: kSpecialty.trim(),
        address: kAddress.trim(),
        totalIssuedWeight: 0,
        totalReturnedWeight: 0,
        balanceLabourDue: 0,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify({ type: 'success', title: `Karigar ${kName.trim()} added` });
      setKarigarModal(false);
      setKName('');
      setKPhone('');
      setKAddress('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shops/${shop.id}/karigars/${id}`);
    }
  };

  const handleIssueMetalJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user || !activeKarigar) return;
    const issued = roundWeight(parseFloat(weightIssued) || 0);
    const labour = roundMoney(parseFloat(labourCharges) || 0);
    if (issued <= 0) {
      notify({ type: 'error', title: 'Issued weight must be greater than zero' });
      return;
    }

    const jobId = generateSafeId('kjob');
    const refStr = jobRef.trim() || `KJ-${Date.now().toString().slice(-5)}`;
    try {
      await runTransaction(db, async (tx) => {
        const kRef = doc(db, 'shops', shop.id, 'karigars', activeKarigar.id);
        const kSnap = await tx.get(kRef);
        if (!kSnap.exists()) throw new Error('Karigar missing');
        const kData = kSnap.data() as Karigar;

        tx.set(doc(db, 'shops', shop.id, 'karigarJobs', jobId), {
          id: jobId,
          shopId: shop.id,
          karigarId: activeKarigar.id,
          karigarName: activeKarigar.name,
          jobRef: refStr,
          metalType,
          purity,
          weightIssued: issued,
          weightReturned: 0,
          wastageRecorded: 0,
          discrepancyWeight: 0,
          labourCharges: labour,
          amountPaid: 0,
          paymentStatus: 'unpaid',
          status: 'issued',
          notes: jobNotes.trim(),
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(kRef, {
          totalIssuedWeight: roundWeight(kData.totalIssuedWeight + issued),
          balanceLabourDue: roundMoney(kData.balanceLabourDue + labour),
          updatedAt: serverTimestamp(),
        });
      });

      await logAudit({
        action: 'KARIGAR_METAL_ISSUED',
        module: 'karigars',
        entityId: jobId,
        summary: `Issued ${issued}g (${metalType} ${purity}) to ${activeKarigar.name} · ${refStr}`,
      });
      notify({ type: 'success', title: `Metal issued to ${activeKarigar.name}` });
      setJobModal(false);
      setJobRef('');
      setJobNotes('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/karigarJobs/${jobId}`);
    }
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop?.id || !user || !reconcileJob) return;

    const returned = roundWeight(parseFloat(retWeight) || 0);
    const wastage = roundWeight(parseFloat(retWastage) || 0);
    const paidNow = roundMoney(parseFloat(retPaid) || 0);
    const discrepancy = roundWeight(
      reconcileJob.weightIssued - (returned + wastage)
    );
    const hasDiscrepancy = Math.abs(discrepancy) > 0.005;

    if (hasDiscrepancy && !approveDiscrepancy) {
      notify({
        type: 'error',
        title: `Weight discrepancy of ${discrepancy.toFixed(3)}g detected`,
        description: 'Authorize the discrepancy review checkbox or adjust weight returned/wastage.',
      });
      return;
    }

    const nextStatus: KarigarJob['status'] =
      hasDiscrepancy && !permissions.canEditRates
        ? 'discrepancy_review'
        : 'reconciled';

    const actorName = userProfile?.displayName || user.displayName || user.email || 'Manager';

    try {
      await runTransaction(db, async (tx) => {
        const jRef = doc(db, 'shops', shop.id, 'karigarJobs', reconcileJob.id);
        const kRef = doc(db, 'shops', shop.id, 'karigars', reconcileJob.karigarId);
        const kSnap = await tx.get(kRef);
        if (!kSnap.exists()) throw new Error('Karigar missing');
        const kData = kSnap.data() as Karigar;

        const prevRet = reconcileJob.weightReturned || 0;
        const prevPaid = reconcileJob.amountPaid || 0;
        const totalPaid = roundMoney(prevPaid + paidNow);
        const payStatus: KarigarJob['paymentStatus'] =
          totalPaid >= reconcileJob.labourCharges
            ? 'paid'
            : totalPaid > 0
              ? 'partial'
              : 'unpaid';

        tx.update(jRef, {
          weightReturned: returned,
          wastageRecorded: wastage,
          discrepancyWeight: discrepancy,
          discrepancyApprovedBy: hasDiscrepancy ? actorName : '',
          amountPaid: totalPaid,
          paymentStatus: payStatus,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });

        tx.update(kRef, {
          totalReturnedWeight: roundWeight(
            Math.max(0, kData.totalReturnedWeight - prevRet + returned)
          ),
          balanceLabourDue: roundMoney(
            Math.max(0, kData.balanceLabourDue - paidNow)
          ),
          updatedAt: serverTimestamp(),
        });
      });

      await logAudit({
        action: 'KARIGAR_RECONCILE',
        module: 'karigars',
        entityId: reconcileJob.id,
        summary: `Reconciled ${reconcileJob.jobRef}: Returned ${returned}g, Wastage ${wastage}g, Discrepancy ${discrepancy}g`,
      });
      setReconcileJob(null);
      notify({
        type: nextStatus === 'discrepancy_review' ? 'info' : 'success',
        title: `Job ${reconcileJob.jobRef} ${nextStatus.replace('_', ' ')}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}/karigarJobs/${reconcileJob.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">
            Karigar Management &amp; Metal Reconciliation
          </h1>
          <p className="text-xs text-[#6F6A62] dark:text-[#A49D92] mt-1">
            Issue gold/silver to artisans, reconcile returned weights &amp; wastage, flag discrepancies, and export PDF statements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {shop && (
            <button
              type="button"
              onClick={() =>
                generateBusinessReportPdf(
                  activeKarigar
                    ? `Karigar Jobs — ${activeKarigar.name}`
                    : 'All Karigar Metal Jobs',
                  ['Job Ref', 'Karigar', 'Metal & Purity', 'Issued', 'Returned', 'Wastage', 'Discrepancy', 'Labour', 'Status'],
                  activeJobs.map((j) => [
                    j.jobRef,
                    j.karigarName,
                    `${j.metalType} ${j.purity}`,
                    `${j.weightIssued.toFixed(3)}g`,
                    `${j.weightReturned.toFixed(3)}g`,
                    `${j.wastageRecorded.toFixed(3)}g`,
                    `${(j.discrepancyWeight ?? 0).toFixed(3)}g`,
                    formatCurrency(j.labourCharges, shop.currency),
                    j.status.replace(/_/g, ' ').toUpperCase(),
                  ]),
                  shop
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-white dark:bg-[#171614] text-xs font-medium hover:border-[#9E7430] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#9E7430]" />
              Jobs PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => setKarigarModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Karigar
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Karigar List */}
        <div className="lg:col-span-4 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
          <div className="p-4 flex items-center justify-between">
            <span className="text-xs font-semibold">Artisans ({karigars.length})</span>
            {activeKarigar && (
              <button
                type="button"
                onClick={() => setSelectedKarigar(null)}
                className="text-[11px] text-[#9E7430] hover:underline cursor-pointer"
              >
                Show All Jobs
              </button>
            )}
          </div>
          {karigars.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#8A8378]">
              <Hammer className="w-6 h-6 mx-auto mb-2 text-[#9E7430]" />
              Add your first karigar to track metal issued and returned.
            </div>
          ) : (
            karigars.map((k) => {
              const selected = activeKarigar?.id === k.id;
              return (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setSelectedKarigar(k)}
                  className={`w-full p-4 text-left cursor-pointer transition ${
                    selected ? 'bg-[#FAF8F4] dark:bg-[#1E1C19]' : 'hover:bg-[#FAF8F4]/50'
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-sm font-semibold">{k.name}</p>
                      <p className="text-[11px] text-[#6F6A62]">
                        {k.phone} · {k.specialty || 'Goldsmith'}
                      </p>
                    </div>
                    <span className="font-mono text-xs text-amber-700 dark:text-amber-400">
                      Due {formatCurrency(k.balanceLabourDue, shop?.currency)}
                    </span>
                  </div>
                  <div className="flex gap-4 mt-2 text-[11px] font-mono text-[#6F6A62]">
                    <span>Issued: {k.totalIssuedWeight.toFixed(3)}g</span>
                    <span>Returned: {k.totalReturnedWeight.toFixed(3)}g</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Reconciliation Jobs Table */}
        <div className="lg:col-span-8 bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">
                {activeKarigar
                  ? `${activeKarigar.name} — Metal & Work Ledger`
                  : 'All Karigar Metal Jobs'}
              </h2>
            </div>
            {activeKarigar && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    shop &&
                    generateKarigarStatementPdf(activeKarigar, activeJobs, shop)
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] text-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Statement PDF
                </button>
                <button
                  type="button"
                  onClick={() => setJobModal(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Issue Metal Job
                </button>
              </div>
            )}
          </div>

          {activeJobs.length === 0 ? (
            <p className="text-xs text-[#8A8378] py-10 text-center">
              {activeKarigar
                ? 'No metal jobs issued to this karigar yet.'
                : 'Select a karigar to issue metal or view all jobs once created.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E7E1D6] dark:border-[#2A2722] text-[#6F6A62]">
                    <th className="text-left py-2">Job Ref</th>
                    <th className="text-left py-2">Karigar</th>
                    <th className="text-right py-2">Issued</th>
                    <th className="text-right py-2">Returned</th>
                    <th className="text-right py-2">Wastage</th>
                    <th className="text-right py-2">Diff</th>
                    <th className="text-right py-2">Labour</th>
                    <th className="text-right py-2">Status / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E1D6] dark:divide-[#2A2722]">
                  {activeJobs.map((j) => (
                    <tr key={j.id}>
                      <td className="py-2.5 font-mono font-medium">
                        {j.jobRef}
                        <p className="text-[11px] text-[#6F6A62]">
                          {j.metalType} {j.purity}
                        </p>
                      </td>
                      <td className="py-2.5">{j.karigarName}</td>
                      <td className="py-2.5 text-right font-mono">{j.weightIssued.toFixed(3)}g</td>
                      <td className="py-2.5 text-right font-mono">{j.weightReturned.toFixed(3)}g</td>
                      <td className="py-2.5 text-right font-mono">{j.wastageRecorded.toFixed(3)}g</td>
                      <td className="py-2.5 text-right font-mono">
                        {j.discrepancyWeight ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            {j.discrepancyWeight.toFixed(3)}g
                          </span>
                        ) : (
                          '0.000g'
                        )}
                      </td>
                      <td className="py-2.5 text-right font-mono">
                        {formatCurrency(j.labourCharges, shop?.currency)}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {j.status === 'reconciled' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 text-[11px] uppercase">
                              <CheckCircle2 className="w-3 h-3" /> Reconciled
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setReconcileJob(j);
                                setRetWeight(String(j.weightReturned || j.weightIssued));
                                setRetWastage(String(j.wastageRecorded || 0));
                                setRetPaid(String(Math.max(0, j.labourCharges - (j.amountPaid || 0))));
                                setApproveDiscrepancy(false);
                              }}
                              className="px-2.5 py-1 rounded bg-[#9E7430]/15 text-[#9E7430] font-medium cursor-pointer"
                            >
                              Reconcile
                            </button>
                          )}
                          {shop && (
                            <button
                              type="button"
                              onClick={() => generateKarigarJobSlipPdf(j, shop)}
                              title="Download Job Slip PDF"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D8CEBE] dark:border-[#342F28] hover:border-[#9E7430] cursor-pointer"
                            >
                              <Download className="w-3 h-3 text-[#9E7430]" /> PDF
                            </button>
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
      </div>

      {/* Add Karigar Modal */}
      {karigarModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-semibold">Add Karigar Profile</h3>
              <button type="button" onClick={() => setKarigarModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateKarigar} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Artisan Name *</label>
                <input type="text" required value={kName} onChange={(e) => setKName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
              </div>
              <div>
                <label className="block font-medium mb-1">Phone *</label>
                <input type="tel" required value={kPhone} onChange={(e) => setKPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
              </div>
              <div>
                <label className="block font-medium mb-1">Specialty</label>
                <input type="text" value={kSpecialty} onChange={(e) => setKSpecialty(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
              </div>
              <div>
                <label className="block font-medium mb-1">Workshop Address</label>
                <input type="text" value={kAddress} onChange={(e) => setKAddress(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setKarigarModal(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Save Karigar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue Metal Job Modal */}
      {jobModal && activeKarigar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-semibold">
                Issue Metal · {activeKarigar.name}
              </h3>
              <button type="button" onClick={() => setJobModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleIssueMetalJob} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Design / Job Reference</label>
                <input type="text" value={jobRef} onChange={(e) => setJobRef(e.target.value)} placeholder="Bridal Necklace #12" className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Metal</label>
                  <input type="text" value={metalType} onChange={(e) => setMetalType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Purity</label>
                  <input type="text" value={purity} onChange={(e) => setPurity(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Weight Issued (g) *</label>
                  <input type="number" step="0.001" required value={weightIssued} onChange={(e) => setWeightIssued(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Labour Charges *</label>
                  <input type="number" step="0.01" required value={labourCharges} onChange={(e) => setLabourCharges(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Notes</label>
                <input type="text" value={jobNotes} onChange={(e) => setJobNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setJobModal(false)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Issue Metal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reconcile Metal Return Modal */}
      {reconcileJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#171614] border border-[#E7E1D6] dark:border-[#2A2722] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-semibold">
                Reconcile {reconcileJob.jobRef}
              </h3>
              <button type="button" onClick={() => setReconcileJob(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6F6A62]">
              Metal Issued: <span className="font-mono font-semibold">{reconcileJob.weightIssued.toFixed(3)}g</span> · Labour Due: <span className="font-mono font-semibold">{formatCurrency(reconcileJob.labourCharges - (reconcileJob.amountPaid || 0), shop?.currency)}</span>
            </p>
            <form onSubmit={handleReconcileSubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Weight Returned (g)</label>
                  <input type="number" step="0.001" required value={retWeight} onChange={(e) => setRetWeight(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Wastage Recorded (g)</label>
                  <input type="number" step="0.001" required value={retWastage} onChange={(e) => setRetWastage(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Labour Payout Now</label>
                <input type="number" step="0.01" value={retPaid} onChange={(e) => setRetPaid(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#D8CEBE] dark:border-[#342F28] bg-transparent font-mono" />
              </div>

              {Math.abs(
                reconcileJob.weightIssued -
                  ((parseFloat(retWeight) || 0) + (parseFloat(retWastage) || 0))
              ) > 0.005 && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300/60 space-y-2">
                  <p className="font-medium text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Discrepancy:{' '}
                    {(
                      reconcileJob.weightIssued -
                      ((parseFloat(retWeight) || 0) + (parseFloat(retWastage) || 0))
                    ).toFixed(3)}
                    g
                  </p>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={approveDiscrepancy}
                      onChange={(e) => setApproveDiscrepancy(e.target.checked)}
                      className="mt-0.5 accent-[#9E7430]"
                    />
                    <span>Log and approve this weight discrepancy under audit trail.</span>
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setReconcileJob(null)} className="px-4 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#141311] dark:bg-[#CFA75E] text-white dark:text-[#141311] font-medium cursor-pointer">
                  Save Reconciliation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
