'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Award, Ban, CheckCircle2, Download, Edit2, ExternalLink, Eye, FileText, Plus, Settings, Trash2, Unlock, X } from 'lucide-react';
import {
  canRmManageMasters,
  canRmPurchaseApprove,
  exportRowsToExcelCsv,
  fileToBase64,
  formatDate,
  formatDateTime,
  formatQty,
  isRmSuperAdmin,
  RM_STATUS_BADGE,
  resolveRmUploadUrl,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';

const CERT_KEYS = [
  { key: 'iso', label: 'ISO Certificate' },
  { key: 'ems', label: 'EMS Certificate' },
  { key: 'iatf', label: 'IATF Certificate' },
  { key: 'rohs', label: 'RoHS Certificate' },
  { key: 'reach', label: 'REACH Certificate' },
] as const;

export default function RmSuppliersPage() {
  const [tab, setTab] = useState<'RSUP' | 'ASUP' | 'BSUP' | 'REPORTS'>('ASUP');
  const [rows, setRows] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [scoreConfigs, setScoreConfigs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [reportMonth, setReportMonth] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [role, setRole] = useState('');

  // Registration modal
  const [showReg, setShowReg] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [regForm, setRegForm] = useState({
    name: '', contactPerson: '', phone: '', email: '', gstNo: '', msmeNo: '', address: '',
    suppliedItemIds: [] as string[],
    isoExpiryDate: '', emsExpiryDate: '', iatfExpiryDate: '', rohsExpiryDate: '', reachExpiryDate: '',
  });
  const [files, setFiles] = useState<Record<string, { data: string; fileName: string }>>({});

  // Approve modal
  const [approveTarget, setApproveTarget] = useState<any>(null);
  const [approveReportFile, setApproveReportFile] = useState<{ data: string; fileName: string } | null>(null);

  // Score config modal
  const [showWeights, setShowWeights] = useState(false);
  const [weightDrafts, setWeightDrafts] = useState<Array<{ paramKey: string; label: string; weightPct: string }>>([]);

  // Edit modal (full fields incl. MSME, certs, expiry & item mapping)
  const [editing, setEditing] = useState<any>(null);
  const [editItemSearch, setEditItemSearch] = useState('');
  const [editFiles, setEditFiles] = useState<Record<string, { data: string; fileName: string }>>({});
  const [editForm, setEditForm] = useState({
    name: '', contactPerson: '', phone: '', email: '', gstNo: '', msmeNo: '', address: '',
    suppliedItemIds: [] as string[],
    isoExpiryDate: '', emsExpiryDate: '', iatfExpiryDate: '', rohsExpiryDate: '', reachExpiryDate: '',
  });

  // Detail modal
  const [detail, setDetail] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    setReportMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      const [sups, lkp, reps, cfg] = await Promise.all([
        fetchApi(`/rm-store/suppliers${qs}`),
        fetchApi('/rm-store/lookups'),
        fetchApi(`/rm-store/suppliers/performance-reports`),
        fetchApi('/rm-store/suppliers/score-config'),
      ]);
      setRows(Array.isArray(sups) ? sups : []);
      setItems(lkp?.items || []);
      setReports(Array.isArray(reps) ? reps : []);
      setScoreConfigs(Array.isArray(cfg) ? cfg : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load suppliers');
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const setFileField = async (k: string, f?: File | null) => {
    if (!f) return;
    try {
      const data = await fileToBase64(f);
      setFiles((p) => ({ ...p, [k]: { data, fileName: f.name } }));
    } catch {
      setModalError('Failed to read selected certificate file.');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      const payload: any = { ...regForm };
      Object.entries(files).forEach(([k, v]) => {
        payload[`${k}File`] = v.data;
        payload[`${k}FileName`] = v.fileName;
      });
      const res = await fetchApi('/rm-store/suppliers/register', { method: 'POST', body: JSON.stringify(payload) });
      setShowReg(false);
      setFiles({});
      setRegForm({ name: '', contactPerson: '', phone: '', email: '', gstNo: '', msmeNo: '', address: '', suppliedItemIds: [], isoExpiryDate: '', emsExpiryDate: '', iatfExpiryDate: '', rohsExpiryDate: '', reachExpiryDate: '' });
      setSuccessMsg(`Supplier Request created with auto code ${res.supplierCode}.`);
      setTab('RSUP');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Registration failed');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget || !approveReportFile) {
      setModalError('Approved Supplier Report attachment is required.');
      return;
    }
    setSaving(true);
    setModalError('');
    try {
      const res = await fetchApi(`/rm-store/suppliers/${approveTarget.id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({
          approvedSupplierReportFile: approveReportFile.data,
          approvedSupplierReportFileName: approveReportFile.fileName,
        }),
      });
      setApproveTarget(null);
      setApproveReportFile(null);
      setSuccessMsg(`Supplier approved! Code updated to ${res.supplierCode} (serial preserved).`);
      setTab('ASUP');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Approval failed');
    } finally {
      setSaving(false);
    }
  };

  const handleBlock = async (s: any) => {
    const reason = prompt(`Block supplier "${s.name}" (${s.supplierCode})?\nEnter mandatory blocking reason:`);
    if (!reason || !reason.trim()) return;
    try {
      const res = await fetchApi(`/rm-store/suppliers/${s.id}/block`, { method: 'PATCH', body: JSON.stringify({ reason: reason.trim() }) });
      setSuccessMsg(`Supplier blocked → ${res.supplierCode} (removed from new PR/PO dropdowns).`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Block failed');
    }
  };

  const handleUnblock = async (s: any) => {
    const remark = prompt(`Admin Unblock "${s.name}" (${s.supplierCode})?\nEnter remark:`) || 'Unblocked by Admin';
    try {
      const res = await fetchApi(`/rm-store/suppliers/${s.id}/unblock`, { method: 'PATCH', body: JSON.stringify({ remark }) });
      setSuccessMsg(`Supplier unblocked → ${res.supplierCode}.`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Unblock failed');
    }
  };

  const handleGenerateReport = async () => {
    setError('');
    try {
      const res = await fetchApi('/rm-store/suppliers/performance-reports/generate', {
        method: 'POST',
        body: JSON.stringify({ reportMonth }),
      });
      setSuccessMsg(`Generated ${res.count} monthly performance report(s) for ${res.reportMonth}.`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Report generation failed');
    }
  };

  const saveWeights = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/suppliers/score-config', {
        method: 'PATCH',
        body: JSON.stringify({ weights: weightDrafts.map((w) => ({ paramKey: w.paramKey, weightPct: Number(w.weightPct) })) }),
      });
      setShowWeights(false);
      setSuccessMsg('Scoring weightages updated.');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Weight update failed');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setModalError('');
    try {
      const payload: any = { ...editForm };
      Object.entries(editFiles).forEach(([k, v]) => {
        payload[`${k}File`] = v.data;
        payload[`${k}FileName`] = v.fileName;
      });
      await fetchApi(`/rm-store/suppliers/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      setEditing(null);
      setEditFiles({});
      setSuccessMsg(`Updated supplier ${editing.supplierCode}.`);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      setDetail(await fetchApi(`/rm-store/suppliers/${id}`));
    } catch (err: any) {
      setError(err?.message || 'Failed to load supplier detail');
    }
  };

  const rsupList = rows.filter((r) => (r.approvalStatus || 'ASUP') === 'RSUP');
  const asupList = rows.filter((r) => (r.approvalStatus || 'ASUP') === 'ASUP');
  const bsupList = rows.filter((r) => r.approvalStatus === 'BSUP');
  const activeList = tab === 'RSUP' ? rsupList : tab === 'BSUP' ? bsupList : asupList;

  const handleExportSuppliersExcel = () => {
    const fmtD = (v?: string | null) => (v ? new Date(v).toISOString().slice(0, 10) : '');
    exportRowsToExcelCsv(
      `rm-suppliers-master-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Supplier Code',
        'Status',
        'Supplier Name',
        'Contact Person',
        'Phone',
        'Email',
        'GST Number',
        'MSME Number',
        'Address',
        'ISO Expiry',
        'EMS Expiry',
        'IATF Expiry',
        'RoHS Expiry',
        'REACH Expiry',
        'Supplied Items Count',
        'Gate Entries Count',
        'Block Reason',
        'Registration Year',
        'Approval Year',
        'Created Date',
      ],
      rows.map((s) => [
        s.supplierCode || '',
        s.approvalStatus || 'ASUP',
        s.name || '',
        s.contactPerson || '',
        s.phone || '',
        s.email || '',
        s.gstNo || '',
        s.msmeNo || '',
        s.address || '',
        fmtD(s.isoExpiryDate),
        fmtD(s.emsExpiryDate),
        fmtD(s.iatfExpiryDate),
        fmtD(s.rohsExpiryDate),
        fmtD(s.reachExpiryDate),
        (s._count?.suppliedItems || 0) + (s._count?.preferredItems || 0),
        s._count?.gateEntries || 0,
        s.blockReason || '',
        s.registrationYear || '',
        s.approvalYear || '',
        fmtD(s.createdAt),
      ]),
    );
  };

  const handleDeleteSupplier = async (sup: any) => {
    if (!confirm(`Delete supplier "${sup.supplierCode} — ${sup.name}"?\n(Only allowed if supplier has zero Gate Entries, Purchase Requests, Preferred Items, or Rejections. Otherwise use Block.)`)) return;
    setError('');
    setSuccessMsg('');
    try {
      const res: any = await fetchApi(`/rm-store/suppliers/${sup.id}`, { method: 'DELETE' });
      setSuccessMsg(res?.message || `Deleted supplier ${sup.supplierCode}`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const escapeHtml = (val: any) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const getGrade = (score: number) => {
    if (score >= 90) return { grade: 'A+', label: 'Excellent', color: '#047857', bg: '#ecfdf5', border: '#6ee7b7' };
    if (score >= 75) return { grade: 'A', label: 'Good', color: '#1d4ed8', bg: '#eff6ff', border: '#93c5fd' };
    if (score >= 60) return { grade: 'B', label: 'Satisfactory', color: '#b45309', bg: '#fffbeb', border: '#fcd34d' };
    return { grade: 'C', label: 'Needs Improvement', color: '#be123c', bg: '#fff1f2', border: '#fda4af' };
  };

  const formatPeriodLabel = (ym: string) => {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '—';
    const [y, m] = ym.split('-').map(Number);
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 0);
    const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };
    return `${start.toLocaleDateString('en-GB', opts)} to ${end.toLocaleDateString('en-GB', opts)}`;
  };

  const handlePrintSingleReportPdf = (rp: any) => {
    const sup = { ...(rows.find((s) => s.id === rp.supplierId) || {}), ...(rp.supplier || {}) };
    const score = Number(rp.totalScore || 0);
    const g = getGrade(score);
    let breakdown: Record<string, any> = {};
    try {
      breakdown = typeof rp.parameterScoresJson === 'string'
        ? JSON.parse(rp.parameterScoresJson || '{}')
        : (rp.parameterScoresJson || rp.scoreBreakdown || {});
    } catch {
      breakdown = {};
    }
    const weightFor = (k: string, fallback: number) => {
      const cfg = scoreConfigs.find((c) => String(c.paramKey || '').toLowerCase() === k.toLowerCase());
      return Number(cfg?.weightPct ?? fallback);
    };
    const paramRows = [
      { label: '1. Lot Acceptance Rate', metric: `${rp.lotAcceptanceRate ?? 0}% (${rp.lotsAccepted ?? 0} of ${rp.lotsReceived ?? 0} lots accepted)`, weight: weightFor('lot_acceptance_rate', 25), scored: breakdown.lot_acceptance_rate ?? '—' },
      { label: '2. Rejection Percentage', metric: `${rp.rejectionPct ?? 0}% (Rejected: ${rp.qtyRejected ?? 0} / Received: ${rp.qtyReceived ?? 0})`, weight: weightFor('rejection_pct', 20), scored: breakdown.rejection_pct ?? '—' },
      { label: '3. ISO & IATF Certification', metric: `ISO: ${rp.hasIsoValid ? 'Valid' : 'Missing / Expired'} • IATF: ${rp.hasIatfValid ? 'Valid' : 'Missing / Expired'}`, weight: weightFor('iso_iatf_cert', 10), scored: breakdown.iso_iatf_cert ?? '—' },
      { label: '4. Field Failure / Process Disruption', metric: `${rp.fieldFailuresCount ?? 0} issue(s) recorded`, weight: weightFor('field_failure', 15), scored: breakdown.field_failure ?? '—' },
      { label: '5. Short Supply Quantity', metric: `${rp.shortSupplyPct ?? 0}% (Short Qty: ${rp.shortQty ?? 0} / Ordered: ${rp.qtyOrdered ?? 0})`, weight: weightFor('short_quantity', 10), scored: breakdown.short_quantity ?? '—' },
      { label: '6. CAPA Response Rate (If Issue)', metric: `${rp.responseRatePct ?? 100}% (${rp.responsesReceived ?? 0} / ${rp.issuesRaised ?? 0} responded)`, weight: weightFor('response_rate', 10), scored: breakdown.response_rate ?? '—' },
      { label: '7. MTC Report Submission', metric: `${rp.mtcCompliancePct ?? 100}% (${rp.mtcSubmitted ?? 0} / ${rp.deliveriesApplicable ?? 0} submitted)`, weight: weightFor('mtc_submission', 10), scored: breakdown.mtc_submission ?? '—' },
    ];

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Supplier Performance Report - ${escapeHtml(sup.supplierCode || rp.reportMonth)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
    body { margin: 0; color: #0f172a; background: #fff; font-size: 12px; }
    .toolbar { background: #0f172a; color: #fff; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; }
    .toolbar button { background: #2563eb; color: #fff; border: 0; padding: 7px 16px; border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 12px; }
    .page { max-width: 210mm; margin: 0 auto; padding: 18px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    .brand h1 { margin: 0; font-size: 20px; letter-spacing: -0.3px; color: #0f172a; }
    .brand p { margin: 2px 0 0; font-size: 11px; color: #475569; font-weight: 600; }
    .meta { text-align: right; font-size: 11px; color: #334155; }
    .meta .doc { font-size: 13px; font-weight: 800; color: #0f172a; text-transform: uppercase; }
    .grid { display: grid; grid-template-columns: 2fr 1fr; gap: 14px; margin-bottom: 18px; }
    .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; background: #f8fafc; }
    .card h3 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; }
    .info-row { display: grid; grid-template-columns: 110px 1fr; gap: 6px; margin-bottom: 4px; font-size: 11.5px; }
    .info-row .k { color: #64748b; font-weight: 600; }
    .info-row .v { color: #0f172a; font-weight: 700; }
    .score-card { border: 2px solid ${g.border}; background: ${g.bg}; border-radius: 10px; padding: 12px; text-align: center; display: flex; flex-direction: column; justify-content: center; }
    .score-card .lbl { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #475569; }
    .score-card .big { font-size: 36px; font-weight: 900; color: ${g.color}; line-height: 1.05; margin: 4px 0; }
    .score-card .grade { display: inline-block; margin: 4px auto 0; padding: 3px 10px; border-radius: 999px; background: ${g.color}; color: #fff; font-weight: 800; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 9px 10px; text-align: left; font-size: 11.5px; }
    th { background: #0f172a; color: #fff; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.4px; }
    tr:nth-child(even) td { background: #f8fafc; }
    .num { text-align: right; font-family: Consolas, monospace; font-weight: 700; }
    .total-row td { background: #e2e8f0 !important; font-weight: 900; font-size: 12.5px; border-top: 2px solid #0f172a; }
    .legend { margin-top: 12px; padding: 8px 12px; background: #f1f5f9; border-radius: 6px; font-size: 10.5px; color: #475569; }
    .remarks { margin-top: 14px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; min-height: 58px; }
    .remarks .t { font-size: 10.5px; font-weight: 700; text-transform: uppercase; color: #475569; margin-bottom: 4px; }
    .signs { margin-top: 42px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; text-align: center; }
    .sign-line { border-top: 1px solid #334155; padding-top: 6px; font-size: 11px; font-weight: 700; color: #334155; }
    .footer { margin-top: 28px; border-top: 1px dashed #cbd5e1; padding-top: 8px; display: flex; justify-content: space-between; font-size: 10px; color: #64748b; }
    @media print { .toolbar { display: none; } .page { padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <span><strong>R.F. Electrotech ERP</strong> — A4 Supplier Performance Report</span>
    <button onclick="window.print()">Print / Save as A4 PDF</button>
  </div>
  <div class="page">
    <div class="header">
      <div class="brand">
        <h1>R.F. ELECTROTECH</h1>
        <p>Raw Material Store &amp; Quality Assurance • Supplier Evaluation Report</p>
      </div>
      <div class="meta">
        <div class="doc">Monthly Performance Scorecard</div>
        <div>Report Month: <strong>${escapeHtml(rp.reportMonth)}</strong></div>
        <div>Period: ${escapeHtml(formatPeriodLabel(rp.reportMonth))}</div>
        <div>Generated: ${escapeHtml(rp.generatedAt ? formatDateTime(rp.generatedAt) : new Date().toLocaleString('en-IN'))}</div>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <h3>Supplier Details</h3>
        <div class="info-row"><span class="k">Supplier Name</span><span class="v">${escapeHtml(sup.name || '—')}</span></div>
        <div class="info-row"><span class="k">Supplier Code</span><span class="v" style="font-family:Consolas,monospace">${escapeHtml(sup.supplierCode || '—')} (${escapeHtml(sup.approvalStatus || 'ASUP')})</span></div>
        <div class="info-row"><span class="k">Contact Person</span><span class="v">${escapeHtml(sup.contactPerson || '—')} • ${escapeHtml(sup.phone || '—')}</span></div>
        <div class="info-row"><span class="k">Email</span><span class="v">${escapeHtml(sup.email || '—')}</span></div>
        <div class="info-row"><span class="k">GST / MSME</span><span class="v">${escapeHtml(sup.gstNo || '—')} / ${escapeHtml(sup.msmeNo || '—')}</span></div>
        <div class="info-row"><span class="k">Address</span><span class="v">${escapeHtml(sup.address || '—')}</span></div>
      </div>
      <div class="score-card">
        <div class="lbl">Overall Performance Score</div>
        <div class="big">${score.toFixed(1)}<span style="font-size:16px;color:#64748b"> / 100</span></div>
        <div class="grade">Grade ${g.grade} • ${g.label}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:32%">Evaluation Parameter</th>
          <th style="width:42%">Actual Performance Metric</th>
          <th style="width:13%;text-align:right">Weight (%)</th>
          <th style="width:13%;text-align:right">Score</th>
        </tr>
      </thead>
      <tbody>
        ${paramRows
          .map(
            (r) => `<tr>
              <td><strong>${escapeHtml(r.label)}</strong></td>
              <td>${escapeHtml(r.metric)}</td>
              <td class="num">${escapeHtml(r.weight)}%</td>
              <td class="num">${escapeHtml(typeof r.scored === 'number' ? r.scored.toFixed(2) : r.scored)}</td>
            </tr>`,
          )
          .join('')}
        <tr class="total-row">
          <td colspan="2">TOTAL WEIGHTED PERFORMANCE SCORE</td>
          <td class="num">100%</td>
          <td class="num" style="color:${g.color}">${score.toFixed(2)}</td>
        </tr>
      </tbody>
    </table>

    <div class="legend">
      <strong>Rating Scale:</strong> &nbsp; A+ (90–100): Excellent &nbsp;|&nbsp; A (75–89.9): Good &nbsp;|&nbsp; B (60–74.9): Satisfactory &nbsp;|&nbsp; C (&lt;60): Needs Improvement / Corrective Action Required
    </div>

    <div class="remarks">
      <div class="t">QA / Purchase Remarks &amp; Corrective Action Notes</div>
      <div style="font-size:11px;color:#334155">${escapeHtml(rp.remarks || 'Auto-generated monthly supplier performance evaluation based on live RM Store inward, IQC, CAPA, and MTC records.')}</div>
    </div>

    <div class="signs">
      <div class="sign-line">Prepared By (Store / QA)</div>
      <div class="sign-line">Verified By (Purchase HOD)</div>
      <div class="sign-line">Approved By (Management)</div>
    </div>

    <div class="footer">
      <span>R.F. Electrotech ERP • Computer-Generated A4 Supplier Performance Document</span>
      <span>Ref: ${escapeHtml(sup.supplierCode || '')}-${escapeHtml(rp.reportMonth)}</span>
    </div>
  </div>
  <script>setTimeout(() => window.print(), 300);</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=900,height=1000');
    if (!win) {
      setError('Popup blocked! Please allow popups for this site to download A4 PDF report.');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handlePrintAllReportsPdf = () => {
    const filtered = reportMonth ? reports.filter((r) => r.reportMonth === reportMonth) : reports;
    if (filtered.length === 0) {
      setError('No performance reports available for printing.');
      return;
    }
    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>All Suppliers Performance Summary - ${escapeHtml(reportMonth || 'All')}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
    body { margin: 0; color: #0f172a; font-size: 11px; }
    .toolbar { background: #0f172a; color: #fff; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; }
    .toolbar button { background: #2563eb; color: #fff; border: 0; padding: 7px 14px; border-radius: 6px; font-weight: 700; cursor: pointer; }
    .page { padding: 14px; }
    .hdr { display: flex; justify-content: space-between; border-bottom: 3px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 10.5px; }
    th { background: #0f172a; color: #fff; text-transform: uppercase; font-size: 9.5px; }
    .num { text-align: right; font-family: Consolas, monospace; font-weight: 700; }
    @media print { .toolbar { display: none; } .page { padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <span><strong>R.F. Electrotech ERP</strong> — Monthly Supplier Performance Summary (A4)</span>
    <button onclick="window.print()">Print / Save as A4 PDF</button>
  </div>
  <div class="page">
    <div class="hdr">
      <div><h2 style="margin:0">R.F. ELECTROTECH — SUPPLIER PERFORMANCE SUMMARY</h2><div style="font-size:10.5px;color:#475569">Period: ${escapeHtml(reportMonth ? formatPeriodLabel(reportMonth) : 'All Available Months')}</div></div>
      <div style="text-align:right;font-size:10px;color:#475569">Generated: ${escapeHtml(new Date().toLocaleString('en-IN'))}<br/>Total Reports: <strong>${filtered.length}</strong></div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Month</th><th>Code</th><th>Supplier Name</th>
          <th class="num">Lot Accept %</th><th class="num">Rej %</th>
          <th>ISO / IATF</th><th class="num">Short %</th>
          <th class="num">CAPA %</th><th class="num">MTC %</th>
          <th class="num">Total Score</th><th>Grade</th>
        </tr>
      </thead>
      <tbody>
        ${filtered
          .map((rp) => {
            const g = getGrade(Number(rp.totalScore || 0));
            return `<tr>
              <td>${escapeHtml(rp.reportMonth)}</td>
              <td style="font-family:Consolas,monospace;font-weight:700">${escapeHtml(rp.supplier?.supplierCode || '—')}</td>
              <td>${escapeHtml(rp.supplier?.name || '—')}</td>
              <td class="num">${escapeHtml(rp.lotAcceptanceRate)}% (${rp.lotsAccepted}/${rp.lotsReceived})</td>
              <td class="num">${escapeHtml(rp.rejectionPct)}%</td>
              <td>${rp.hasIsoValid ? 'ISO ✓' : 'ISO ✗'} / ${rp.hasIatfValid ? 'IATF ✓' : 'IATF ✗'}</td>
              <td class="num">${escapeHtml(rp.shortSupplyPct)}%</td>
              <td class="num">${escapeHtml(rp.responseRatePct)}%</td>
              <td class="num">${escapeHtml(rp.mtcCompliancePct)}%</td>
              <td class="num" style="color:${g.color}">${Number(rp.totalScore || 0).toFixed(1)}</td>
              <td style="font-weight:800;color:${g.color}">${g.grade} (${g.label})</td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  </div>
  <script>setTimeout(() => window.print(), 300);</script>
</body>
</html>`;
    const win = window.open('', '_blank', 'width=1100,height=780');
    if (!win) {
      setError('Popup blocked! Please allow popups for this site to download A4 PDF report.');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const isExpiring = (dt?: string | null) => {
    if (!dt) return false;
    const days = (new Date(dt).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return days <= 30;
  };

  const filteredItems = items.filter(
    (it) => !itemSearch.trim() || `${it.itemCode} ${it.itemName}`.toLowerCase().includes(itemSearch.trim().toLowerCase()),
  );

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Supplier Master & Performance"
        subtitle="RSUP → ASUP → BSUP workflow • MSME/GST/ISO/EMS/IATF/RoHS/REACH certs • Auto 3rd-of-month scoring report"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportSuppliersExcel}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Excel (CSV)
            </button>
            {isRmSuperAdmin(role) && (
              <button
                type="button"
                onClick={() => {
                  setWeightDrafts(scoreConfigs.map((c) => ({ paramKey: c.paramKey, label: c.label, weightPct: String(c.weightPct) })));
                  setModalError('');
                  setShowWeights(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" /> Score Weights
              </button>
            )}
            {(canRmManageMasters(role) || canRmPurchaseApprove(role)) && (
              <button
                type="button"
                onClick={() => { setModalError(''); setFiles({}); setShowReg(true); }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Register Supplier (RSUP)
              </button>
            )}
          </div>
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="hover:underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => setTab('RSUP')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'RSUP' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-amber-800 border-amber-200'}`}>
            RSUP — Pending ({rsupList.length})
          </button>
          <button type="button" onClick={() => setTab('ASUP')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'ASUP' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-emerald-800 border-emerald-200'}`}>
            ASUP — Approved ({asupList.length})
          </button>
          <button type="button" onClick={() => setTab('BSUP')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'BSUP' ? 'bg-rose-700 text-white border-rose-700' : 'bg-white text-rose-800 border-rose-200'}`}>
            BSUP — Blocked ({bsupList.length})
          </button>
          <button type="button" onClick={() => setTab('REPORTS')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center gap-1 ${tab === 'REPORTS' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
            <Award className="w-3.5 h-3.5" /> Performance Reports ({reports.length})
          </button>
        </div>
        {tab !== 'REPORTS' ? (
          <input placeholder="Search code, name, GST..." value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs min-w-[230px] bg-white" />
        ) : (
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <input type="month" value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
            <button
              type="button"
              onClick={handlePrintAllReportsPdf}
              disabled={reports.length === 0}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 font-semibold hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" /> A4 Summary PDF
            </button>
            {(canRmManageMasters(role) || canRmPurchaseApprove(role)) && (
              <button type="button" onClick={handleGenerateReport} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">
                Generate Month Report
              </button>
            )}
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          {tab !== 'REPORTS' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Code / Status</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Contact &amp; GST/MSME</th>
                  <th className="py-2.5 px-3">Certifications</th>
                  <th className="py-2.5 px-3 text-right">Items / Inwards</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeList.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-3">
                      <div className="font-mono font-bold text-slate-900">{s.supplierCode}</div>
                      <span className={`inline-flex mt-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${RM_STATUS_BADGE[s.approvalStatus || 'ASUP'] || ''}`}>
                        {s.approvalStatus || 'ASUP'}
                      </span>
                      {s.blockReason && <div className="text-[10px] text-rose-700 mt-1 max-w-[160px]">Reason: {s.blockReason}</div>}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      <div className="text-[10px] text-slate-500 max-w-xs truncate">{s.address || '—'}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px]">
                      <div>{s.contactPerson || '—'} • {s.phone || '—'}</div>
                      <div className="text-slate-500">{s.email || '—'}</div>
                      <div className="font-mono text-[10px] text-slate-600">GST: {s.gstNo || '—'} | MSME: {s.msmeNo || '—'}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {(['gst', 'msme', 'iso', 'ems', 'iatf', 'rohs', 'reach'] as const).map((k) => {
                          const url = s[`${k}CertUrl`];
                          const exp = s[`${k}ExpiryDate`];
                          if (!url) return null;
                          const warn = isExpiring(exp);
                          return (
                            <a
                              key={k}
                              href={resolveRmUploadUrl(url)}
                              target="_blank"
                              rel="noreferrer"
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold border ${warn ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-50 text-blue-700 border-slate-200'}`}
                            >
                              {k.toUpperCase()}{exp ? ` (${formatDate(exp)})` : ''} <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          );
                        })}
                        {s.approvedSupplierReportUrl && (
                          <a href={resolveRmUploadUrl(s.approvedSupplierReportUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                            APR REPORT <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {(s._count?.suppliedItems || 0) + (s._count?.preferredItems || 0)} / {s._count?.gateEntries || 0}
                    </td>
                    <td className="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                      <button type="button" onClick={() => openDetail(s.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"><Eye className="w-3 h-3" /> View</button>
                      {isRmSuperAdmin(role) && (
                        <button
                          type="button"
                          title="Edit Supplier (Admin only)"
                          onClick={() => {
                            const toDateInput = (v?: string | null) => (v ? new Date(v).toISOString().slice(0, 10) : '');
                            setEditing(s);
                            setEditFiles({});
                            setEditItemSearch('');
                            setEditForm({
                              name: s.name || '',
                              contactPerson: s.contactPerson || '',
                              phone: s.phone || '',
                              email: s.email || '',
                              gstNo: s.gstNo || '',
                              msmeNo: s.msmeNo || '',
                              address: s.address || '',
                              suppliedItemIds: (s.suppliedItems || []).map((si: any) => si.itemId || si.item?.id).filter(Boolean),
                              isoExpiryDate: toDateInput(s.isoExpiryDate),
                              emsExpiryDate: toDateInput(s.emsExpiryDate),
                              iatfExpiryDate: toDateInput(s.iatfExpiryDate),
                              rohsExpiryDate: toDateInput(s.rohsExpiryDate),
                              reachExpiryDate: toDateInput(s.reachExpiryDate),
                            });
                            setModalError('');
                          }}
                          className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                      )}
                      {canRmPurchaseApprove(role) && (s.approvalStatus || 'ASUP') === 'RSUP' && (
                        <button type="button" onClick={() => { setApproveTarget(s); setApproveReportFile(null); setModalError(''); }} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer">
                          <CheckCircle2 className="w-3 h-3" /> Approve
                        </button>
                      )}
                      {canRmPurchaseApprove(role) && (s.approvalStatus || 'ASUP') === 'ASUP' && (
                        <button type="button" onClick={() => handleBlock(s)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer">
                          <Ban className="w-3 h-3" /> Block
                        </button>
                      )}
                      {isRmSuperAdmin(role) && s.approvalStatus === 'BSUP' && (
                        <button type="button" onClick={() => handleUnblock(s)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-semibold cursor-pointer">
                          <Unlock className="w-3 h-3" /> Unblock
                        </button>
                      )}
                      {isRmSuperAdmin(role) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSupplier(s)}
                          className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete unused supplier (Admin only)"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!isLoading && activeList.length === 0 && (
                  <tr><td colSpan={6} className="py-10 text-center text-slate-400">No suppliers in {tab} list.</td></tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Month</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3 text-right">Lot Accept %</th>
                  <th className="py-2.5 px-3 text-right">Rejection %</th>
                  <th className="py-2.5 px-3 text-center">ISO / IATF</th>
                  <th className="py-2.5 px-3 text-right">Short %</th>
                  <th className="py-2.5 px-3 text-right">CAPA Resp %</th>
                  <th className="py-2.5 px-3 text-right">MTC %</th>
                  <th className="py-2.5 px-3 text-right">Total Score</th>
                  <th className="py-2.5 px-3 text-right">A4 PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reports.map((rp) => (
                  <tr key={rp.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3 font-mono font-bold">{rp.reportMonth}</td>
                    <td className="py-3 px-3"><div className="font-semibold">{rp.supplier?.name}</div><div className="text-[10px] font-mono text-slate-500">{rp.supplier?.supplierCode}</div></td>
                    <td className="py-3 px-3 text-right font-mono">{rp.lotAcceptanceRate}% ({rp.lotsAccepted}/{rp.lotsReceived})</td>
                    <td className="py-3 px-3 text-right font-mono">{rp.rejectionPct}%</td>
                    <td className="py-3 px-3 text-center font-mono text-[10px]">{rp.hasIsoValid ? 'ISO ✓' : 'ISO ✗'} / {rp.hasIatfValid ? 'IATF ✓' : 'IATF ✗'}</td>
                    <td className="py-3 px-3 text-right font-mono">{rp.shortSupplyPct}%</td>
                    <td className="py-3 px-3 text-right font-mono">{rp.responseRatePct}%</td>
                    <td className="py-3 px-3 text-right font-mono">{rp.mtcCompliancePct}%</td>
                    <td className="py-3 px-3 text-right font-mono font-extrabold text-emerald-700">{rp.totalScore} / 100</td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handlePrintSingleReportPdf(rp)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                        title="Download / Print A4 PDF Scorecard"
                      >
                        <FileText className="w-3 h-3" /> PDF (A4)
                      </button>
                    </td>
                  </tr>
                ))}
                {!isLoading && reports.length === 0 && (
                  <tr><td colSpan={10} className="py-10 text-center text-slate-400">No monthly reports generated yet. Auto-runs on the 3rd of every month or click &ldquo;Generate Month Report&rdquo;.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Register Supplier (RSUP) Modal */}
      {showReg && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleRegister} className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] overflow-y-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold">New Supplier Registration (Auto RSUP Code)</h3>
                <p className="text-[11px] text-slate-500">Generates RFRSUPYYNNN automatically. Serial number remains unchanged through ASUP/BSUP.</p>
              </div>
              <button type="button" onClick={() => setShowReg(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1"><span className="font-semibold">Supplier Name *</span><input required value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Contact Person</span><input value={regForm.contactPerson} onChange={(e) => setRegForm({ ...regForm, contactPerson: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Phone</span><input value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Email</span><input type="email" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">GST Number</span><input value={regForm.gstNo} onChange={(e) => setRegForm({ ...regForm, gstNo: e.target.value.toUpperCase() })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" /></label>
              <label className="space-y-1"><span className="font-semibold">MSME Number</span><input value={regForm.msmeNo} onChange={(e) => setRegForm({ ...regForm, msmeNo: e.target.value.toUpperCase() })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" /></label>
              <label className="space-y-1 sm:col-span-2"><span className="font-semibold">Complete Address</span><textarea rows={2} value={regForm.address} onChange={(e) => setRegForm({ ...regForm, address: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <label className="space-y-1"><span className="font-semibold">GST Certificate</span><input type="file" accept="image/*,.pdf" onChange={(e) => setFileField('gstCert', e.target.files?.[0])} className="w-full text-[10px]" /></label>
              <label className="space-y-1"><span className="font-semibold">MSME Certificate</span><input type="file" accept="image/*,.pdf" onChange={(e) => setFileField('msmeCert', e.target.files?.[0])} className="w-full text-[10px]" /></label>
              {CERT_KEYS.map((c) => (
                <div key={c.key} className="space-y-1">
                  <span className="font-semibold">{c.label} &amp; Expiry</span>
                  <div className="flex gap-1.5">
                    <input type="file" accept="image/*,.pdf" onChange={(e) => setFileField(`${c.key}Cert`, e.target.files?.[0])} className="w-full text-[10px]" />
                    <input type="date" value={(regForm as any)[`${c.key}ExpiryDate`]} onChange={(e) => setRegForm({ ...regForm, [`${c.key}ExpiryDate`]: e.target.value })} className="px-2 py-1 border border-slate-200 rounded text-[10px] bg-white" />
                  </div>
                </div>
              ))}
            </div>

            {/* Multi-Material Mapping */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Supplied Materials Mapping ({regForm.suppliedItemIds.length} selected)</span>
                <input placeholder="Search materials..." value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} className="px-2.5 py-1 border border-slate-200 rounded-lg text-[11px]" />
              </div>
              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
                {filteredItems.map((it) => {
                  const checked = regForm.suppliedItemIds.includes(it.id);
                  return (
                    <label key={it.id} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setRegForm((p) => ({
                            ...p,
                            suppliedItemIds: e.target.checked ? [...p.suppliedItemIds, it.id] : p.suppliedItemIds.filter((x) => x !== it.id),
                          }))
                        }
                      />
                      <span className="truncate"><strong className="font-mono">{it.itemCode}</strong> — {it.itemName}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowReg(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Submit Supplier Request'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Approve Supplier Modal */}
      {approveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleApprove} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">Approve Supplier — {approveTarget.supplierCode}</h3>
              <button type="button" onClick={() => setApproveTarget(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <p className="text-slate-600">Approving <strong>{approveTarget.name}</strong> changes code prefix from <strong>RSUP</strong> to <strong>ASUP</strong> while preserving the original serial number.</p>
            <label className="block space-y-1">
              <span className="font-semibold">Attach Approved Supplier Report *</span>
              <input type="file" required accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setApproveReportFile({ data: await fileToBase64(f), fileName: f.name }); } catch { setModalError('Failed to read Approved Supplier Report.'); } }} className="w-full text-[11px]" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setApproveTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">{saving ? 'Approving...' : 'Approve → ASUP'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Scoring Weightages Modal */}
      {showWeights && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={saveWeights} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">Supplier Performance Scoring Weights</h3>
              <button type="button" onClick={() => setShowWeights(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <div className="space-y-2">
              {weightDrafts.map((w, idx) => (
                <div key={w.paramKey} className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">{w.label}</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={w.weightPct}
                    onChange={(e) => setWeightDrafts((prev) => prev.map((x, i) => (i === idx ? { ...x, weightPct: e.target.value } : x)))}
                    className="w-20 px-2 py-1 border border-slate-200 rounded text-right font-mono"
                  />
                </div>
              ))}
              <div className="border-t pt-2 flex justify-between font-bold">
                <span>Total (Must = 100%)</span>
                <span className={Math.abs(weightDrafts.reduce((s, w) => s + Number(w.weightPct || 0), 0) - 100) < 0.01 ? 'text-emerald-700' : 'text-rose-700'}>
                  {weightDrafts.reduce((s, w) => s + Number(w.weightPct || 0), 0)}%
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowWeights(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">Save Weights</button>
            </div>
          </form>
        </div>
      )}

      {/* Full Edit Supplier Modal (MSME, Certs, Expiry & Item Mapping) */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={saveEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] overflow-y-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">Edit Supplier — {editing.supplierCode}</h3>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1"><span className="font-semibold">Name *</span><input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Contact Person</span><input value={editForm.contactPerson} onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Phone</span><input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Email</span><input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">GST No</span><input value={editForm.gstNo} onChange={(e) => setEditForm({ ...editForm, gstNo: e.target.value.toUpperCase() })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" /></label>
              <label className="space-y-1"><span className="font-semibold">MSME No</span><input value={editForm.msmeNo} onChange={(e) => setEditForm({ ...editForm, msmeNo: e.target.value.toUpperCase() })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" /></label>
              <label className="space-y-1 sm:col-span-2"><span className="font-semibold">Address</span><textarea rows={2} value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <label className="space-y-1"><span className="font-semibold">Replace GST Cert</span><input type="file" accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const data = await fileToBase64(f); setEditFiles((p) => ({ ...p, gstCert: { data, fileName: f.name } })); } catch { setModalError('Failed to read GST certificate.'); } }} className="w-full text-[10px]" /></label>
              <label className="space-y-1"><span className="font-semibold">Replace MSME Cert</span><input type="file" accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const data = await fileToBase64(f); setEditFiles((p) => ({ ...p, msmeCert: { data, fileName: f.name } })); } catch { setModalError('Failed to read MSME certificate.'); } }} className="w-full text-[10px]" /></label>
              {CERT_KEYS.map((c) => (
                <div key={c.key} className="space-y-1">
                  <span className="font-semibold">{c.label} &amp; Expiry</span>
                  <div className="flex gap-1.5">
                    <input type="file" accept="image/*,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const data = await fileToBase64(f); setEditFiles((p) => ({ ...p, [`${c.key}Cert`]: { data, fileName: f.name } })); } catch { setModalError(`Failed to read ${c.label}.`); } }} className="w-full text-[10px]" />
                    <input type="date" value={(editForm as any)[`${c.key}ExpiryDate`]} onChange={(e) => setEditForm({ ...editForm, [`${c.key}ExpiryDate`]: e.target.value })} className="px-2 py-1 border border-slate-200 rounded text-[10px] bg-white" />
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Supplied Materials Mapping ({editForm.suppliedItemIds.length} selected)</span>
                <input placeholder="Search materials..." value={editItemSearch} onChange={(e) => setEditItemSearch(e.target.value)} className="px-2.5 py-1 border border-slate-200 rounded-lg text-[11px]" />
              </div>
              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
                {items
                  .filter((it) => !editItemSearch.trim() || `${it.itemCode} ${it.itemName}`.toLowerCase().includes(editItemSearch.trim().toLowerCase()))
                  .map((it) => {
                    const checked = editForm.suppliedItemIds.includes(it.id);
                    return (
                      <label key={it.id} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setEditForm((p) => ({
                              ...p,
                              suppliedItemIds: e.target.checked ? [...p.suppliedItemIds, it.id] : p.suppliedItemIds.filter((x) => x !== it.id),
                            }))
                          }
                        />
                        <span className="truncate"><strong className="font-mono">{it.itemCode}</strong> — {it.itemName}</span>
                      </label>
                    );
                  })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Save Changes'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Detail Modal */}
      {detail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[85vh] overflow-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div><h3 className="text-sm font-bold">{detail.name} ({detail.supplierCode})</h3><p className="text-slate-500">GST: {detail.gstNo || '—'} • MSME: {detail.msmeNo || '—'} • Reg Year: {detail.registrationYear || '—'}</p></div>
              <button type="button" onClick={() => setDetail(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-1.5">Mapped Supplied Materials ({(detail.suppliedItems?.length || 0) + (detail.preferredItems?.length || 0)})</h4>
              <div className="flex flex-wrap gap-1.5">
                {(detail.suppliedItems || []).map((si: any) => <span key={si.id} className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-mono text-[10px]">{si.item?.itemCode} — {si.item?.itemName}</span>)}
                {(detail.preferredItems || []).map((i: any) => <span key={i.id} className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[10px]">{i.itemCode} — {i.itemName}</span>)}
              </div>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-1.5">Recent Inwards ({detail.gateEntries?.length || 0})</h4>
              <table className="w-full text-left border border-slate-200 rounded">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="p-2">Entry</th><th className="p-2">Item</th><th className="p-2 text-right">Qty</th><th className="p-2">Date</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(detail.gateEntries || []).map((g: any) => <tr key={g.id}><td className="p-2 font-mono">{g.entryNo}</td><td className="p-2">{g.item?.itemName}</td><td className="p-2 text-right font-mono">{formatQty(g.receivedQty, g.item?.uom)}</td><td className="p-2">{formatDateTime(g.createdAt)}</td></tr>)}
                  {(detail.gateEntries || []).length === 0 && <tr><td colSpan={4} className="p-3 text-center text-slate-400">No inward entries yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-1.5">Purchase History ({detail.purchaseRequests?.length || 0})</h4>
              <table className="w-full text-left border border-slate-200 rounded">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="p-2">PR No</th><th className="p-2">Material</th><th className="p-2 text-right">Qty</th><th className="p-2">PO / PI</th><th className="p-2">Status</th><th className="p-2">Date</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(detail.purchaseRequests || []).map((pr: any) => <tr key={pr.id}><td className="p-2 font-mono">{pr.prNo}</td><td className="p-2">{pr.item?.itemName || pr.newMaterialName}</td><td className="p-2 text-right font-mono">{formatQty(pr.requestedQty, pr.item?.uom)}</td><td className="p-2 font-mono">{pr.poNo || pr.piNo || '—'}</td><td className="p-2">{pr.status}</td><td className="p-2">{formatDateTime(pr.createdAt)}</td></tr>)}
                  {(detail.purchaseRequests || []).length === 0 && <tr><td colSpan={6} className="p-3 text-center text-slate-400">No purchase requests yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-1.5">Monthly Performance Reports ({detail.performanceReports?.length || 0})</h4>
              <table className="w-full text-left border border-slate-200 rounded">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="p-2">Month</th><th className="p-2 text-right">Accept %</th><th className="p-2 text-right">Rej %</th><th className="p-2 text-right">Short %</th><th className="p-2 text-right">MTC %</th><th className="p-2 text-right">Score</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(detail.performanceReports || []).map((rp: any) => <tr key={rp.id}><td className="p-2 font-mono font-semibold">{rp.reportMonth}</td><td className="p-2 text-right font-mono">{rp.lotAcceptanceRate}%</td><td className="p-2 text-right font-mono">{rp.rejectionPct}%</td><td className="p-2 text-right font-mono">{rp.shortSupplyPct}%</td><td className="p-2 text-right font-mono">{rp.mtcCompliancePct}%</td><td className="p-2 text-right font-mono font-bold text-emerald-700">{rp.totalScore}/100</td></tr>)}
                  {(detail.performanceReports || []).length === 0 && <tr><td colSpan={6} className="p-3 text-center text-slate-400">No monthly reports generated yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
