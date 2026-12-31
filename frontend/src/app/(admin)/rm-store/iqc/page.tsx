'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { AlertOctagon, ClipboardCheck, Copy, Edit2, ExternalLink, History, Lock, Trash2, X } from 'lucide-react';
import {
  canRmEditIqc,
  fileToBase64,
  formatDateTime,
  formatPendingAge,
  formatQty,
  isRmSuperAdmin,
  resolveRmUploadUrl,
  RM_OVERALL_STATUS_LABEL,
  RM_PROCESS_DEPARTMENTS,
  RM_STATUS_BADGE,
  RM_SUPPLIER_RESPONSE_STATUSES,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';

export default function RmIqcPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [rejections, setRejections] = useState<any[]>([]);
  const [statusTab, setStatusTab] = useState('PENDING');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [role, setRole] = useState('');

  // Inspect modal state (Module 2A + 8G MTC)
  const [selected, setSelected] = useState<any>(null);
  const [status, setStatus] = useState<'APPROVED' | 'REJECTED' | 'HOLD'>('APPROVED');
  const [approvedQty, setApprovedQty] = useState('');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [holdQty, setHoldQty] = useState('0');
  const [qcPerformedByName, setQcPerformedByName] = useState('');
  const [qcPerformedContact, setQcPerformedContact] = useState('');
  const [remarks, setRemarks] = useState('');
  const [reportFile, setReportFile] = useState<{ data: string; fileName: string } | null>(null);
  const [mtcFile, setMtcFile] = useState<{ data: string; fileName: string } | null>(null);

  // Admin Edit modal state (Module 2B)
  const [adminEditRow, setAdminEditRow] = useState<any>(null);
  const [adminEditForm, setAdminEditForm] = useState({ qcPerformedByName: '', qcPerformedContact: '', iqcRemarks: '', reason: '' });
  const [adminEditReportFile, setAdminEditReportFile] = useState<{ data: string; fileName: string } | null>(null);
  const [adminEditMtcFile, setAdminEditMtcFile] = useState<{ data: string; fileName: string } | null>(null);

  // Audit Log modal
  const [auditLogs, setAuditLogs] = useState<any[] | null>(null);

  // In-Process Rejection modal (Module 8)
  const [iprRow, setIprRow] = useState<any>(null);
  const [iprForm, setIprForm] = useState({
    rejectedQty: '',
    detectedAtProcess: '',
    updatedByName: '',
    rejectionDetails: '',
    poorQualityDetails: '',
  });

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
      if (statusTab === 'IN_PROCESS_REJECTIONS') {
        const list = await fetchApi('/rm-store/in-process-rejections');
        setRejections(Array.isArray(list) ? list : []);
      } else {
        const [data, list] = await Promise.all([
          fetchApi(`/rm-store/iqc?status=${statusTab}`),
          fetchApi('/rm-store/in-process-rejections'),
        ]);
        setRows(Array.isArray(data) ? data : []);
        setRejections(Array.isArray(list) ? list : []);
      }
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
    setQcPerformedByName(localStorage.getItem('userName') || '');
    setQcPerformedContact('');
    setRemarks('');
    setReportFile(null);
    setMtcFile(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!qcPerformedByName.trim() || !qcPerformedContact.trim()) {
      setModalError('QC Performed By (Name) and Contact Number are mandatory.');
      return;
    }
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
          qcPerformedByName: qcPerformedByName.trim(),
          qcPerformedContact: qcPerformedContact.trim(),
          remarks,
          reportFile: reportFile?.data,
          reportFileName: reportFile?.fileName,
          mtcReportFile: mtcFile?.data,
          mtcReportFileName: mtcFile?.fileName,
        }),
      });
      setSelected(null);
      setSuccessMsg(`IQC submitted and locked for ${selected.entryNo}.`);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'IQC submission failed');
    } finally {
      setSaving(false);
    }
  };

  const handleAdminEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEditRow) return;
    setSaving(true);
    setModalError('');
    try {
      await fetchApi(`/rm-store/iqc/${adminEditRow.id}/admin-edit`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...adminEditForm,
          reportFile: adminEditReportFile?.data,
          reportFileName: adminEditReportFile?.fileName,
          mtcReportFile: adminEditMtcFile?.data,
          mtcReportFileName: adminEditMtcFile?.fileName,
        }),
      });
      setAdminEditRow(null);
      setAdminEditReportFile(null);
      setAdminEditMtcFile(null);
      setSuccessMsg('Admin modification saved and logged in audit trail.');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Admin edit failed');
    } finally {
      setSaving(false);
    }
  };

  const handleAdminDelete = async (row: any) => {
    const reason = prompt(`Admin Delete for ${row.entryNo} (${row.item?.itemCode}).\nEnter mandatory deletion reason:`);
    if (!reason || !reason.trim()) return;
    try {
      await fetchApi(`/rm-store/iqc/${row.id}/admin-delete`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setSuccessMsg(`IQC record ${row.entryNo} deleted and reverted to PENDING.`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Admin delete failed');
    }
  };

  const openAuditHistory = async (itemId: string) => {
    try {
      const logs = await fetchApi(`/rm-store/iqc/audit-logs?gateEntryItemId=${itemId}`);
      setAuditLogs(Array.isArray(logs) ? logs : []);
    } catch {
      setAuditLogs([]);
    }
  };

  const submitInProcessRejection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!iprRow) return;
    setSaving(true);
    setModalError('');
    try {
      const res = await fetchApi('/rm-store/in-process-rejections', {
        method: 'POST',
        body: JSON.stringify({
          gateEntryItemId: iprRow.id,
          itemId: iprRow.itemId,
          supplierId: iprRow.supplier?.id,
          lotBatchNo: iprRow.batchNo || iprRow.entryNo,
          totalReceivedQty: iprRow.storeVerifiedQty || iprRow.receivedQty,
          rejectedQty: Number(iprForm.rejectedQty),
          detectedAtProcess: iprForm.detectedAtProcess,
          updatedByName: iprForm.updatedByName,
          rejectionDetails: iprForm.rejectionDetails,
          poorQualityDetails: iprForm.poorQualityDetails,
        }),
      });
      setIprRow(null);
      setSuccessMsg(`In-Process Rejection ${res.rejectionNo} recorded (${res.rejectionPct}% cumulative). Supplier email: ${res.emailResult?.sent ? 'Sent' : 'Queued/No SMTP'}.`);
      setStatusTab('IN_PROCESS_REJECTIONS');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to record in-process rejection');
    } finally {
      setSaving(false);
    }
  };

  const updateCapaStatus = async (id: string, supplierResponseStatus: string) => {
    try {
      await fetchApi(`/rm-store/in-process-rejections/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ supplierResponseStatus }),
      });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update response status');
    }
  };

  const copyCapaLink = (token: string) => {
    const url = `${window.location.origin}/supplier-response/${token}`;
    navigator.clipboard?.writeText(url);
    setSuccessMsg(`Copied Supplier CAPA link: ${url}`);
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="IQC Inspection & In-Process Rejections"
        subtitle="Item-level IQC routing • Mandatory Inspector & Contact • MTC upload • Record locking • Supplier CAPA tracking"
        onRefresh={loadData}
        isLoading={isLoading}
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
          <span className="truncate">{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="hover:underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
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
        <button
          type="button"
          onClick={() => setStatusTab('IN_PROCESS_REJECTIONS')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center gap-1.5 ${
            statusTab === 'IN_PROCESS_REJECTIONS' ? 'bg-rose-700 text-white border-rose-700' : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <AlertOctagon className="w-3.5 h-3.5" /> In-Process Rejections ({rejections.length})
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          {statusTab !== 'IN_PROCESS_REJECTIONS' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Gate Entry</th>
                  <th className="py-2.5 px-3">Item &amp; Batch</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3 text-right">Verified Qty</th>
                  <th className="py-2.5 px-3 text-center">Status / Wait</th>
                  <th className="py-2.5 px-3">QC Inspector / Docs</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{r.entryNo}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5 space-y-0.5">
                        <div>Gate: <span className="font-mono">{formatDateTime(r.securityCompletedAt || r.createdAt)}</span></div>
                        <div>Store: <span className="font-mono">{formatDateTime(r.storeVerifiedAt)}</span></div>
                        {r.iqcInspectedAt && <div className="text-emerald-700">IQC: <span className="font-mono">{formatDateTime(r.iqcInspectedAt)}</span></div>}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{r.item?.itemName}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {r.item?.itemCode} • Batch: {r.batchNo || '—'}
                      </div>
                      {r.inProcessRejectedQty > 0 && (
                        <div className="text-[10px] text-rose-700 font-semibold mt-0.5">
                          In-Process Rej: {r.inProcessRejectedQty} {r.item?.uom}
                        </div>
                      )}
                      {r.purchaseApprovalStatus === 'PASS_UNDER_DEVIATION' && (
                        <span className={`inline-flex mt-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${RM_STATUS_BADGE.PASS_UNDER_DEVIATION}`}>
                          {RM_OVERALL_STATUS_LABEL.PASS_UNDER_DEVIATION}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3">{r.supplier?.name}</td>
                    <td className="py-3 px-3 text-right font-mono">
                      <div className="font-semibold">{formatQty(r.storeVerifiedQty || r.receivedQty, r.item?.uom)}</div>
                      <div className="text-[10px]">
                        <span className="text-emerald-700">{r.iqcApprovedQty || 0}</span> / <span className="text-rose-600">{r.iqcRejectedQty || 0}</span> / <span className="text-amber-700">{r.iqcHoldQty || 0}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[r.iqcStatus] || ''}`}>
                        {r.isLocked && <Lock className="w-2.5 h-2.5" />} {r.iqcStatus}
                      </span>
                      {r.iqcStatus === 'PENDING' && (
                        <div className="text-[10px] text-amber-700 font-semibold mt-1">
                          Waiting: {r.waitingDuration?.label || formatPendingAge(r.purchaseApprovedAt || r.storeVerifiedAt || r.createdAt)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[11px] text-slate-600 space-y-0.5">
                      {r.qcPerformedByName && <div><strong>{r.qcPerformedByName}</strong> ({r.qcPerformedContact})</div>}
                      <div className="text-[10px]">{r.iqcRemarks || '—'}</div>
                      <div className="flex flex-wrap gap-2">
                        {r.iqcReportUrl && (
                          <a href={resolveRmUploadUrl(r.iqcReportUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-blue-600 hover:underline">
                            IQC Report <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {r.mtcReportUrl && (
                          <a href={resolveRmUploadUrl(r.mtcReportUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline">
                            MTC Cert <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                      {canRmEditIqc(role) && r.iqcStatus === 'PENDING' && !r.isLocked && (
                        <button type="button" onClick={() => openInspect(r)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-semibold cursor-pointer">
                          <ClipboardCheck className="w-3 h-3" /> Inspect
                        </button>
                      )}
                      {r.iqcStatus === 'APPROVED' && (canRmEditIqc(role) || isRmSuperAdmin(role)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setIprRow(r);
                            setIprForm({ rejectedQty: '', detectedAtProcess: '', updatedByName: localStorage.getItem('userName') || '', rejectionDetails: '', poorQualityDetails: '' });
                            setModalError('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-semibold cursor-pointer"
                          title="Record In-Process Rejection against this Lot"
                        >
                          <AlertOctagon className="w-3 h-3" /> In-Process Rej
                        </button>
                      )}
                      {(r.iqcAuditLogs?.length > 0 || isRmSuperAdmin(role)) && r.isLocked && (
                        <button type="button" onClick={() => openAuditHistory(r.id)} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer" title="Audit Logs">
                          <History className="w-3 h-3" />
                        </button>
                      )}
                      {isRmSuperAdmin(role) && r.isLocked && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setAdminEditRow(r);
                              setAdminEditForm({ qcPerformedByName: r.qcPerformedByName || '', qcPerformedContact: r.qcPerformedContact || '', iqcRemarks: r.iqcRemarks || '', reason: '' });
                              setAdminEditReportFile(null);
                              setAdminEditMtcFile(null);
                              setModalError('');
                            }}
                            className="p-1.5 rounded border border-amber-200 text-amber-700 hover:bg-amber-50 cursor-pointer"
                            title="Admin Edit (Locked Record)"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                          <button type="button" onClick={() => handleAdminDelete(r)} className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer" title="Admin Delete & Revert">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {!isLoading && rows.length === 0 && (
                  <tr><td colSpan={7} className="py-10 text-center text-slate-400">No records in {statusTab} queue.</td></tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Rejection No</th>
                  <th className="py-2.5 px-3">Material / Lot</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3 text-right">Rej / Lot (%)</th>
                  <th className="py-2.5 px-3">Process &amp; Defect</th>
                  <th className="py-2.5 px-3">Supplier CAPA Response</th>
                  <th className="py-2.5 px-3 text-right">Link / Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rejections.map((rj) => (
                  <tr key={rj.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-3"><div className="font-mono font-bold text-rose-700">{rj.rejectionNo}</div><div className="text-[10px] text-slate-500">{formatDateTime(rj.createdAt)}</div></td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">{rj.item?.itemName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{rj.item?.itemCode} • Lot: {rj.lotBatchNo}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px]">
                      <div className="font-semibold">{rj.supplier?.name || '—'}</div>
                      <div className="text-slate-500">{rj.supplier?.email || 'No email'}</div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      <div className="font-bold text-rose-700">{rj.rejectionPct}%</div>
                      <div className="text-[10px] text-slate-500">{rj.cumulativeRejectedQty} / {rj.totalReceivedQty}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px] max-w-[260px]">
                      <div className="font-semibold">{rj.detectedAtProcess}</div>
                      <div>{rj.rejectionDetails}</div>
                      <div className="text-slate-500">{rj.poorQualityDetails}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px] max-w-[260px]">
                      {rj.supplierRespondedAt ? (
                        <div className="space-y-0.5">
                          <div><strong>Cause:</strong> {rj.supplierExplanation}</div>
                          <div><strong>CA:</strong> {rj.supplierCorrectiveAction}</div>
                          <div><strong>PA:</strong> {rj.supplierPreventiveAction}</div>
                          <div className="text-[10px] text-slate-400">{formatDateTime(rj.supplierRespondedAt)}</div>
                        </div>
                      ) : (
                        <span className="text-amber-700 font-semibold">Awaiting supplier submission...</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right space-y-1.5">
                      <select
                        value={rj.supplierResponseStatus}
                        onChange={(e) => updateCapaStatus(rj.id, e.target.value)}
                        className={`px-2 py-1 rounded border text-[10px] font-semibold ${RM_STATUS_BADGE[rj.supplierResponseStatus] || ''}`}
                      >
                        {RM_SUPPLIER_RESPONSE_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                      </select>
                      <div className="flex flex-col items-end gap-1">
                        <button type="button" onClick={() => copyCapaLink(rj.supplierResponseToken)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white text-[10px] font-semibold hover:bg-slate-50 cursor-pointer">
                          <Copy className="w-3 h-3" /> Copy CAPA Link
                        </button>
                        {rj.supplier?.phone && (
                          <a
                            href={`https://wa.me/${String(rj.supplier.phone).replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(`R.F. Electrotech In-Process Rejection Notice (${rj.rejectionNo})\nMaterial: ${rj.item?.itemCode} - ${rj.item?.itemName}\nLot: ${rj.lotBatchNo}\nRejected: ${rj.cumulativeRejectedQty}/${rj.totalReceivedQty} (${rj.rejectionPct}%)\nPlease submit CAPA response here: ${typeof window !== 'undefined' ? window.location.origin : ''}/supplier-response/${rj.supplierResponseToken}`)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[10px] font-semibold hover:bg-emerald-100"
                          >
                            WhatsApp Supplier <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!isLoading && rejections.length === 0 && (
                  <tr><td colSpan={7} className="py-10 text-center text-slate-400">No in-process rejections recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Inspect Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">IQC Inspection — {selected.entryNo}</h3>
              <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <div className="bg-slate-50 p-3 rounded-lg">
              <strong>{selected.item?.itemName}</strong> ({selected.item?.itemCode}) • Verified Qty: <strong>{formatQty(selected.storeVerifiedQty || selected.receivedQty, selected.item?.uom)}</strong>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">QC Performed By *</span>
                <input required value={qcPerformedByName} onChange={(e) => setQcPerformedByName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Contact Number *</span>
                <input required value={qcPerformedContact} onChange={(e) => setQcPerformedContact(e.target.value)} placeholder="10-digit mobile" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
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
                <label className="space-y-1"><span className="font-semibold text-emerald-700">OK Qty</span><input type="number" step="any" value={approvedQty} onChange={(e) => setApprovedQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" /></label>
                <label className="space-y-1"><span className="font-semibold text-rose-700">Rejected Qty</span><input type="number" step="any" value={rejectedQty} onChange={(e) => setRejectedQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" /></label>
                <label className="space-y-1"><span className="font-semibold text-amber-700">Hold Qty</span><input type="number" step="any" value={holdQty} onChange={(e) => setHoldQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" /></label>
              </div>
            )}
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">Inspection Remarks</span>
              <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">IQC Inspection Report</span>
                <input type="file" accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setReportFile({ data: await fileToBase64(f), fileName: f.name }); } catch { setModalError('Failed to read inspection report.'); } }} className="w-full text-[11px]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-indigo-700">MTC Report Attachment</span>
                <input type="file" accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setMtcFile({ data: await fileToBase64(f), fileName: f.name }); } catch { setModalError('Failed to read MTC file.'); } }} className="w-full text-[11px]" />
              </label>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 text-[11px] text-amber-900">
              Once submitted, this record is automatically <strong>locked</strong>. Only Admin ID can edit or delete it.
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">{saving ? 'Submitting...' : 'Submit & Lock IQC'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Edit Modal */}
      {adminEditRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleAdminEditSave} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">Admin Edit Locked IQC — {adminEditRow.entryNo}</h3>
              <button type="button" onClick={() => setAdminEditRow(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <label className="block space-y-1"><span className="font-semibold">QC Performed By</span><input value={adminEditForm.qcPerformedByName} onChange={(e) => setAdminEditForm({ ...adminEditForm, qcPerformedByName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1"><span className="font-semibold">Contact Number</span><input value={adminEditForm.qcPerformedContact} onChange={(e) => setAdminEditForm({ ...adminEditForm, qcPerformedContact: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1"><span className="font-semibold">IQC Remarks</span><textarea rows={2} value={adminEditForm.iqcRemarks} onChange={(e) => setAdminEditForm({ ...adminEditForm, iqcRemarks: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Replace IQC Report</span>
                <input type="file" accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setAdminEditReportFile({ data: await fileToBase64(f), fileName: f.name }); } catch { setModalError('Failed to read inspection report.'); } }} className="w-full text-[10px]" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-indigo-700">Replace / Attach MTC</span>
                <input type="file" accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setAdminEditMtcFile({ data: await fileToBase64(f), fileName: f.name }); } catch { setModalError('Failed to read MTC file.'); } }} className="w-full text-[10px]" />
              </label>
            </div>
            <label className="block space-y-1"><span className="font-semibold text-rose-700">Audit Reason for Modification *</span><textarea required rows={2} value={adminEditForm.reason} onChange={(e) => setAdminEditForm({ ...adminEditForm, reason: e.target.value })} className="w-full px-3 py-2 border border-rose-200 rounded-lg" /></label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdminEditRow(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Save Audit Edit'}</button>
            </div>
          </form>
        </div>
      )}

      {/* In-Process Rejection Modal */}
      {iprRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitInProcessRejection} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-rose-800">Record In-Process Rejection</h3>
                <p className="text-[11px] text-slate-500">{iprRow.item?.itemCode} • Lot {iprRow.batchNo || iprRow.entryNo} • Received: {iprRow.storeVerifiedQty || iprRow.receivedQty} {iprRow.item?.uom}</p>
              </div>
              <button type="button" onClick={() => setIprRow(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1"><span className="font-semibold">Total Rejected Qty *</span><input type="number" step="any" min="0.01" required value={iprForm.rejectedQty} onChange={(e) => setIprForm({ ...iprForm, rejectedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1">
                <span className="font-semibold">Detected at Process *</span>
                <select required value={iprForm.detectedAtProcess} onChange={(e) => setIprForm({ ...iprForm, detectedAtProcess: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Process</option>
                  {RM_PROCESS_DEPARTMENTS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
            </div>
            <label className="block space-y-1"><span className="font-semibold">Updated By *</span><input required value={iprForm.updatedByName} onChange={(e) => setIprForm({ ...iprForm, updatedByName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1"><span className="font-semibold">Rejection Details *</span><textarea required rows={2} value={iprForm.rejectionDetails} onChange={(e) => setIprForm({ ...iprForm, rejectionDetails: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1"><span className="font-semibold">Poor Quality Details *</span><textarea required rows={2} value={iprForm.poorQualityDetails} onChange={(e) => setIprForm({ ...iprForm, poorQualityDetails: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 text-[11px] text-blue-900">
              Automatically calculates cumulative rejection % and emails a unique public CAPA response link to <strong>{iprRow.supplier?.email || 'supplier (if email registered)'}</strong>.
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setIprRow(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-rose-700 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Submit & Notify Supplier'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Log Modal */}
      {auditLogs && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[80vh] overflow-auto p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">IQC Admin Audit History</h3>
              <button type="button" onClick={() => setAuditLogs(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-2">
              {auditLogs.map((log) => (
                <div key={log.id} className="border border-slate-200 rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold">{log.action}</span>
                    <span className="text-[10px] text-slate-500">{formatDateTime(log.createdAt)}</span>
                  </div>
                  <div><strong>Actor:</strong> {log.actorName || 'Admin'}</div>
                  <div><strong>Reason:</strong> {log.reason}</div>
                </div>
              ))}
              {auditLogs.length === 0 && <div className="text-center text-slate-400 py-6">No admin modifications recorded.</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
