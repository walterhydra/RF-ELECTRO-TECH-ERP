'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { ClipboardCheck, ExternalLink, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { canRmEditIqc, fileToBase64, formatDateTime, formatQty, resolveRmUploadUrl, RM_OVERALL_STATUS_LABEL, RM_STATUS_BADGE } from '@/components/rm-store/rm-utils';

export default function RmIqcPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [statusTab, setStatusTab] = useState('PENDING');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [selected, setSelected] = useState<any>(null);
  const [status, setStatus] = useState<'APPROVED' | 'REJECTED' | 'HOLD'>('APPROVED');
  const [approvedQty, setApprovedQty] = useState('');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [holdQty, setHoldQty] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [reportFile, setReportFile] = useState<{ data: string; fileName: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('status')) setStatusTab(sp.get('status')!.toUpperCase());
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const data = await fetchApi(`/rm-store/iqc?status=${statusTab}`);
      setRows(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load IQC queue');
    } finally {
      setIsLoading(false);
    }
  }, [statusTab]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openInspect = (row: any) => {
    const qty = row.storeVerifiedQty || row.receivedQty || 0;
    setSelected(row);
    setModalError('');
    setStatus('APPROVED');
    setApprovedQty(String(qty));
    setRejectedQty('0');
    setHoldQty('0');
    setRemarks('');
    setReportFile(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setModalError('');
    try {
      await fetchApi(`/rm-store/iqc/${selected.id}/inspect`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          approvedQty: status === 'APPROVED' ? Number(approvedQty) : 0,
          rejectedQty: status === 'APPROVED' ? Number(rejectedQty) : status === 'REJECTED' ? Number(selected.storeVerifiedQty || selected.receivedQty) : 0,
          holdQty: status === 'APPROVED' ? Number(holdQty) : status === 'HOLD' ? Number(selected.storeVerifiedQty || selected.receivedQty) : 0,
          remarks,
          reportFile: reportFile?.data,
          reportFileName: reportFile?.fileName,
        }),
      });
      setSelected(null);
      setModalError('');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'IQC submission failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="IQC (Incoming Quality Control)"
        subtitle="Mandatory for RFMS1 (Raw Material) & RFMS3 (Chemical) • Approved → Live • Rejected → Rejected • Hold → Hold"
        onRefresh={loadData}
        isLoading={isLoading}
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="flex items-center gap-2">
        {['PENDING', 'HOLD', 'APPROVED', 'REJECTED', 'ALL'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusTab(st)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
              statusTab === st ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Gate Entry</th>
                <th className="py-2.5 px-3">Item & Batch</th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-3 text-right">Verified Qty</th>
                <th className="py-2.5 px-3 text-center">IQC Status</th>
                <th className="py-2.5 px-3 text-right">OK / Rej / Hold</th>
                <th className="py-2.5 px-3">Report & Remarks</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3">
                    <div className="font-mono font-bold text-slate-900">{r.entryNo}</div>
                    <div className="text-[10px] text-slate-500">{formatDateTime(r.storeVerifiedAt || r.createdAt)}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{r.item?.itemName}</div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {r.item?.itemCode} • {r.item?.category?.code || ''} • Batch: {r.batchNo || '—'}
                    </div>
                    {r.purchaseApprovalStatus === 'PASS_UNDER_DEVIATION' && (
                      <span className={`inline-flex mt-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${RM_STATUS_BADGE.PASS_UNDER_DEVIATION}`}>
                        {RM_OVERALL_STATUS_LABEL.PASS_UNDER_DEVIATION}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3">{r.supplier?.name}</td>
                  <td className="py-3 px-3 text-right font-mono font-semibold">{formatQty(r.storeVerifiedQty || r.receivedQty, r.item?.uom)}</td>
                  <td className="py-3 px-3 text-center">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[r.iqcStatus] || ''}`}>
                      {r.iqcStatus}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono">
                    <span className="text-emerald-700">{r.iqcApprovedQty || 0}</span> / <span className="text-rose-600">{r.iqcRejectedQty || 0}</span> / <span className="text-amber-700">{r.iqcHoldQty || 0}</span>
                  </td>
                  <td className="py-3 px-3 text-[11px] text-slate-600">
                    <div>{r.iqcRemarks || '—'}</div>
                    {r.iqcReportUrl && (
                      <a href={resolveRmUploadUrl(r.iqcReportUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-blue-600 hover:underline mt-0.5">
                        Inspection Report <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right">
                    {canRmEditIqc(role) && r.iqcStatus === 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => openInspect(r)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 cursor-pointer"
                      >
                        <ClipboardCheck className="w-3 h-3" /> Inspect
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && (
                <tr><td colSpan={8} className="py-10 text-center text-slate-400">No records in {statusTab} queue.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">IQC Inspection — {selected.entryNo}</h3>
              <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="text-xs bg-slate-50 p-3 rounded-lg">
              <strong>{selected.item?.itemName}</strong> ({selected.item?.itemCode}) • Verified Qty: <strong>{formatQty(selected.storeVerifiedQty || selected.receivedQty, selected.item?.uom)}</strong>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Inspection Decision *</span>
                <select value={status} onChange={(e) => setStatus(e.target.value as any)} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="APPROVED">IQC OK (Approved → Live Inventory)</option>
                  <option value="REJECTED">IQC Rejected (→ Rejected Stock)</option>
                  <option value="HOLD">IQC Hold (→ Hold Stock, Issue Blocked)</option>
                </select>
              </label>
              {status === 'APPROVED' && (
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="font-semibold text-emerald-700">OK Qty</span>
                    <input type="number" step="any" value={approvedQty} onChange={(e) => setApprovedQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-rose-700">Rejected Qty</span>
                    <input type="number" step="any" value={rejectedQty} onChange={(e) => setRejectedQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-amber-700">Hold Qty</span>
                    <input type="number" step="any" value={holdQty} onChange={(e) => setHoldQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                  </label>
                </div>
              )}
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Inspection Remarks</span>
                <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Attach Inspection Report (PDF/Image)</span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setReportFile({ data: await fileToBase64(f), fileName: f.name });
                    } catch {
                      setModalError('Failed to read inspection report file.');
                    }
                  }}
                  className="w-full text-[11px]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer">
                {saving ? 'Submitting...' : 'Submit IQC Result'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
