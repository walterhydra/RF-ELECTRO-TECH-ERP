'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { History, X, SlidersHorizontal, CheckCircle2, ArrowRight } from 'lucide-react';
import {
  rmFetchJson as fetchApi,
  canRmEditIqc,
  canRmVerifyStore,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatQty,
  RM_STATUS_BADGE,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { RmHierarchySelect } from '@/components/rm-store/RmHierarchySelect';
import { RmItemSelect } from '@/components/rm-store/RmItemSelect';

const BUCKET_FIELD_KEY: Record<string, string> = {
  LIVE: 'liveQty',
  HOLD: 'holdQty',
  REJECTED: 'rejectedQty',
  EXPIRED: 'expiredQty',
  SCRAP: 'scrapQty',
};

const BATCH_FIELD_KEY: Record<string, string> = {
  LIVE: 'availableQty',
  HOLD: 'holdQty',
  REJECTED: 'rejectedQty',
  EXPIRED: 'expiredQty',
  SCRAP: 'scrapQty',
};

export default function RmInventoryPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [allItems, setAllItems] = useState<any[]>([]);
  const [allInvItems, setAllInvItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [correctionHistory, setCorrectionHistory] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subCategory1, setSubCategory1] = useState('');
  const [subCategory2, setSubCategory2] = useState('');
  const [bucket, setBucket] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [role, setRole] = useState('');

  const [ledgerItem, setLedgerItem] = useState<any>(null);
  const [ledgerTx, setLedgerTx] = useState<any[]>([]);

  // Stock Corrections modal
  const [showCorrection, setShowCorrection] = useState(false);
  const [corrForm, setCorrForm] = useState({
    itemId: '',
    bucket: 'LIVE',
    batchId: '',
    mode: 'SET' as 'SET' | 'ADD' | 'SUBTRACT',
    qty: '',
    reason: '',
  });
  const [corrSaving, setCorrSaving] = useState(false);
  const [corrError, setCorrError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('bucket')) setBucket(sp.get('bucket')!.toUpperCase());
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (categoryId) qs.set('categoryId', categoryId);
      if (subCategory1) qs.set('subCategory1', subCategory1);
      if (subCategory2) qs.set('subCategory2', subCategory2);
      if (bucket !== 'ALL' && bucket !== 'CORRECTIONS') qs.set('bucket', bucket);

      const [inv, allInv, cats, itemList, corrTx] = await Promise.all([
        fetchApi(`/rm-store/inventory${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/inventory'),
        fetchApi('/rm-store/categories'),
        fetchApi('/rm-store/items'),
        fetchApi('/rm-store/transactions?txType=STOCK_CORRECTION'),
      ]);
      setRows(Array.isArray(inv) ? inv : []);
      setAllInvItems(Array.isArray(allInv) ? allInv : []);
      setCategories(Array.isArray(cats) ? cats : []);
      setAllItems(Array.isArray(itemList) ? itemList : []);
      setCorrectionHistory(Array.isArray(corrTx) ? corrTx : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load inventory');
    } finally {
      setIsLoading(false);
    }
  }, [search, categoryId, subCategory1, subCategory2, bucket]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openLedger = async (item: any) => {
    setLedgerItem(item);
    try {
      const tx = await fetchApi(`/rm-store/transactions?itemId=${item.id}`);
      setLedgerTx(Array.isArray(tx) ? tx : []);
    } catch {
      setLedgerTx([]);
    }
  };

  const handleReleaseHold = async (batchId: string, decision: 'LIVE' | 'REJECTED') => {
    if (!confirm(`Move this Hold batch to ${decision}?`)) return;
    try {
      await fetchApi(`/rm-store/batches/${batchId}/release-hold`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to release hold batch');
    }
  };

  const openCorrectionModal = (presetItemId = '', presetBucket = 'LIVE') => {
    setCorrError('');
    setCorrForm({
      itemId: presetItemId,
      bucket: presetBucket,
      batchId: '',
      mode: 'SET',
      qty: '',
      reason: '',
    });
    setShowCorrection(true);
  };

  const selectedCorrInv = useMemo(
    () => allInvItems.find((x) => x.id === corrForm.itemId) || null,
    [allInvItems, corrForm.itemId],
  );

  const selectedCorrBatches = useMemo(() => {
    if (!selectedCorrInv?.batches) return [];
    return selectedCorrInv.batches;
  }, [selectedCorrInv]);

  const selectedCorrBatch = useMemo(
    () => selectedCorrBatches.find((b: any) => b.id === corrForm.batchId) || null,
    [selectedCorrBatches, corrForm.batchId],
  );

  const currentSystemQty = useMemo(() => {
    if (!selectedCorrInv) return 0;
    if (selectedCorrBatch) {
      return Number(selectedCorrBatch[BATCH_FIELD_KEY[corrForm.bucket] || 'availableQty'] || 0);
    }
    return Number(selectedCorrInv[BUCKET_FIELD_KEY[corrForm.bucket] || 'liveQty'] || 0);
  }, [selectedCorrInv, selectedCorrBatch, corrForm.bucket]);

  const previewNewQty = useMemo(() => {
    const val = Number(corrForm.qty);
    if (corrForm.qty === '' || !Number.isFinite(val)) return null;
    if (corrForm.mode === 'SET') return Math.round(val * 100) / 100;
    if (corrForm.mode === 'ADD') return Math.round((currentSystemQty + val) * 100) / 100;
    return Math.round((currentSystemQty - val) * 100) / 100;
  }, [corrForm.mode, corrForm.qty, currentSystemQty]);

  const previewDelta = previewNewQty !== null ? Math.round((previewNewQty - currentSystemQty) * 100) / 100 : null;

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrForm.itemId) {
      setCorrError('Please select a material item.');
      return;
    }
    if (corrForm.qty === '' || Number(corrForm.qty) < 0) {
      setCorrError('Please enter a valid quantity.');
      return;
    }
    if (!corrForm.reason.trim() || corrForm.reason.trim().length < 3) {
      setCorrError('Please enter the reason for this stock correction.');
      return;
    }
    setCorrSaving(true);
    setCorrError('');
    try {
      const res = await fetchApi('/rm-store/inventory/corrections', {
        method: 'POST',
        body: JSON.stringify({
          itemId: corrForm.itemId,
          bucket: corrForm.bucket,
          batchId: corrForm.batchId || undefined,
          mode: corrForm.mode,
          qty: Number(corrForm.qty),
          reason: corrForm.reason.trim(),
        }),
      });
      setShowCorrection(false);
      setSuccessMsg(res?.message || 'Stock correction recorded and logged in history.');
      setBucket('CORRECTIONS');
      loadData();
    } catch (err: any) {
      setCorrError(err?.message || 'Failed to save stock correction.');
    } finally {
      setCorrSaving(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Inventory & Stock Buckets"
        subtitle="Separate tracking for Live, Hold, Rejected, Expired & Scrap stock with Corrections & full audit history"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          canRmVerifyStore(role) && (
            <button
              type="button"
              onClick={() => openCorrectionModal('', bucket !== 'ALL' && bucket !== 'CORRECTIONS' ? bucket : 'LIVE')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Corrections
            </button>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" />{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="hover:underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5 text-xs">
        {bucket !== 'CORRECTIONS' && (
          <>
            <input placeholder="Search item code / name..." value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg min-w-[200px]" />
            <RmHierarchySelect
              compact
              categories={categories}
              items={allItems}
              categoryId={categoryId}
              subCategory1={subCategory1}
              subCategory2={subCategory2}
              onCategoryChange={setCategoryId}
              onSubCat1Change={setSubCategory1}
              onSubCat2Change={setSubCategory2}
            />
          </>
        )}
        <div className="flex items-center gap-1 ml-auto flex-wrap">
          {['ALL', 'HOLD', 'REJECTED', 'EXPIRED', 'SCRAP', 'CORRECTIONS'].map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBucket(b)}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                bucket === b
                  ? b === 'CORRECTIONS'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-slate-900 text-white border-slate-900'
                  : b === 'CORRECTIONS'
                    ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                    : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {b === 'ALL' ? 'All Buckets' : b === 'CORRECTIONS' ? `Corrections History (${correctionHistory.length})` : b}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          {bucket === 'CORRECTIONS' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Date &amp; Time</th>
                  <th className="py-2.5 px-3">Ref #</th>
                  <th className="py-2.5 px-3">Material</th>
                  <th className="py-2.5 px-3">Bucket</th>
                  <th className="py-2.5 px-3 text-right">Adjustment</th>
                  <th className="py-2.5 px-3 text-right">Balance After</th>
                  <th className="py-2.5 px-3">Reason / Details (Old → New)</th>
                  <th className="py-2.5 px-3">Updated By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {correctionHistory.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-3 whitespace-nowrap text-slate-600">{formatDateTime(tx.createdAt)}</td>
                    <td className="py-3 px-3 font-mono font-bold text-slate-700 whitespace-nowrap">{tx.sourceRef || '—'}</td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{tx.item?.itemName || '—'}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {tx.item?.itemCode || '—'}{tx.batch?.batchNo ? ` • Batch: ${tx.batch.batchNo}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${RM_STATUS_BADGE[tx.bucket] || ''}`}>
                        {tx.bucket}
                      </span>
                    </td>
                    <td className={`py-3 px-3 text-right font-mono font-bold whitespace-nowrap ${tx.direction === 'IN' ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {tx.direction === 'IN' ? '+' : '−'}{formatQty(tx.qty, tx.item?.uom)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {formatQty(tx.balanceAfter, tx.item?.uom)}
                    </td>
                    <td className="py-3 px-3 text-[11px] text-slate-700 max-w-md">{tx.remarks || '—'}</td>
                    <td className="py-3 px-3 text-[11px] text-slate-600 whitespace-nowrap">{tx.createdBy?.name || tx.createdBy?.email || '—'}</td>
                  </tr>
                ))}
                {!isLoading && correctionHistory.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      No stock corrections recorded yet. Click &ldquo;Corrections&rdquo; above to adjust actual physical stock.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">Live Qty</th>
                  <th className="py-2.5 px-3 text-right">Hold</th>
                  <th className="py-2.5 px-3 text-right">Rejected</th>
                  <th className="py-2.5 px-3 text-right">Expired</th>
                  <th className="py-2.5 px-3 text-right">Scrap</th>
                  <th className="py-2.5 px-3 text-right">Avg Rate</th>
                  <th className="py-2.5 px-3 text-right">Live Value</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <React.Fragment key={r.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{r.itemName}</div>
                        <div className="text-[10px] font-mono text-slate-500">{r.itemCode} • Loc: {r.storageLocation || '—'}</div>
                      </td>
                      <td className="py-3 px-3 text-[11px]">{r.category?.code} • {r.category?.name}</td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">{formatQty(r.liveQty, r.uom)}</td>
                      <td className="py-3 px-3 text-right font-mono text-amber-700">{r.holdQty || 0}</td>
                      <td className="py-3 px-3 text-right font-mono text-rose-600">{r.rejectedQty || 0}</td>
                      <td className="py-3 px-3 text-right font-mono text-rose-800">{r.expiredQty || 0}</td>
                      <td className="py-3 px-3 text-right font-mono text-slate-600">{r.scrapQty || 0}</td>
                      <td className="py-3 px-3 text-right font-mono">{formatCurrency(r.avgUnitCost)}</td>
                      <td className="py-3 px-3 text-right font-mono font-semibold">{formatCurrency(r.stockValue)}</td>
                      <td className="py-3 px-3 text-right whitespace-nowrap space-x-1">
                        {canRmVerifyStore(role) && (
                          <button
                            type="button"
                            onClick={() => openCorrectionModal(r.id, bucket !== 'ALL' ? bucket : 'LIVE')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold hover:bg-amber-100 cursor-pointer"
                            title="Adjust physical stock mismatch"
                          >
                            <SlidersHorizontal className="w-3 h-3" /> Correct
                          </button>
                        )}
                        <button type="button" onClick={() => openLedger(r)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[11px] font-semibold hover:bg-slate-100 cursor-pointer">
                          <History className="w-3 h-3" /> History
                        </button>
                      </td>
                    </tr>
                    {bucket === 'HOLD' && (r.batches || []).filter((bt: any) => bt.holdQty > 0).map((bt: any) => {
                      const isPurchaseHold = bt.gateEntryItem?.purchaseApprovalStatus === 'HOLD';
                      return (
                        <tr key={bt.id} className="bg-amber-50/40">
                          <td colSpan={7} className="py-2 px-6 text-[11px] text-amber-900">
                            {isPurchaseHold ? 'Purchase Hold' : 'IQC Hold'} Batch <strong>{bt.batchNo}</strong> • Hold Qty: {formatQty(bt.holdQty, r.uom)} • Exp: {formatDate(bt.expiryDate)}
                          </td>
                          <td colSpan={3} className="py-2 px-3 text-right space-x-2">
                            {isPurchaseHold ? (
                              <Link
                                href="/rm-store/gate-entry?purchaseApprovalStatus=HOLD"
                                className="inline-flex px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-semibold hover:bg-amber-700"
                              >
                                Decide in Gate Entry →
                              </Link>
                            ) : canRmEditIqc(role) ? (
                              <>
                                <button type="button" onClick={() => handleReleaseHold(bt.id, 'LIVE')} className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer">Approve → Live</button>
                                <button type="button" onClick={() => handleReleaseHold(bt.id, 'REJECTED')} className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer">Reject</button>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}
                {!isLoading && rows.length === 0 && (
                  <tr><td colSpan={10} className="py-10 text-center text-slate-400">No inventory items found.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Stock Corrections Modal */}
      {showCorrection && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitCorrection} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-4 h-4 text-amber-600" />
                  Stock Correction (Physical Mismatch)
                </h3>
                <p className="text-[11px] text-slate-500">Every increase or decrease is permanently recorded in Corrections History with reason &amp; user.</p>
              </div>
              <button type="button" onClick={() => setShowCorrection(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {corrError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">
                {corrError}
              </div>
            )}

            <div className="space-y-1">
              <span className="font-semibold text-slate-700 block">Select Material *</span>
              <RmItemSelect
                required
                items={allItems}
                value={corrForm.itemId}
                onChange={(id) => setCorrForm({ ...corrForm, itemId: id, batchId: '' })}
                emptyLabel="Search & select material"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Stock Bucket *</span>
                <select
                  value={corrForm.bucket}
                  onChange={(e) => setCorrForm({ ...corrForm, bucket: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="LIVE">LIVE (Usable Stock)</option>
                  <option value="HOLD">HOLD Stock</option>
                  <option value="REJECTED">REJECTED Stock</option>
                  <option value="EXPIRED">EXPIRED Stock</option>
                  <option value="SCRAP">SCRAP Stock</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Batch <span className="font-normal text-slate-400">(optional)</span></span>
                <select
                  value={corrForm.batchId}
                  onChange={(e) => setCorrForm({ ...corrForm, batchId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  disabled={!selectedCorrInv || selectedCorrBatches.length === 0}
                >
                  <option value="">All / Bucket Level</option>
                  {selectedCorrBatches.map((bt: any) => (
                    <option key={bt.id} value={bt.id}>
                      {bt.batchNo} ({bt[BATCH_FIELD_KEY[corrForm.bucket] || 'availableQty'] || 0} {selectedCorrInv?.uom})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {selectedCorrInv && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between">
                <span className="text-slate-600 font-medium">Current System Qty ({corrForm.bucket})</span>
                <span className="font-mono font-extrabold text-slate-900 text-sm">
                  {formatQty(currentSystemQty, selectedCorrInv.uom)}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Correction Mode *</span>
                <select
                  value={corrForm.mode}
                  onChange={(e) => setCorrForm({ ...corrForm, mode: e.target.value as 'SET' | 'ADD' | 'SUBTRACT' })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="SET">Set Exact Actual Qty</option>
                  <option value="ADD">Increase Stock (+)</option>
                  <option value="SUBTRACT">Decrease Stock (−)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700">
                  {corrForm.mode === 'SET' ? 'Actual Physical Qty' : corrForm.mode === 'ADD' ? 'Qty to Add (+)' : 'Qty to Deduct (−)'}
                  {selectedCorrInv?.uom ? ` (${selectedCorrInv.uom})` : ''} *
                </span>
                <input
                  required
                  type="number"
                  min={corrForm.mode === 'SET' ? '0' : '0.001'}
                  step="any"
                  value={corrForm.qty}
                  onChange={(e) => setCorrForm({ ...corrForm, qty: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                />
              </label>
            </div>

            {selectedCorrInv && previewNewQty !== null && (
              <div className={`rounded-lg border px-3 py-2 flex items-center justify-between font-mono font-bold ${
                previewNewQty < 0
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : (previewDelta || 0) > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : (previewDelta || 0) < 0
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}>
                <span className="flex items-center gap-1.5">
                  {formatQty(currentSystemQty, selectedCorrInv.uom)}
                  <ArrowRight className="w-3.5 h-3.5" />
                  {formatQty(previewNewQty, selectedCorrInv.uom)}
                </span>
                <span>
                  {previewDelta !== null && previewDelta > 0 ? `+${previewDelta}` : previewDelta} {selectedCorrInv.uom}
                </span>
              </div>
            )}

            <label className="space-y-1 block">
              <span className="font-semibold text-slate-700">Reason / Remarks (Mandatory) *</span>
              <textarea
                required
                rows={3}
                value={corrForm.reason}
                onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })}
                placeholder="Explain why stock was increased or decreased (e.g., physical count mismatch during monthly audit, spillage, unrecorded return...)"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCorrection(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={corrSaving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-60 cursor-pointer">
                {corrSaving ? 'Saving...' : 'Save Correction'}
              </button>
            </div>
          </form>
        </div>
      )}

      {ledgerItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-4xl max-h-[85vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Transaction Ledger — {ledgerItem.itemCode} ({ledgerItem.itemName})</h3>
                <p className="text-[11px] text-slate-500">Complete inward, outward, return, hold, expiry, correction &amp; scrap history</p>
              </div>
              <button type="button" onClick={() => setLedgerItem(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-auto p-4">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-semibold">
                  <tr>
                    <th className="py-2 px-2">Date</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Bucket</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">Bal After</th>
                    <th className="py-2 px-2">Source / Remarks</th>
                    <th className="py-2 px-2">User</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerTx.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2 px-2 whitespace-nowrap">{formatDateTime(tx.createdAt)}</td>
                      <td className="py-2 px-2 font-mono font-semibold">{tx.txType}</td>
                      <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${RM_STATUS_BADGE[tx.bucket] || ''}`}>{tx.bucket}</span></td>
                      <td className={`py-2 px-2 text-right font-mono font-bold ${tx.direction === 'IN' ? 'text-emerald-700' : 'text-rose-600'}`}>{tx.direction === 'IN' ? '+' : '-'}{tx.qty}</td>
                      <td className="py-2 px-2 text-right font-mono">{tx.balanceAfter}</td>
                      <td className="py-2 px-2">
                        <div>{tx.sourceRef || tx.sourceType}{tx.jobCard?.jobCardNo ? ` (${tx.jobCard.jobCardNo})` : ''}</div>
                        {tx.remarks && <div className="text-[10px] text-slate-500 mt-0.5">{tx.remarks}</div>}
                      </td>
                      <td className="py-2 px-2 text-slate-500">{tx.createdBy?.name || '—'}</td>
                    </tr>
                  ))}
                  {ledgerTx.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-400">No transactions yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
