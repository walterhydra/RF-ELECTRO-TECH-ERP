'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { CalendarPlus, Check, Trash2, X } from 'lucide-react';
import {
  canRmEditIqc,
  canRmManageMasters,
  formatDate,
  formatDateTime,
  formatQty,
  isRmSuperAdmin,
  RM_STATUS_BADGE,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';

const EMPTY_EXT = {
  reason: '',
  justification: '',
  requestedByName: '',
  validationPerformedBy: '',
  approvedByName: '',
  impactAssessment: '',
  cftMembers: '',
  requestedDays: '30',
};

export default function RmShelfLifePage() {
  const [data, setData] = useState<{ nearExpiry: any[]; expired: any[]; healthy: any[] }>({ nearExpiry: [], expired: [], healthy: [] });
  const [extensions, setExtensions] = useState<any[]>([]);
  const [tab, setTab] = useState<'expired' | 'near' | 'healthy' | 'extensions'>('near');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [extBatch, setExtBatch] = useState<any>(null);
  const [extForm, setExtForm] = useState(EMPTY_EXT);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    if (t === 'expired' || t === 'near' || t === 'healthy' || t === 'extensions') setTab(t);
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [sl, ext] = await Promise.all([
        fetchApi('/rm-store/shelf-life'),
        fetchApi('/rm-store/expiry-extensions'),
      ]);
      setData(sl || { nearExpiry: [], expired: [], healthy: [] });
      setExtensions(Array.isArray(ext) ? ext : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load shelf life data');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extBatch) return;
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/expiry-extensions', {
        method: 'POST',
        body: JSON.stringify({
          batchId: extBatch.id,
          ...extForm,
          requestedDays: Number(extForm.requestedDays),
        }),
      });
      setExtBatch(null);
      setExtForm(EMPTY_EXT);
      setTab('extensions');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to submit extension request');
    } finally {
      setSaving(false);
    }
  };

  const decideExtension = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    const adminDecisionRemark = prompt(`Enter Admin remark for ${decision}:`) || '';
    try {
      await fetchApi(`/rm-store/expiry-extensions/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, adminDecisionRemark }),
      });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Decision failed');
    }
  };

  const handleDeleteExtension = async (ex: any) => {
    const note = ex.status === 'APPROVED' ? '\nOriginal expiry date (and any restored expired stock if unconsumed) will be reverted.' : '';
    if (!confirm(`Delete Expiry Extension ${ex.requestNo}?${note}`)) return;
    setError('');
    try {
      await fetchApi(`/rm-store/expiry-extensions/${ex.id}`, { method: 'DELETE' });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const canRequestExt = canRmManageMasters(role) || canRmEditIqc(role);
  const rows = tab === 'expired' ? data.expired : tab === 'near' ? data.nearExpiry : data.healthy;

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Shelf Life & Expiry Monitoring"
        subtitle="Batch expiry tracking with validated Expiry Date Extension workflow (Admin-only approval)"
        onRefresh={loadData}
        isLoading={isLoading}
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={() => setTab('expired')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'expired' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-rose-700 border-rose-200'}`}>
          Expired — Blocked ({data.expired.length})
        </button>
        <button type="button" onClick={() => setTab('near')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'near' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-amber-700 border-amber-200'}`}>
          Near to Expiry ({data.nearExpiry.length})
        </button>
        <button type="button" onClick={() => setTab('healthy')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'healthy' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-emerald-700 border-emerald-200'}`}>
          Healthy Batches ({data.healthy.length})
        </button>
        <button type="button" onClick={() => setTab('extensions')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'extensions' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
          Extension Requests ({extensions.length})
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          {tab !== 'extensions' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Batch No</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Mfg Date</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3 text-right">Total Shelf Life</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3 font-mono font-bold">{b.batchNo}</td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{b.item?.itemName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{b.item?.itemCode}</div>
                    </td>
                    <td className="py-3 px-3">{b.gateEntry?.supplier?.name || '—'}</td>
                    <td className="py-3 px-3">{formatDate(b.mfgDate)}</td>
                    <td className="py-3 px-3 font-semibold">{formatDate(b.expiryDate)}</td>
                    <td className="py-3 px-3 text-right font-mono">{b.totalShelfLifeDays ? `${b.totalShelfLifeDays} d` : '—'}</td>
                    <td className={`py-3 px-3 text-right font-mono font-bold ${b.daysRemaining < 0 ? 'text-rose-700' : b.daysRemaining <= (b.item?.nearExpiryDays || 30) ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {b.daysRemaining < 0 ? `Expired ${Math.abs(b.daysRemaining)}d ago` : `${b.daysRemaining} d`}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold">{formatQty(tab === 'expired' ? (b.expiredQty || b.availableQty) : b.availableQty, b.item?.uom)}</td>
                    <td className="py-3 px-3 text-right">
                      {canRequestExt && (
                        <button
                          type="button"
                          onClick={() => { setExtBatch(b); setExtForm({ ...EMPTY_EXT, requestedByName: localStorage.getItem('userName') || '' }); setModalError(''); }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold hover:bg-blue-100 cursor-pointer"
                        >
                          <CalendarPlus className="w-3 h-3" /> Extend
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!isLoading && rows.length === 0 && (
                  <tr><td colSpan={9} className="py-10 text-center text-slate-400">No batches in this category.</td></tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Request No</th>
                  <th className="py-2.5 px-3">Item / Batch</th>
                  <th className="py-2.5 px-3">Orig → Revised</th>
                  <th className="py-2.5 px-3">Reason &amp; Validation</th>
                  <th className="py-2.5 px-3">CFT / Impact</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">Admin Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {extensions.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-3"><div className="font-mono font-bold">{ex.requestNo}</div><div className="text-[10px] text-slate-500">{formatDateTime(ex.createdAt)}</div></td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">{ex.item?.itemName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{ex.item?.itemCode} • {ex.batch?.batchNo}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px]">
                      <div>Orig: <strong>{formatDate(ex.originalExpiryDate)}</strong></div>
                      <div>+{ex.requestedDays}d → <strong className="text-emerald-700">{ex.revisedExpiryDate ? formatDate(ex.revisedExpiryDate) : 'Pending Admin'}</strong></div>
                    </td>
                    <td className="py-3 px-3 text-[11px] max-w-[260px]">
                      <div><strong>Reason:</strong> {ex.reason}</div>
                      <div><strong>Justification:</strong> {ex.justification}</div>
                      <div className="text-slate-500 mt-0.5">Req: {ex.requestedByName} • Val: {ex.validationPerformedBy}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px] max-w-[240px]">
                      <div><strong>Impact:</strong> {ex.impactAssessment}</div>
                      <div className="text-slate-500"><strong>CFT:</strong> {ex.cftMembers}</div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[ex.status] || ''}`}>{ex.status}</span>
                      {ex.adminDecisionRemark && <div className="text-[10px] text-slate-500 mt-0.5">{ex.adminDecisionRemark}</div>}
                    </td>
                    <td className="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                      {isRmSuperAdmin(role) && ex.status === 'PENDING' && (
                        <>
                          <button type="button" onClick={() => decideExtension(ex.id, 'APPROVED')} className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer"><Check className="w-3 h-3" /> Approve</button>
                          <button type="button" onClick={() => decideExtension(ex.id, 'REJECTED')} className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer">Reject</button>
                        </>
                      )}
                      {isRmSuperAdmin(role) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteExtension(ex)}
                          className="inline-flex items-center p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer align-middle"
                          title="Delete Expiry Extension (Admin only)"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!isLoading && extensions.length === 0 && (
                  <tr><td colSpan={7} className="py-10 text-center text-slate-400">No expiry extension requests submitted yet.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Module 5B: Expiry Extension Validation Form */}
      {extBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitExtension} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Expiry Extension Validation Form</h3>
                <p className="text-[11px] text-slate-500">{extBatch.item?.itemCode} • Batch {extBatch.batchNo} • Current Expiry: {formatDate(extBatch.expiryDate)}</p>
              </div>
              <button type="button" onClick={() => setExtBatch(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <div className="bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded-lg text-[11px]">
              Original expiry date remains unchanged until Admin ID approves this validated request.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold">1. Reason for Extension *</span>
                <input required value={extForm.reason} onChange={(e) => setExtForm({ ...extForm, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">8. Extension Period (Days) *</span>
                <input type="number" min="1" required value={extForm.requestedDays} onChange={(e) => setExtForm({ ...extForm, requestedDays: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold">2. Justification for Extension *</span>
                <textarea required rows={2} value={extForm.justification} onChange={(e) => setExtForm({ ...extForm, justification: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">3. Extension Requested By *</span>
                <input required value={extForm.requestedByName} onChange={(e) => setExtForm({ ...extForm, requestedByName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">4. Validation Performed By *</span>
                <input required value={extForm.validationPerformedBy} onChange={(e) => setExtForm({ ...extForm, validationPerformedBy: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">5. Approving Authority Name (Optional)</span>
                <input value={extForm.approvedByName} onChange={(e) => setExtForm({ ...extForm, approvedByName: e.target.value })} placeholder="Forwarded to Admin ID" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">7. CFT Members *</span>
                <input required value={extForm.cftMembers} onChange={(e) => setExtForm({ ...extForm, cftMembers: e.target.value })} placeholder="Comma-separated names" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold">6. Impact Assessment (Quality / Production / Safety) *</span>
                <textarea required rows={2} value={extForm.impactAssessment} onChange={(e) => setExtForm({ ...extForm, impactAssessment: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExtBatch(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Submitting...' : 'Submit to Admin ID'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
