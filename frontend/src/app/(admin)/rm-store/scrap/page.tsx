'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { ExternalLink, Filter, Plus, Trash2, X } from 'lucide-react';
import {
  canRmApprove,
  canRmVerifyStore,
  fileToBase64,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatQty,
  isRmSuperAdmin,
  resolveRmUploadUrl,
  RM_PREDEFINED_SCRAP_MATERIALS,
  RM_PROCESS_DEPARTMENTS,
  RM_STATUS_BADGE,
  RM_UOMS,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';

const EMPTY_FORM = {
  entryMode: 'PREDEFINED' as 'PREDEFINED' | 'EXPIRED',
  scrapMaterialName: '',
  batchId: '',
  scrapProcess: '',
  qty: '',
  unit: 'KG',
  pricePerUnit: '',
  scrapGivenTo: '',
  purchasingBusinessName: '',
  contactNumber: '',
  scrapGivenBy: '',
  remarks: '',
};

export default function RmScrapPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [expiredBatches, setExpiredBatches] = useState<any[]>([]);
  const [filters, setFilters] = useState({
    status: 'ALL',
    date: '',
    dateFrom: '',
    dateTo: '',
    scrapMaterialName: '',
    scrapProcess: '',
    purchasingBusinessName: '',
    scrapNo: '',
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [role, setRole] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [photos, setPhotos] = useState<Array<{ data: string; fileName: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v && String(v).trim() && !(k === 'status' && v === 'ALL')) qs.set(k, String(v).trim());
      });
      const [s, exp] = await Promise.all([
        fetchApi(`/rm-store/scraps/extended${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/scraps/eligible-expired'),
      ]);
      setRows(Array.isArray(s) ? s : []);
      setExpiredBatches(Array.isArray(exp) ? exp : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load scrap records');
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePhotoAdd = async (files: FileList | null) => {
    if (!files) return;
    try {
      const added: Array<{ data: string; fileName: string }> = [];
      for (const f of Array.from(files)) {
        if (photos.length + added.length >= 6) break;
        added.push({ data: await fileToBase64(f), fileName: f.name });
      }
      setPhotos((prev) => [...prev, ...added]);
    } catch {
      setModalError('Failed to read selected photo(s).');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (photos.length < 2) {
      setModalError('Minimum two (2) scrap photographs must be uploaded.');
      return;
    }
    setSaving(true);
    setModalError('');
    try {
      const res = await fetchApi('/rm-store/scraps/extended', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          qty: Number(form.qty),
          pricePerUnit: Number(form.pricePerUnit || 0),
          photos,
        }),
      });
      setShowCreate(false);
      setForm(EMPTY_FORM);
      setPhotos([]);
      setSuccessMsg(`Scrap Entry ${res.scrapNo || ''} recorded successfully.`);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to create scrap entry');
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (id: string, status: 'APPROVED' | 'DISPOSED' | 'REJECTED') => {
    const disposalMethod = status === 'DISPOSED' ? prompt('Disposal method (e.g. Authorized Recycler / Vendor):') || 'Vendor Disposal' : undefined;
    try {
      await fetchApi(`/rm-store/scraps/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, disposalMethod }),
      });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update scrap status');
    }
  };

  const handleDeleteScrap = async (rec: any) => {
    const restoreNote =
      rec.itemId && !rec.isPredefinedScrap && rec.sourceBucket !== 'PREDEFINED' && rec.status !== 'REJECTED'
        ? '\nStock deducted by this scrap entry will be restored back to its bucket.'
        : '';
    if (!confirm(`Delete Scrap Entry ${rec.scrapNo}?${restoreNote}`)) return;
    setError('');
    try {
      await fetchApi(`/rm-store/scraps/${rec.id}`, { method: 'DELETE' });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const selectedExpiredBatch = expiredBatches.find((b) => b.id === form.batchId);

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Scrap Material Management"
        subtitle="15 predefined scrap materials + expired store stock • Min 2 photos mandatory • Full disposal & filter history"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          canRmVerifyStore(role) && (
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setPhotos([]);
                setForm({ ...EMPTY_FORM, scrapGivenBy: localStorage.getItem('userName') || '' });
                setShowCreate(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Scrap Entry
            </button>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="hover:underline cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Module 6D: Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700"><Filter className="w-3.5 h-3.5" /> Scrap Filters</span>
          <button type="button" onClick={() => setFilters({ status: 'ALL', date: '', dateFrom: '', dateTo: '', scrapMaterialName: '', scrapProcess: '', purchasingBusinessName: '', scrapNo: '' })} className="text-blue-600 font-semibold hover:underline cursor-pointer">Reset</button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          <input placeholder="Scrap Entry No..." value={filters.scrapNo} onChange={(e) => setFilters({ ...filters, scrapNo: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input type="date" title="Exact Date" value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value, dateFrom: '', dateTo: '' })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input type="date" title="Date From" value={filters.dateFrom} onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value, date: '' })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input type="date" title="Date To" value={filters.dateTo} onChange={(e) => setFilters({ ...filters, dateTo: e.target.value, date: '' })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input placeholder="Scrap Material..." value={filters.scrapMaterialName} onChange={(e) => setFilters({ ...filters, scrapMaterialName: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input placeholder="Process..." value={filters.scrapProcess} onChange={(e) => setFilters({ ...filters, scrapProcess: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input placeholder="Purchasing Business..." value={filters.purchasingBusinessName} onChange={(e) => setFilters({ ...filters, purchasingBusinessName: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {['ALL', 'PENDING_APPROVAL', 'APPROVED', 'DISPOSED', 'REJECTED'].map((s) => (
            <button key={s} type="button" onClick={() => setFilters({ ...filters, status: s })} className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${filters.status === s ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
              {s.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Scrap No</th>
                <th className="py-2.5 px-3">Material</th>
                <th className="py-2.5 px-3">Process</th>
                <th className="py-2.5 px-3 text-right">Qty / Price</th>
                <th className="py-2.5 px-3">Receiving Party</th>
                <th className="py-2.5 px-3">Photos</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3"><div className="font-mono font-bold">{r.scrapNo}</div><div className="text-[10px] text-slate-500">{formatDateTime(r.createdAt)}</div></td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{r.scrapMaterialName || r.item?.itemName || '—'}</div>
                    <div className="text-[10px] text-slate-500">{r.isPredefinedScrap ? 'Predefined Scrap' : `${r.item?.itemCode || ''} • ${r.sourceBucket}`}</div>
                  </td>
                  <td className="py-3 px-3">{r.scrapProcess || r.department?.name || '—'}</td>
                  <td className="py-3 px-3 text-right font-mono">
                    <div className="font-bold">{formatQty(r.qty, r.unit || r.item?.uom)}</div>
                    <div className="text-[10px] text-slate-500">{r.pricePerUnit ? `${formatCurrency(r.pricePerUnit)}/u • ${formatCurrency(r.totalValue)}` : '—'}</div>
                  </td>
                  <td className="py-3 px-3 text-[11px]">
                    <div className="font-semibold">{r.purchasingBusinessName || '—'}</div>
                    <div className="text-slate-500">{r.scrapGivenTo || '—'} {r.contactNumber ? `(${r.contactNumber})` : ''}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap gap-1">
                      {(r.photoUrls || []).map((u: string, i: number) => (
                        <a key={i} href={resolveRmUploadUrl(u)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-blue-700 hover:underline">
                          P{i + 1} <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ))}
                      {(r.photoUrls || []).length === 0 && <span className="text-slate-400">—</span>}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[r.status] || ''}`}>{r.status}</span>
                  </td>
                  <td className="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                    {canRmApprove(role) && r.status === 'PENDING_APPROVAL' && (
                      <>
                        <button type="button" onClick={() => handleStatus(r.id, 'APPROVED')} className="px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer">Approve</button>
                        <button type="button" onClick={() => handleStatus(r.id, 'REJECTED')} className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer">Reject</button>
                      </>
                    )}
                    {canRmApprove(role) && r.status === 'APPROVED' && (
                      <button type="button" onClick={() => handleStatus(r.id, 'DISPOSED')} className="px-2 py-1 rounded bg-slate-800 text-white text-[10px] font-semibold cursor-pointer">Mark Disposed</button>
                    )}
                    {isRmSuperAdmin(role) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteScrap(r)}
                        className="inline-flex items-center p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer align-middle"
                        title="Delete Scrap Record (Admin only)"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-slate-400">No scrap records found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* Module 6A/B: New Scrap Entry Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">New Scrap Material Entry</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setForm({ ...form, entryMode: 'PREDEFINED', batchId: '' })} className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${form.entryMode === 'PREDEFINED' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
                Predefined Scrap (15)
              </button>
              <button type="button" onClick={() => setForm({ ...form, entryMode: 'EXPIRED', scrapMaterialName: '' })} className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${form.entryMode === 'EXPIRED' ? 'bg-rose-700 text-white border-rose-700' : 'bg-white text-rose-700 border-rose-200'}`}>
                Expired Store Stock ({expiredBatches.length})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {form.entryMode === 'PREDEFINED' ? (
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-semibold">1. Scrap Material *</span>
                  <select required value={form.scrapMaterialName} onChange={(e) => setForm({ ...form, scrapMaterialName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                    <option value="">Select predefined scrap material...</option>
                    {RM_PREDEFINED_SCRAP_MATERIALS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              ) : (
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-semibold">1. Select Expired Store Batch *</span>
                  <select
                    required
                    value={form.batchId}
                    onChange={(e) => {
                      const bt = expiredBatches.find((x) => x.id === e.target.value);
                      setForm({ ...form, batchId: e.target.value, unit: bt?.item?.uom || form.unit, qty: bt ? String(bt.expiredQty || bt.availableQty || '') : '' });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  >
                    <option value="">Select expired material batch...</option>
                    {expiredBatches.map((bt) => (
                      <option key={bt.id} value={bt.id}>
                        {bt.item?.itemCode} — {bt.item?.itemName} | Batch {bt.batchNo} | Exp {formatDate(bt.expiryDate)} | Qty {bt.expiredQty || bt.availableQty} {bt.item?.uom}
                      </option>
                    ))}
                  </select>
                  {selectedExpiredBatch && (
                    <div className="text-[11px] bg-rose-50 border border-rose-200 rounded p-2 text-rose-900">
                      Auto-fetched: <strong>{selectedExpiredBatch.item?.itemCode}</strong> • Batch <strong>{selectedExpiredBatch.batchNo}</strong> • Expired <strong>{formatDate(selectedExpiredBatch.expiryDate)}</strong> • Qty deducted from usable/expired stock on submit.
                    </div>
                  )}
                </label>
              )}

              <label className="space-y-1">
                <span className="font-semibold">2. Scrap Process *</span>
                <select required value={form.scrapProcess} onChange={(e) => setForm({ ...form, scrapProcess: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select process...</option>
                  {RM_PROCESS_DEPARTMENTS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="font-semibold">3. Quantity *</span>
                  <input type="number" step="any" min="0.01" required value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">4. Unit *</span>
                  <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                    {RM_UOMS.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </label>
              </div>
              <label className="space-y-1">
                <span className="font-semibold">5. Per Unit Scrap Price (₹)</span>
                <input type="number" step="any" min="0" value={form.pricePerUnit} onChange={(e) => setForm({ ...form, pricePerUnit: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">6. Scrap Given To *</span>
                <input required value={form.scrapGivenTo} onChange={(e) => setForm({ ...form, scrapGivenTo: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">7. Purchasing Business Name *</span>
                <input required value={form.purchasingBusinessName} onChange={(e) => setForm({ ...form, purchasingBusinessName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">8. Contact Number *</span>
                <input required value={form.contactNumber} onChange={(e) => setForm({ ...form, contactNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold">9. Scrap Given By *</span>
                <input required value={form.scrapGivenBy} onChange={(e) => setForm({ ...form, scrapGivenBy: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <div className="space-y-1 sm:col-span-2">
                <span className="font-semibold">10. Scrap Photographs (Minimum 2 required) * ({photos.length}/6 uploaded)</span>
                <input type="file" accept="image/*" multiple onChange={(e) => handlePhotoAdd(e.target.files)} className="w-full text-[11px]" />
                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {photos.map((p, i) => (
                      <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-[10px]">
                        {p.fileName}
                        <button type="button" onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))} className="text-rose-600 cursor-pointer">×</button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold">11. Other Remarks</span>
                <textarea rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Submit Scrap Entry'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
