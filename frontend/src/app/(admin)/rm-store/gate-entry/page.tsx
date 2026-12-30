'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Plus, Trash2, ShieldCheck, ExternalLink, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import {
  canRmEditGateEntry,
  canRmVerifyStore,
  fileToBase64,
  formatDateTime,
  formatQty,
  isRmSuperAdmin,
  resolveRmUploadUrl,
  RM_STATUS_BADGE,
} from '@/components/rm-store/rm-utils';

export default function RmGateEntryPage() {
  const [entries, setEntries] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [dateFilter, setDateFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [itemFilter, setItemFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    itemId: '',
    supplierId: '',
    receivedQty: '',
    unitPrice: '',
    invoiceNo: '',
    orderedBy: '',
    broughtBy: '',
    sentBy: '',
    batchNo: '',
    mfgDate: '',
    expiryDate: '',
  });
  const [photos, setPhotos] = useState<Array<{ data: string; fileName: string }>>([]);
  const [invoiceFile, setInvoiceFile] = useState<{ data: string; fileName: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  const [verifyEntry, setVerifyEntry] = useState<any>(null);
  const [verifyForm, setVerifyForm] = useState({ storeStatus: 'OK', storeVerifiedQty: '', storeDiscrepancyNote: '' });

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (dateFilter) qs.set('date', dateFilter);
      if (monthFilter) qs.set('month', monthFilter);
      if (itemFilter) qs.set('itemId', itemFilter);
      const [rows, lookups] = await Promise.all([
        fetchApi(`/rm-store/gate-entries${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/lookups'),
      ]);
      setEntries(Array.isArray(rows) ? rows : []);
      setItems(lookups?.items || []);
      setSuppliers(lookups?.suppliers || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load gate entries');
    } finally {
      setIsLoading(false);
    }
  }, [dateFilter, monthFilter, itemFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files) return;
    const selected = Array.from(files).slice(0, 2);
    const converted = await Promise.all(selected.map(async (f) => ({ data: await fileToBase64(f), fileName: f.name })));
    setPhotos(converted);
  };

  const handleInvoiceUpload = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    setInvoiceFile({ data: await fileToBase64(files[0]), fileName: files[0].name });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/gate-entries', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          receivedQty: Number(form.receivedQty),
          unitPrice: form.unitPrice ? Number(form.unitPrice) : undefined,
          photos,
          invoiceFile: invoiceFile?.data,
          invoiceFileName: invoiceFile?.fileName,
        }),
      });
      setShowCreate(false);
      setModalError('');
      setForm({ itemId: '', supplierId: '', receivedQty: '', unitPrice: '', invoiceNo: '', orderedBy: '', broughtBy: '', sentBy: '', batchNo: '', mfgDate: '', expiryDate: '' });
      setPhotos([]);
      setInvoiceFile(null);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to save gate entry');
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyEntry) return;
    setSaving(true);
    setModalError('');
    try {
      await fetchApi(`/rm-store/gate-entries/${verifyEntry.id}/store-verify`, {
        method: 'PATCH',
        body: JSON.stringify({
          storeStatus: verifyForm.storeStatus,
          storeVerifiedQty: Number(verifyForm.storeVerifiedQty),
          storeDiscrepancyNote: verifyForm.storeDiscrepancyNote,
        }),
      });
      setVerifyEntry(null);
      setModalError('');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to verify receipt');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, entryNo: string) => {
    if (!confirm(`Delete Gate Entry ${entryNo}?`)) return;
    try {
      await fetchApi(`/rm-store/gate-entries/${id}`, { method: 'DELETE' });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Store Receipt (Gate Entry)"
        subtitle="3-step verification: Security Gate Entry (✓) → Store Verification → IQC Pending"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          canRmEditGateEntry(role) && (
            <button
              type="button"
              onClick={() => { setModalError(''); setShowCreate(true); }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Gate Entry
            </button>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <input type="date" value={dateFilter} onChange={(e) => { setDateFilter(e.target.value); setMonthFilter(''); }} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
        <input type="month" value={monthFilter} onChange={(e) => { setMonthFilter(e.target.value); setDateFilter(''); }} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
        <select value={itemFilter} onChange={(e) => setItemFilter(e.target.value)} className="px-2.5 py-1.5 border border-slate-200 rounded-lg min-w-[200px]">
          <option value="">All Items</option>
          {items.map((it) => (
            <option key={it.id} value={it.id}>{it.itemCode} — {it.itemName}</option>
          ))}
        </select>
        {(dateFilter || monthFilter || itemFilter) && (
          <button type="button" onClick={() => { setDateFilter(''); setMonthFilter(''); setItemFilter(''); }} className="text-blue-600 font-semibold hover:underline cursor-pointer">
            Clear
          </button>
        )}
      </div>

      {/* Entries Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Entry No</th>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3">Details / Docs</th>
                <th className="py-2.5 px-3 text-center">Step 1: Security</th>
                <th className="py-2.5 px-3 text-center">Step 2: Store</th>
                <th className="py-2.5 px-3 text-center">Step 3: IQC</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map((en) => (
                <tr key={en.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3">
                    <div className="font-mono font-bold text-slate-900">{en.entryNo}</div>
                    <div className="text-[10px] text-slate-500">{formatDateTime(en.createdAt)}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{en.item?.itemName}</div>
                    <div className="text-[10px] font-mono text-slate-500">{en.item?.itemCode} • Batch: {en.batchNo || '—'}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-medium text-slate-800">{en.supplier?.name}</div>
                    <div className="text-[10px] text-slate-500">Inv: {en.invoiceNo || '—'}</div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold">
                    {formatQty(en.receivedQty, en.item?.uom)}
                    {en.storeVerifiedQty != null && en.storeVerifiedQty !== en.receivedQty && (
                      <div className="text-[10px] text-rose-600">Verified: {formatQty(en.storeVerifiedQty)}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-[11px] text-slate-600">
                    <div>By: {en.broughtBy || '—'} / Sent: {en.sentBy || '—'}</div>
                    <div className="flex items-center gap-2 mt-1">
                      {(en.photoUrls || []).map((p: string, idx: number) => (
                        <a key={idx} href={resolveRmUploadUrl(p)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-blue-600 hover:underline">
                          Photo {idx + 1} <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                      {en.invoiceUrl && (
                        <a href={resolveRmUploadUrl(en.invoiceUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-emerald-700 hover:underline">
                          Invoice <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" /> ✓ Done
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[en.storeStatus] || ''}`}>
                      {en.storeStatus}
                    </span>
                    {en.storeDiscrepancyNote && <div className="text-[10px] text-rose-600 mt-0.5 max-w-[140px] truncate">{en.storeDiscrepancyNote}</div>}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[en.iqcStatus] || ''}`}>
                      {en.iqcStatus}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap space-x-2">
                    {canRmVerifyStore(role) && (en.iqcStatus === 'NOT_READY' || en.iqcStatus === 'PENDING') && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalError('');
                          setVerifyEntry(en);
                          setVerifyForm({
                            storeStatus: en.storeStatus === 'MISMATCH' ? 'MISMATCH' : 'OK',
                            storeVerifiedQty: String(en.storeVerifiedQty ?? en.receivedQty),
                            storeDiscrepancyNote: en.storeDiscrepancyNote || '',
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" /> Verify
                      </button>
                    )}
                    {isRmSuperAdmin(role) && en.iqcStatus !== 'APPROVED' && en.iqcStatus !== 'REJECTED' && en.iqcStatus !== 'HOLD' && (
                      <button type="button" onClick={() => handleDelete(en.id, en.entryNo)} className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer" title="Delete (Admin only)">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && entries.length === 0 && (
                <tr><td colSpan={9} className="py-10 text-center text-slate-400">No Gate Entries recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Gate Entry Modal (Security ID Only) */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Step 1: New Gate Entry (Security Team)</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Item *</span>
                <select required value={form.itemId} onChange={(e) => setForm({ ...form, itemId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Item</option>
                  {items.map((it) => <option key={it.id} value={it.id}>{it.itemCode} — {it.itemName} ({it.uom})</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Supplier *</span>
                <select required value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Supplier</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierCode} — {s.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Received Quantity *</span>
                <input type="number" step="any" required value={form.receivedQty} onChange={(e) => setForm({ ...form, receivedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Invoice Rate / Unit Price (₹)</span>
                <input type="number" step="any" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Invoice No</span>
                <input value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Ordered By</span>
                <input value={form.orderedBy} onChange={(e) => setForm({ ...form, orderedBy: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Material Brought By</span>
                <input value={form.broughtBy} onChange={(e) => setForm({ ...form, broughtBy: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Material Sent By</span>
                <input value={form.sentBy} onChange={(e) => setForm({ ...form, sentBy: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Batch / Lot Number</span>
                <input value={form.batchNo} onChange={(e) => setForm({ ...form, batchNo: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Mfg Date</span>
                  <input type="date" value={form.mfgDate} onChange={(e) => setForm({ ...form, mfgDate: e.target.value })} className="w-full px-2 py-2 border border-slate-200 rounded-lg" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Expiry Date</span>
                  <input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="w-full px-2 py-2 border border-slate-200 rounded-lg" />
                </label>
              </div>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Material Photos (1–2 Images)</span>
                <input type="file" accept="image/*" multiple onChange={(e) => handlePhotoUpload(e.target.files)} className="w-full text-[11px]" />
                {photos.length > 0 && <div className="text-[10px] text-emerald-700">{photos.length} photo(s) attached</div>}
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Invoice Copy Attachment</span>
                <input type="file" accept="image/*,.pdf" onChange={(e) => handleInvoiceUpload(e.target.files)} className="w-full text-[11px]" />
                {invoiceFile && <div className="text-[10px] text-emerald-700">{invoiceFile.fileName}</div>}
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer">
                {saving ? 'Saving...' : 'Complete Gate Entry ✓'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Store Verification Modal (Step 2) */}
      {verifyEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleVerify} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Step 2: Store Verification — {verifyEntry.entryNo}</h3>
              <button type="button" onClick={() => setVerifyEntry(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg">
              <strong>{verifyEntry.item?.itemName}</strong> • Gate Qty: {formatQty(verifyEntry.receivedQty, verifyEntry.item?.uom)}
            </div>
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Physical Verified Quantity *</span>
                <input type="number" step="any" required value={verifyForm.storeVerifiedQty} onChange={(e) => setVerifyForm({ ...verifyForm, storeVerifiedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Verification Status *</span>
                <select value={verifyForm.storeStatus} onChange={(e) => setVerifyForm({ ...verifyForm, storeStatus: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="OK">OK — Move to IQC Pending</option>
                  <option value="MISMATCH">Mismatch / Discrepancy</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Discrepancy / Remarks</span>
                <textarea rows={2} value={verifyForm.storeDiscrepancyNote} onChange={(e) => setVerifyForm({ ...verifyForm, storeDiscrepancyNote: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setVerifyEntry(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer">
                {saving ? 'Saving...' : 'Save Verification'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
