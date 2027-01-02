'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Eye,
  FileText,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Trash2,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import { RmItemSelect } from '@/components/rm-store/RmItemSelect';
import {
  canRmEditGateEntry,
  canRmPurchaseApprove,
  canRmVerifyStore,
  fileToBase64,
  formatDate,
  formatDateTime,
  formatPendingAge,
  formatQty,
  isRmIqcRequiredCategory,
  isRmSuperAdmin,
  resolveRmUploadUrl,
  RM_OVERALL_STATUS_LABEL,
  RM_STATUS_BADGE,
  RM_TRANSPORT_MODES,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';

interface GateLineDraft {
  key: string;
  categoryFilter: string;
  itemId: string;
  receivedQty: string;
  unitPrice: string;
  batchNo: string;
  mfgDate: string;
  expiryDate: string;
  photos: Array<{ data: string; fileName: string }>;
}

function makeLineDraft(): GateLineDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    categoryFilter: '',
    itemId: '',
    receivedQty: '',
    unitPrice: '',
    batchNo: '',
    mfgDate: '',
    expiryDate: '',
    photos: [],
  };
}

const AUDIT_ACTION_LABEL: Record<string, string> = {
  GATE_ENTRY_CREATED: 'Gate Entry Created (Security)',
  STORE_VERIFIED_PASS: 'Store Verification Passed',
  STORE_VERIFIED_ISSUE: 'Issue Flagged → Purchase Approval',
  DIRECT_STORE_POSTED: 'Direct Store Stock Posted (IQC Skipped)',
  PURCHASE_HOLD: 'Purchase Team: Placed on HOLD',
  PURCHASE_REJECTED: 'Purchase Team: Rejection Approved',
  PURCHASE_PASS_UNDER_DEVIATION: 'Purchase Team: Pass Under Deviation',
  IQC_APPROVED: 'IQC Approved',
  IQC_REJECTED: 'IQC Rejected',
  IQC_HOLD: 'IQC Hold',
};

const OVERALL_STATUS_OPTIONS = [
  'ALL',
  'NEW_GATE_ENTRY',
  'PENDING_VERIFICATION',
  'ON_HOLD',
  'REJECTED',
  'PASSED',
  'PASS_UNDER_DEVIATION',
];

export default function RmGateEntryPage() {
  const [entries, setEntries] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [openPoPiList, setOpenPoPiList] = useState<any[]>([]);

  const [dateFilter, setDateFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [itemFilter, setItemFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [routingFilter, setRoutingFilter] = useState('ALL');
  const [purchaseFilter, setPurchaseFilter] = useState('ALL');

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [role, setRole] = useState('');
  const [userName, setUserName] = useState('');

  // Create Gate Entry modal
  const [showCreate, setShowCreate] = useState(false);
  const [headerForm, setHeaderForm] = useState({
    orderType: 'WITHOUT_PO_PI' as 'WITHOUT_PO_PI' | 'WITH_PO' | 'WITH_PI',
    purchaseRequestId: '',
    poRefNo: '',
    piRefNo: '',
    supplierId: '',
    companyName: '',
    invoiceNo: '',
    orderedBy: '',
    transportMode: '',
    vehicleNumber: '',
    deliveredBy: '',
    sentBy: '',
  });
  const [invoiceFile, setInvoiceFile] = useState<{ data: string; fileName: string } | null>(null);
  const [lineDrafts, setLineDrafts] = useState<GateLineDraft[]>([
    {
      key: 'init-1',
      categoryFilter: '',
      itemId: '',
      receivedQty: '',
      unitPrice: '',
      batchNo: '',
      mfgDate: '',
      expiryDate: '',
      photos: [],
    },
  ]);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  // Store Verification modal (line-scoped)
  const [verifyTarget, setVerifyTarget] = useState<{ entry: any; line: any } | null>(null);
  const [verifyForm, setVerifyForm] = useState({
    storeVerifiedQty: '',
    poInvoiceMatch: true,
    manualIssueFlag: false,
    qtyMismatchRemark: '',
    hasDamage: false,
    damageRemark: '',
    hasPoorPackaging: false,
    packagingRemark: '',
    storeVerifiedByName: '',
    storeVerifiedContact: '',
  });
  const [damagePhoto, setDamagePhoto] = useState<{ data: string; fileName: string } | null>(null);
  const [packagingPhoto, setPackagingPhoto] = useState<{ data: string; fileName: string } | null>(null);

  // Purchase Approval modal (line-scoped)
  const [approvalTarget, setApprovalTarget] = useState<{ entry: any; line: any } | null>(null);
  const [approvalDecision, setApprovalDecision] = useState<'HOLD' | 'REJECTED' | 'PASS_UNDER_DEVIATION'>('HOLD');
  const [approvalRemarks, setApprovalRemarks] = useState('');

  // Unified Detail modal
  const [detailEntry, setDetailEntry] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    setUserName(localStorage.getItem('userName') || '');
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('status')) setStatusFilter(sp.get('status')!.toUpperCase());
    if (sp.get('purchaseApprovalStatus')) setPurchaseFilter(sp.get('purchaseApprovalStatus')!.toUpperCase());
    if (sp.get('routingType')) setRoutingFilter(sp.get('routingType')!.toUpperCase());
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (dateFilter) qs.set('date', dateFilter);
      if (monthFilter) qs.set('month', monthFilter);
      if (categoryFilter) qs.set('categoryId', categoryFilter);
      if (itemFilter) qs.set('itemId', itemFilter);
      if (statusFilter && statusFilter !== 'ALL') qs.set('overallStatus', statusFilter);
      if (routingFilter && routingFilter !== 'ALL') qs.set('routingType', routingFilter);
      if (purchaseFilter && purchaseFilter !== 'ALL') qs.set('purchaseApprovalStatus', purchaseFilter);

      const [rows, lookups, poPi] = await Promise.all([
        fetchApi(`/rm-store/gate-entries${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/lookups'),
        fetchApi('/rm-store/purchase-requests/open-po-pi'),
      ]);
      setEntries(Array.isArray(rows) ? rows : []);
      setItems(lookups?.items || []);
      setCategories(lookups?.categories || []);
      setSuppliers(lookups?.suppliers || []);
      setOpenPoPiList(Array.isArray(poPi) ? poPi : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load gate entries');
    } finally {
      setIsLoading(false);
    }
  }, [dateFilter, monthFilter, categoryFilter, itemFilter, statusFilter, routingFilter, purchaseFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const itemById = useMemo(() => {
    const m = new Map<string, any>();
    for (const it of items) m.set(it.id, it);
    return m;
  }, [items]);

  const kpiCounts = useMemo(() => {
    let pendingVerify = 0;
    let pendingPurchase = 0;
    let onHold = 0;
    let rejected = 0;
    let passed = 0;
    let deviation = 0;
    for (const en of entries) {
      const lines = en.items?.length ? en.items : [en];
      for (const li of lines) {
        if (li.storeStatus === 'PENDING') pendingVerify++;
        if (li.purchaseApprovalStatus === 'PENDING') pendingPurchase++;
        if (li.overallStatus === 'ON_HOLD') onHold++;
        if (li.overallStatus === 'REJECTED') rejected++;
        if (li.overallStatus === 'PASSED') passed++;
        if (li.overallStatus === 'PASS_UNDER_DEVIATION') deviation++;
      }
    }
    return { pendingVerify, pendingPurchase, onHold, rejected, passed, deviation };
  }, [entries]);

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg((prev) => (prev === msg ? '' : prev)), 4000);
  };

  const itemNeedsIqc = (it?: any) =>
    it && typeof it.iqcRequired === 'boolean' ? it.iqcRequired : isRmIqcRequiredCategory(it?.category?.code);

  const openCreateModal = () => {
    setModalError('');
    setHeaderForm({
      orderType: 'WITHOUT_PO_PI',
      purchaseRequestId: '',
      poRefNo: '',
      piRefNo: '',
      supplierId: '',
      companyName: '',
      invoiceNo: '',
      orderedBy: '',
      transportMode: '',
      vehicleNumber: '',
      deliveredBy: '',
      sentBy: '',
    });
    setInvoiceFile(null);
    setLineDrafts([makeLineDraft()]);
    setShowCreate(true);
  };

  const updateLineDraft = (key: string, patch: Partial<GateLineDraft>) => {
    setLineDrafts((prev) => prev.map((ln) => (ln.key === key ? { ...ln, ...patch } : ln)));
  };

  const handleLinePhotoUpload = async (key: string, files: FileList | null) => {
    if (!files) return;
    try {
      const selected = Array.from(files).slice(0, 2);
      const converted = await Promise.all(selected.map(async (f) => ({ data: await fileToBase64(f), fileName: f.name })));
      updateLineDraft(key, { photos: converted });
    } catch {
      setModalError('Failed to read material photograph. Please select a valid image file.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');

    if (!headerForm.supplierId) {
      setModalError('Please select a Supplier.');
      return;
    }
    if (!headerForm.transportMode) {
      setModalError('Transport Mode is mandatory.');
      return;
    }
    if (!invoiceFile) {
      setModalError('Invoice Copy attachment is mandatory to submit a Gate Entry.');
      return;
    }

    for (let i = 0; i < lineDrafts.length; i++) {
      const ln = lineDrafts[i];
      const it = itemById.get(ln.itemId);
      if (!it) {
        setModalError(`Material #${i + 1}: Please select a material from Item Master.`);
        return;
      }
      if (!ln.receivedQty || Number(ln.receivedQty) <= 0) {
        setModalError(`Material #${i + 1} (${it.itemCode}): Received Quantity must be greater than zero.`);
        return;
      }
      if (ln.photos.length === 0) {
        setModalError(`Material #${i + 1} (${it.itemCode}): Material Photograph (1–2 images) is mandatory.`);
        return;
      }
      if (it.hasExpiryCondition && (!ln.mfgDate || !ln.expiryDate)) {
        setModalError(`Material #${i + 1} (${it.itemCode}): Both Manufacturing Date and Expiry Date are mandatory (Expiry Condition = YES).`);
        return;
      }
      if (ln.mfgDate && ln.expiryDate && ln.expiryDate < ln.mfgDate) {
        setModalError(`Material #${i + 1} (${it.itemCode}): Expiry Date cannot be before Manufacturing Date.`);
        return;
      }
    }

    setSaving(true);
    try {
      const created = await fetchApi('/rm-store/gate-entries', {
        method: 'POST',
        body: JSON.stringify({
          ...headerForm,
          invoiceFile: invoiceFile.data,
          invoiceFileName: invoiceFile.fileName,
          items: lineDrafts.map((ln) => ({
            itemId: ln.itemId,
            receivedQty: Number(ln.receivedQty),
            unitPrice: ln.unitPrice !== '' ? Number(ln.unitPrice) : undefined,
            batchNo: ln.batchNo || undefined,
            mfgDate: ln.mfgDate || undefined,
            expiryDate: ln.expiryDate || undefined,
            photos: ln.photos,
          })),
        }),
      });
      setShowCreate(false);
      flashSuccess(`Created Gate Entry ${created.entryNo} (${lineDrafts.length} material line(s)). Sent to Store Verification.`);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to submit Gate Entry');
    } finally {
      setSaving(false);
    }
  };

  const openVerifyModal = (entry: any, line: any) => {
    setModalError('');
    setVerifyTarget({ entry, line });
    setVerifyForm({
      storeVerifiedQty: String(line.storeVerifiedQty ?? line.receivedQty ?? ''),
      poInvoiceMatch: line.poInvoiceMatch ?? true,
      manualIssueFlag: false,
      qtyMismatchRemark: line.qtyMismatchRemark || '',
      hasDamage: Boolean(line.hasDamage),
      damageRemark: line.damageRemark || '',
      hasPoorPackaging: Boolean(line.hasPoorPackaging),
      packagingRemark: line.packagingRemark || '',
      storeVerifiedByName: line.storeVerifiedByName || userName || '',
      storeVerifiedContact: line.storeVerifiedContact || '',
    });
    setDamagePhoto(null);
    setPackagingPhoto(null);
  };

  const verifyQtyMismatch = useMemo(() => {
    if (!verifyTarget) return false;
    const v = Number(verifyForm.storeVerifiedQty);
    return Number.isFinite(v) && Math.abs(v - Number(verifyTarget.line.receivedQty || 0)) > 0.001;
  }, [verifyTarget, verifyForm.storeVerifiedQty]);

  const verifyWillRaiseIssue = useMemo(
    () => verifyQtyMismatch || !verifyForm.poInvoiceMatch || verifyForm.hasDamage || verifyForm.hasPoorPackaging || verifyForm.manualIssueFlag,
    [verifyQtyMismatch, verifyForm.poInvoiceMatch, verifyForm.hasDamage, verifyForm.hasPoorPackaging, verifyForm.manualIssueFlag],
  );

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setModalError('');

    const vQty = Number(verifyForm.storeVerifiedQty);
    if (!Number.isFinite(vQty) || vQty <= 0) {
      setModalError('Verified Quantity must be greater than zero.');
      return;
    }
    if ((verifyQtyMismatch || verifyForm.manualIssueFlag) && !verifyForm.qtyMismatchRemark.trim()) {
      setModalError(
        verifyForm.manualIssueFlag
          ? 'Remark is mandatory when raising an issue to Purchase Team.'
          : 'Remark is mandatory when Verified Quantity differs from Received Quantity.',
      );
      return;
    }
    if (verifyForm.hasDamage) {
      if (!verifyForm.damageRemark.trim()) {
        setModalError('Damage Remark is mandatory when Any Damage = Yes.');
        return;
      }
      if (!damagePhoto && !verifyTarget.line.damagePhotoUrl) {
        setModalError('Damage Photograph is mandatory when Any Damage = Yes.');
        return;
      }
    }
    if (verifyForm.hasPoorPackaging) {
      if (!verifyForm.packagingRemark.trim()) {
        setModalError('Packaging Remark is mandatory when Poor Packaging = Yes.');
        return;
      }
      if (!packagingPhoto && !verifyTarget.line.packagingPhotoUrl) {
        setModalError('Poor Packaging Photograph is mandatory when Poor Packaging = Yes.');
        return;
      }
    }
    if (!verifyForm.storeVerifiedByName.trim() || !verifyForm.storeVerifiedContact.trim()) {
      setModalError('Verified By (Name) and Contact Number are mandatory.');
      return;
    }

    setSaving(true);
    try {
      const updated = await fetchApi(`/rm-store/gate-entry-items/${verifyTarget.line.id}/store-verify`, {
        method: 'PATCH',
        body: JSON.stringify({
          storeVerifiedQty: vQty,
          poInvoiceMatch: verifyForm.poInvoiceMatch,
          manualIssueFlag: verifyForm.manualIssueFlag,
          qtyMismatchRemark: verifyForm.qtyMismatchRemark,
          hasDamage: verifyForm.hasDamage,
          damageRemark: verifyForm.damageRemark,
          damagePhotoFile: damagePhoto?.data,
          damagePhotoFileName: damagePhoto?.fileName,
          hasPoorPackaging: verifyForm.hasPoorPackaging,
          packagingRemark: verifyForm.packagingRemark,
          packagingPhotoFile: packagingPhoto?.data,
          packagingPhotoFileName: packagingPhoto?.fileName,
          storeVerifiedByName: verifyForm.storeVerifiedByName,
          storeVerifiedContact: verifyForm.storeVerifiedContact,
        }),
      });
      setVerifyTarget(null);
      if (detailEntry?.id === updated.id) setDetailEntry(updated);
      flashSuccess(
        verifyWillRaiseIssue
          ? `Issue recorded for ${verifyTarget.line.item?.itemCode}. Approval request sent to Purchase Team.`
          : itemNeedsIqc(verifyTarget.line.item)
            ? `Verified OK — ${verifyTarget.line.item?.itemCode} auto-routed to IQC Pending.`
            : `Verified OK — ${verifyTarget.line.item?.itemCode} posted directly to Live Store Inventory.`,
      );
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Store verification failed');
    } finally {
      setSaving(false);
    }
  };

  const openApprovalModal = (entry: any, line: any) => {
    setModalError('');
    setApprovalTarget({ entry, line });
    setApprovalDecision(line.purchaseApprovalStatus === 'HOLD' ? 'PASS_UNDER_DEVIATION' : 'HOLD');
    setApprovalRemarks('');
  };

  const handleApprovalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalTarget) return;
    setModalError('');
    if (!approvalRemarks.trim()) {
      setModalError('Remark is mandatory for Hold, Rejection Approved, or Pass Under Deviation.');
      return;
    }

    setSaving(true);
    try {
      const updated = await fetchApi(`/rm-store/gate-entry-items/${approvalTarget.line.id}/purchase-approval`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision: approvalDecision,
          remarks: approvalRemarks.trim(),
        }),
      });
      setApprovalTarget(null);
      if (detailEntry?.id === updated.id) setDetailEntry(updated);
      const label =
        approvalDecision === 'HOLD'
          ? 'Placed ON HOLD (moved to Hold Stock)'
          : approvalDecision === 'REJECTED'
            ? 'REJECTION APPROVED (moved to Rejected Stock)'
            : 'PASS UNDER DEVIATION approved';
      flashSuccess(`${approvalTarget.line.item?.itemCode}: ${label}`);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Purchase approval failed');
    } finally {
      setSaving(false);
    }
  };

  const openDetailModal = async (entryId: string) => {
    setDetailLoading(true);
    setError('');
    try {
      const data = await fetchApi(`/rm-store/gate-entries/${entryId}`);
      setDetailEntry(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load full Gate Entry record');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDelete = async (id: string, entryNo: string, hasPostedStock?: boolean) => {
    const msg = hasPostedStock
      ? `Delete Gate Entry ${entryNo}?\n\nThis entry has posted batch/stock. Admin Delete will safely reverse its batch stock from buckets (only allowed if nothing from this batch was issued/scrapped/extended/rejected in-process) and restore linked PO/PI qty.`
      : `Delete Gate Entry ${entryNo}? (Linked PO/PI qty will be restored automatically if applicable.)`;
    if (!confirm(msg)) return;
    setError('');
    try {
      const res: any = await fetchApi(`/rm-store/gate-entries/${id}`, { method: 'DELETE' });
      if (detailEntry?.id === id) setDetailEntry(null);
      flashSuccess(res?.message || `Deleted Gate Entry ${entryNo}`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  return (
    <div className="min-h-full bg-gradient-to-b from-[#eef3f9] via-[#f4f7fb] to-[#eef2f7]">
      <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
        {/* Executive Hero Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0f172a] to-[#1e293b] shadow-md shadow-slate-900/20 flex items-center justify-center shrink-0 ring-2 ring-white">
              <Warehouse className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] font-extrabold text-slate-900 tracking-tight leading-tight">
                  Store Receipt (Gate Entry)
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#0f172a] text-slate-100 border border-slate-700/80 shadow-sm whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Inward Material Control
                </span>
              </div>
              {/* Workflow Step Strip */}
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold text-slate-500">
                <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200/90 text-slate-700">1. Security Entry</span>
                <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200/90 text-slate-700">2. Store Verification</span>
                <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200/90 text-slate-700">3. Purchase Approval</span>
                <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200/90 text-sky-800">4. Auto Route (RFMS1/3 → IQC • Others → Store)</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {canRmEditGateEntry(role) && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f172a] hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Gate Entry
              </button>
            )}
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200/90 text-slate-700 text-xs font-bold shadow-sm hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-600' : 'text-slate-600'}`} />
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            {error}
          </div>
        )}
        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            {successMsg}
          </div>
        )}

        {/* 6 Clean Minimalist Status KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {[
            {
              label: 'Pending Verify',
              hint: 'Awaiting store check',
              count: kpiCounts.pendingVerify,
              status: 'PENDING_VERIFICATION',
              purchase: 'ALL',
              bar: 'bg-amber-500',
              dot: 'bg-amber-500',
              valCls: 'text-slate-900',
              activeBorder: 'border-amber-500 ring-1 ring-amber-500/25',
            },
            {
              label: 'Purchase Pending',
              hint: 'Decision required',
              count: kpiCounts.pendingPurchase,
              status: 'ALL',
              purchase: 'PENDING',
              bar: 'bg-orange-500',
              dot: 'bg-orange-500',
              valCls: 'text-slate-900',
              activeBorder: 'border-orange-500 ring-1 ring-orange-500/25',
            },
            {
              label: 'On Hold',
              hint: 'Paused lots',
              count: kpiCounts.onHold,
              status: 'ON_HOLD',
              purchase: 'ALL',
              bar: 'bg-yellow-500',
              dot: 'bg-yellow-500',
              valCls: 'text-slate-900',
              activeBorder: 'border-yellow-500 ring-1 ring-yellow-500/25',
            },
            {
              label: 'Rejected',
              hint: 'Declined stock',
              count: kpiCounts.rejected,
              status: 'REJECTED',
              purchase: 'ALL',
              bar: 'bg-rose-500',
              dot: 'bg-rose-500',
              valCls: 'text-rose-700',
              activeBorder: 'border-rose-500 ring-1 ring-rose-500/25',
            },
            {
              label: 'Passed',
              hint: 'Cleared receipts',
              count: kpiCounts.passed,
              status: 'PASSED',
              purchase: 'ALL',
              bar: 'bg-emerald-500',
              dot: 'bg-emerald-500',
              valCls: 'text-emerald-700',
              activeBorder: 'border-emerald-500 ring-1 ring-emerald-500/25',
            },
            {
              label: 'Pass w/ Deviation',
              hint: 'Approved exception',
              count: kpiCounts.deviation,
              status: 'PASS_UNDER_DEVIATION',
              purchase: 'ALL',
              bar: 'bg-teal-500',
              dot: 'bg-teal-500',
              valCls: 'text-teal-700',
              activeBorder: 'border-teal-500 ring-1 ring-teal-500/25',
            },
          ].map((k) => {
            const isActive = k.purchase !== 'ALL' ? purchaseFilter === k.purchase : statusFilter === k.status && purchaseFilter === 'ALL';
            return (
              <button
                key={k.label}
                type="button"
                onClick={() => {
                  if (isActive) {
                    setStatusFilter('ALL');
                    setPurchaseFilter('ALL');
                  } else {
                    setStatusFilter(k.status);
                    setPurchaseFilter(k.purchase);
                  }
                }}
                className={`relative overflow-hidden text-left bg-white rounded-lg border px-3.5 py-2.5 pl-4 transition-colors cursor-pointer ${
                  isActive ? `${k.activeBorder} bg-slate-50/70` : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <span aria-hidden="true" className={`absolute left-0 top-0 bottom-0 w-[3px] ${k.bar}`} />
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${k.dot}`} />
                    <span className="text-[10.5px] font-bold uppercase tracking-wide text-slate-600 truncate">{k.label}</span>
                  </span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className={`text-[22px] font-mono font-extrabold tabular-nums leading-none ${k.valCls}`}>{k.count}</span>
                  <span className="text-[10px] font-medium text-slate-400 truncate">{k.hint}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Clean Labeled Filter Toolbar */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2.5 items-end text-xs">
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Date</span>
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => { setDateFilter(e.target.value); setMonthFilter(''); }}
                className="w-full px-2.5 py-2 border border-slate-200/90 bg-slate-50/70 focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Month</span>
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => { setMonthFilter(e.target.value); setDateFilter(''); }}
                className="w-full px-2.5 py-2 border border-slate-200/90 bg-slate-50/70 focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Category</span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-200/90 bg-slate-50/70 focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} • {c.name}</option>
                ))}
              </select>
            </label>
            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Material</span>
              <RmItemSelect
                items={categoryFilter ? items.filter((i) => i.categoryId === categoryFilter) : items}
                value={itemFilter}
                onChange={setItemFilter}
                emptyLabel="All Items"
                className="w-full"
              />
            </div>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Status</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-200/90 bg-slate-50/70 focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                {OVERALL_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st === 'ALL' ? 'All Statuses' : RM_OVERALL_STATUS_LABEL[st] || st}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Auto Route</span>
              <select
                value={routingFilter}
                onChange={(e) => setRoutingFilter(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-200/90 bg-slate-50/70 focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="ALL">All Routes</option>
                <option value="IQC">Mandatory IQC (RFMS1 / RFMS3)</option>
                <option value="DIRECT_STORE">Direct Store (Others)</option>
              </select>
            </label>
            <div className="flex items-end gap-2">
              <label className="space-y-1 flex-1 min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Purchase</span>
                <select
                  value={purchaseFilter}
                  onChange={(e) => setPurchaseFilter(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-200/90 bg-slate-50/70 focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="ALL">All Decisions</option>
                  <option value="PENDING">Pending Approval</option>
                  <option value="HOLD">Purchase Hold</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="PASS_UNDER_DEVIATION">Deviation</option>
                </select>
              </label>
              {(dateFilter || monthFilter || categoryFilter || itemFilter || statusFilter !== 'ALL' || routingFilter !== 'ALL' || purchaseFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter('');
                    setMonthFilter('');
                    setCategoryFilter('');
                    setItemFilter('');
                    setStatusFilter('ALL');
                    setRoutingFilter('ALL');
                    setPurchaseFilter('ALL');
                  }}
                  className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold hover:bg-rose-100 cursor-pointer shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Main Listing Table — Crisp ERP Grid (Job Cards Style) */}
        <div className="bg-white border border-slate-300 rounded-lg overflow-hidden shadow-xs">
          <div className="px-3.5 py-2 border-b border-slate-300 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-slate-600" />
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">Gate Entry Register</span>
            </div>
            <span className="text-[11px] font-mono font-bold text-slate-500">
              {entries.length} Record{entries.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-bold text-slate-700">
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap min-w-[122px]">Entry No.</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap min-w-[118px]">Date &amp; Time</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 min-w-[155px]">Supplier / Vendor</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 min-w-[130px]">Transport / By</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap min-w-[92px]">Item Code</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 min-w-[210px]">Material Name</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap text-center min-w-[60px]">Cat</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap text-right min-w-[68px]">Recv</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap text-right min-w-[64px]">Ver</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap text-center min-w-[52px]">Unit</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap text-center min-w-[82px]">Route</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap text-center min-w-[92px]">Docs</th>
                  <th className="py-2.5 px-3 border-r border-slate-300 whitespace-nowrap text-center min-w-[112px]">Status</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap min-w-[155px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {entries.map((en) => {
                  const lines: any[] = en.items?.length ? en.items : [null];
                  const hasPostedStock = lines.some(
                    (li) =>
                      li &&
                      (li.directStockPosted ||
                        ['APPROVED', 'REJECTED', 'HOLD'].includes(li.iqcStatus) ||
                        ['HOLD', 'REJECTED', 'PASS_UNDER_DEVIATION'].includes(li.purchaseApprovalStatus)),
                  );
                  const canDelete = isRmSuperAdmin(role);

                  return lines.map((li, lineIdx) => {
                    const isFirst = lineIdx === 0;
                    const rowSpan = lines.length;
                    const needIqc = li?.routingType === 'IQC';
                    const canVerifyLine =
                      li &&
                      canRmVerifyStore(role) &&
                      !li.directStockPosted &&
                      ['NOT_READY', 'PENDING'].includes(li.iqcStatus) &&
                      !['HOLD', 'REJECTED', 'PASS_UNDER_DEVIATION'].includes(li.purchaseApprovalStatus);
                    const canApproveLine =
                      li &&
                      canRmPurchaseApprove(role) &&
                      ['PENDING', 'HOLD'].includes(li.purchaseApprovalStatus) &&
                      !li.directStockPosted;
                    const verMismatch = li && li.storeVerifiedQty != null && Math.abs(li.storeVerifiedQty - li.receivedQty) > 0.001;

                    return (
                      <tr
                        key={li ? li.id : en.id}
                        className={`hover:bg-blue-50/40 transition-colors ${isFirst ? 'border-t border-slate-300' : ''}`}
                      >
                        {isFirst && (
                          <>
                            <td rowSpan={rowSpan} className="py-2 px-3 border-r border-slate-200 align-top whitespace-nowrap bg-slate-50/40">
                              <div className="font-mono font-bold text-slate-900">{en.entryNo}</div>
                              <div className="text-[9.5px] font-semibold text-emerald-700 mt-0.5">Security ✓</div>
                            </td>
                            <td rowSpan={rowSpan} className="py-2 px-3 border-r border-slate-200 align-top whitespace-nowrap text-slate-600 font-medium">
                              {formatDateTime(en.createdAt)}
                            </td>
                            <td rowSpan={rowSpan} className="py-2 px-3 border-r border-slate-200 align-top">
                              <div className="font-bold text-slate-900 leading-tight">{en.companyName || en.supplier?.name || '—'}</div>
                              {en.supplier?.name && en.companyName && en.companyName !== en.supplier.name && (
                                <div className="text-[10px] text-slate-500 mt-0.5">{en.supplier.name}</div>
                              )}
                            </td>
                            <td rowSpan={rowSpan} className="py-2 px-3 border-r border-slate-200 align-top">
                              <div className="text-slate-700 font-medium flex items-center gap-1">
                                <Truck className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{en.transportMode || '—'}</span>
                              </div>
                              {en.vehicleNumber && <div className="text-[10px] font-mono text-slate-500 mt-0.5">{en.vehicleNumber}</div>}
                              <div className="text-[10px] text-slate-500 mt-0.5">By: <span className="font-semibold text-slate-700">{en.deliveredBy || en.broughtBy || '—'}</span></div>
                            </td>
                          </>
                        )}

                        <td className="py-2 px-3 border-r border-slate-200 font-mono font-bold text-slate-800 whitespace-nowrap align-middle">
                          {li?.item?.itemCode || '—'}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 align-middle">
                          <div className="font-semibold text-slate-900 leading-tight">{li?.item?.itemName || '—'}</div>
                          {li && (li.hasDamage || li.hasPoorPackaging || li.poInvoiceMatch === false || li.purchaseApprovalStatus === 'PENDING' || li.iqcStatus === 'PENDING' || li.directStockPosted) && (
                            <div className="mt-0.5 flex flex-wrap gap-1 text-[9.5px] font-bold">
                              {li.hasDamage && <span className="text-rose-600">Damage</span>}
                              {li.hasPoorPackaging && <span className="text-orange-600">Poor Pkg</span>}
                              {li.poInvoiceMatch === false && <span className="text-rose-600">PO Mismatch</span>}
                              {li.purchaseApprovalStatus === 'PENDING' && <span className="text-orange-700">Awaiting Purchase</span>}
                              {li.iqcStatus === 'PENDING' && <span className="text-blue-700">IQC Pending</span>}
                              {li.directStockPosted && <span className="text-emerald-700">In Live Stock</span>}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 border-r border-slate-200 text-center font-mono font-semibold text-slate-600 whitespace-nowrap align-middle">
                          {li?.item?.category?.code || '—'}
                        </td>
                        <td className="py-2 px-3 border-r border-slate-200 text-right font-mono font-bold text-slate-900 whitespace-nowrap align-middle">
                          {li ? formatQty(li.receivedQty) : '—'}
                        </td>
                        <td className={`py-2 px-3 border-r border-slate-200 text-right font-mono font-bold whitespace-nowrap align-middle ${verMismatch ? 'text-rose-600' : li?.storeVerifiedQty != null ? 'text-emerald-700' : 'text-slate-400'}`}>
                          {li?.storeVerifiedQty != null ? formatQty(li.storeVerifiedQty) : '—'}
                        </td>
                        <td className="py-2 px-2 border-r border-slate-200 text-center font-mono font-semibold text-slate-600 whitespace-nowrap align-middle">
                          {li?.item?.uom || '—'}
                        </td>
                        <td className="py-2 px-2 border-r border-slate-200 text-center whitespace-nowrap align-middle">
                          {li ? (
                            <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold border ${needIqc ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-teal-50 text-teal-700 border-teal-200'}`}>
                              {needIqc ? 'IQC' : 'Direct'}
                            </span>
                          ) : '—'}
                        </td>
                        <td className="py-2 px-2 border-r border-slate-200 text-center whitespace-nowrap align-middle">
                          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold">
                            {isFirst && en.invoiceUrl && (
                              <a
                                href={resolveRmUploadUrl(en.invoiceUrl)}
                                target="_blank"
                                rel="noreferrer"
                                className="text-blue-600 hover:underline inline-flex items-center gap-0.5"
                                title={en.invoiceNo ? `Invoice: ${en.invoiceNo}` : 'Open Invoice'}
                              >
                                Inv <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                            {li && (li.photoUrls || []).length > 0 && (
                              <a
                                href={resolveRmUploadUrl(li.photoUrls[0])}
                                target="_blank"
                                rel="noreferrer"
                                className="text-teal-700 hover:underline inline-flex items-center gap-0.5"
                                title="Open Material Photo"
                              >
                                Photo <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                            {!(isFirst && en.invoiceUrl) && !(li && (li.photoUrls || []).length > 0) && (
                              <span className="text-slate-300">—</span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 border-r border-slate-200 text-center whitespace-nowrap align-middle">
                          <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold border ${RM_STATUS_BADGE[li?.overallStatus || en.overallStatus] || ''}`}>
                            {RM_OVERALL_STATUS_LABEL[li?.overallStatus || en.overallStatus] || li?.overallStatus || en.overallStatus}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-center whitespace-nowrap align-middle">
                          <div className="inline-flex items-center gap-1">
                            {canVerifyLine && (
                              <button
                                type="button"
                                onClick={() => openVerifyModal(en, li)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0f172a] text-white text-[10px] font-bold hover:bg-blue-700 cursor-pointer"
                                title={li.storeStatus === 'PENDING' ? 'Store Verify' : 'Re-Verify'}
                              >
                                <ShieldCheck className="w-3 h-3" /> Verify
                              </button>
                            )}
                            {canApproveLine && (
                              <button
                                type="button"
                                onClick={() => openApprovalModal(en, li)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-600 text-white text-[10px] font-bold hover:bg-amber-700 cursor-pointer"
                                title="Purchase Decision"
                              >
                                <Scale className="w-3 h-3" /> Decide
                              </button>
                            )}
                            {isFirst && (
                              <button
                                type="button"
                                onClick={() => openDetailModal(en.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 text-[10px] font-bold transition-colors cursor-pointer"
                                title="View full record & history"
                              >
                                <Eye className="w-3 h-3" /> View
                              </button>
                            )}
                            {isFirst && canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDelete(en.id, en.entryNo, hasPostedStock)}
                                className="p-1 rounded border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                                title={hasPostedStock ? 'Admin Delete & Reverse Stock' : 'Delete Gate Entry (Admin only)'}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  });
                })}
                {!isLoading && entries.length === 0 && (
                  <tr>
                    <td colSpan={14} className="py-12 text-center text-slate-400 font-medium">
                      No Gate Entry records found matching current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

      {/* ── MODAL 1: New Multi-Material Gate Entry (Security ID Only) ── */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Step 1: New Store Receipt (Gate Entry)</h3>
                <p className="text-[11px] text-slate-500">Material Photo, Invoice Copy &amp; Transport Mode are mandatory. Expiry dates become mandatory when configured in Item Master.</p>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {modalError && (
              <div className="sticky top-0 z-10 bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 shadow-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {modalError}
              </div>
            )}

            {/* Order Type Selection (Module 10) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-800">Purchase Order / PI Reference</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Order Type *</span>
                  <select
                    value={headerForm.orderType}
                    onChange={(e) =>
                      setHeaderForm({
                        ...headerForm,
                        orderType: e.target.value as any,
                        purchaseRequestId: '',
                        poRefNo: '',
                        piRefNo: '',
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="WITHOUT_PO_PI">Order Without PO / PI</option>
                    <option value="WITH_PO">Order With PO</option>
                    <option value="WITH_PI">Order With PI</option>
                  </select>
                </label>
                {headerForm.orderType !== 'WITHOUT_PO_PI' && (
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-800">
                      Select {headerForm.orderType === 'WITH_PO' ? 'PO Number' : 'PI Number'} *
                    </span>
                    <select
                      required
                      value={headerForm.purchaseRequestId}
                      onChange={(e) => {
                        const pr = openPoPiList.find((x) => x.id === e.target.value);
                        setHeaderForm({
                          ...headerForm,
                          purchaseRequestId: e.target.value,
                          poRefNo: headerForm.orderType === 'WITH_PO' ? pr?.poNo || pr?.prNo || '' : '',
                          piRefNo: headerForm.orderType === 'WITH_PI' ? pr?.piNo || pr?.prNo || '' : '',
                          supplierId: pr?.supplierId || headerForm.supplierId,
                          companyName: pr?.supplier?.name || headerForm.companyName,
                        });
                        if (pr?.itemId) {
                          const rem = Math.max(0, Number(pr.orderedQty || pr.requestedQty || 0) - Number(pr.receivedQty || 0));
                          setLineDrafts((prev) =>
                            prev.map((ln, idx) =>
                              idx === 0 ? { ...ln, itemId: pr.itemId, receivedQty: rem > 0 ? String(rem) : ln.receivedQty } : ln,
                            ),
                          );
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select open {headerForm.orderType === 'WITH_PO' ? 'PO' : 'PI'}...</option>
                      {openPoPiList
                        .filter((pr) => (headerForm.orderType === 'WITH_PO' ? Boolean(pr.poNo) : Boolean(pr.piNo)))
                        .map((pr) => {
                          const ord = Number(pr.orderedQty || pr.requestedQty || 0);
                          const rec = Number(pr.receivedQty || 0);
                          const rem = Math.max(0, ord - rec);
                          return (
                            <option key={pr.id} value={pr.id}>
                              {headerForm.orderType === 'WITH_PO' ? pr.poNo : pr.piNo} ({pr.prNo}) — {pr.item?.itemCode || pr.newMaterialName} • Rem: {rem}
                            </option>
                          );
                        })}
                    </select>
                  </label>
                )}
              </div>
            </div>

            {/* Transport & Invoice Details */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Transport &amp; Invoice Details</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Transport Mode *</span>
                  <select
                    required
                    value={headerForm.transportMode}
                    onChange={(e) => setHeaderForm({ ...headerForm, transportMode: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Select Transport Mode</option>
                    {RM_TRANSPORT_MODES.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </label>
                {headerForm.transportMode && (
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">Vehicle Number <span className="font-normal text-slate-400">(optional)</span></span>
                    <input
                      value={headerForm.vehicleNumber}
                      onChange={(e) => setHeaderForm({ ...headerForm, vehicleNumber: e.target.value.toUpperCase() })}
                      placeholder="e.g. GJ-01-AB-1234"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono"
                    />
                  </label>
                )}
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Invoice Number</span>
                  <input
                    value={headerForm.invoiceNo}
                    onChange={(e) => setHeaderForm({ ...headerForm, invoiceNo: e.target.value })}
                    placeholder="INV-2026-..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Ordered By</span>
                  <input
                    value={headerForm.orderedBy}
                    onChange={(e) => setHeaderForm({ ...headerForm, orderedBy: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-semibold text-slate-700">Invoice Copy Attachment * <span className="text-rose-600">(Mandatory)</span></span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        setInvoiceFile({ data: await fileToBase64(f), fileName: f.name });
                      } catch {
                        setModalError('Failed to read invoice file.');
                      }
                    }}
                    className="w-full text-[11px] bg-white border border-slate-200 rounded-lg p-1.5"
                  />
                  {invoiceFile && <div className="text-[10px] text-emerald-700 font-semibold">Attached: {invoiceFile.fileName}</div>}
                </label>
              </div>
            </div>

            {/* Materials (Multi-item supported) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Materials ({lineDrafts.length})
                </div>
                <button
                  type="button"
                  onClick={() => setLineDrafts((prev) => [...prev, makeLineDraft()])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-semibold hover:bg-slate-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Another Material
                </button>
              </div>

              {lineDrafts.map((ln, idx) => {
                const selectedItem = itemById.get(ln.itemId);
                const expiryRequired = Boolean(selectedItem?.hasExpiryCondition);
                const needIqc = itemNeedsIqc(selectedItem);
                const filteredItems = ln.categoryFilter ? items.filter((i) => i.categoryId === ln.categoryFilter) : items;

                return (
                  <div key={ln.key} className="border border-slate-200 rounded-xl p-3.5 bg-white space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-700">Material #{idx + 1}</span>
                        {selectedItem && (
                          <>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${needIqc ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-teal-50 text-teal-700 border-teal-200'}`}>
                              {needIqc ? 'Auto-Route: Mandatory IQC' : 'Auto-Route: Direct Store'}
                            </span>
                            {expiryRequired && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                Mfg &amp; Expiry Mandatory
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      {lineDrafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLineDrafts((prev) => prev.filter((x) => x.key !== ln.key))}
                          className="text-rose-600 hover:underline text-[11px] font-semibold cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Filter by Category</span>
                        <select
                          value={ln.categoryFilter}
                          onChange={(e) => updateLineDraft(ln.key, { categoryFilter: e.target.value, itemId: '' })}
                          className="w-full px-2.5 py-2 border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="">All Categories</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>{c.code} • {c.name}</option>
                          ))}
                        </select>
                      </label>
                      <div className="space-y-1 sm:col-span-2">
                        <span className="font-semibold text-slate-700 block">Select Material (Name / Code Search) *</span>
                        <RmItemSelect
                          items={filteredItems}
                          value={ln.itemId}
                          onChange={(val) => updateLineDraft(ln.key, { itemId: val })}
                          emptyLabel="Search & select material"
                          required
                        />
                      </div>

                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Received Qty {selectedItem?.uom ? `(${selectedItem.uom})` : ''} *</span>
                        <div className="flex items-stretch gap-1.5">
                          <input
                            required
                            type="number"
                            min="0.001"
                            step="any"
                            value={ln.receivedQty}
                            onChange={(e) => updateLineDraft(ln.key, { receivedQty: e.target.value })}
                            className="flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-lg"
                          />
                          <div
                            title="Unit from Item Master"
                            className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 font-mono font-bold text-[11px] flex items-center justify-center min-w-[58px] shrink-0"
                          >
                            {selectedItem?.uom || 'UNIT'}
                          </div>
                        </div>
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Batch / Lot No</span>
                        <input
                          value={ln.batchNo}
                          onChange={(e) => updateLineDraft(ln.key, { batchNo: e.target.value })}
                          placeholder="Auto if blank"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Unit Price (₹) <span className="font-normal text-slate-400">(opt)</span></span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={ln.unitPrice}
                          onChange={(e) => updateLineDraft(ln.key, { unitPrice: e.target.value })}
                          placeholder="Defaults to Item Master"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">
                          Manufacturing Date {expiryRequired ? <span className="text-rose-600">*</span> : <span className="font-normal text-slate-400">(opt)</span>}
                        </span>
                        <input
                          type="date"
                          required={expiryRequired}
                          value={ln.mfgDate}
                          onChange={(e) => updateLineDraft(ln.key, { mfgDate: e.target.value })}
                          className={`w-full px-3 py-2 border rounded-lg ${expiryRequired && !ln.mfgDate ? 'border-amber-400 bg-amber-50/40' : 'border-slate-200'}`}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">
                          Expiry Date {expiryRequired ? <span className="text-rose-600">*</span> : <span className="font-normal text-slate-400">(opt)</span>}
                        </span>
                        <input
                          type="date"
                          required={expiryRequired}
                          value={ln.expiryDate}
                          onChange={(e) => updateLineDraft(ln.key, { expiryDate: e.target.value })}
                          className={`w-full px-3 py-2 border rounded-lg ${expiryRequired && !ln.expiryDate ? 'border-amber-400 bg-amber-50/40' : 'border-slate-200'}`}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Material Photo (1–2) * <span className="text-rose-600">(Req)</span></span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={(e) => handleLinePhotoUpload(ln.key, e.target.files)}
                          className="w-full text-[11px] border border-slate-200 rounded-lg p-1.5"
                        />
                        {ln.photos.length > 0 && (
                          <div className="text-[10px] text-emerald-700 font-semibold">{ln.photos.length} photo(s) attached</div>
                        )}
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Material Supplier Details (at end of form per Spec 1.B.6) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Material Supplier Details</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Supplier Master Record *</span>
                  <select
                    required
                    value={headerForm.supplierId}
                    onChange={(e) => {
                      const sup = suppliers.find((s) => s.id === e.target.value);
                      setHeaderForm({
                        ...headerForm,
                        supplierId: e.target.value,
                        companyName: sup?.name || headerForm.companyName,
                        sentBy: sup?.name || headerForm.sentBy,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">{suppliers.length === 0 ? 'No active suppliers — add in Supplier Master' : 'Select Supplier'}</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.supplierCode} — {s.name}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Material Delivered By *</span>
                  <input
                    required
                    value={headerForm.deliveredBy}
                    onChange={(e) => setHeaderForm({ ...headerForm, deliveredBy: e.target.value })}
                    placeholder="Delivery person name"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Company Name *</span>
                  <input
                    required
                    value={headerForm.companyName}
                    onChange={(e) => setHeaderForm({ ...headerForm, companyName: e.target.value })}
                    placeholder="Supplier / courier company"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
                {saving ? 'Submitting...' : 'Submit Gate Entry'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL 2: Store Verification Form (Spec 1.C) ── */}
      {verifyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleVerifySubmit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Step 2: Store Verification — {verifyTarget.entry.entryNo}</h3>
                <p className="text-[11px] text-slate-500">
                  {verifyTarget.line.item?.itemCode} — {verifyTarget.line.item?.itemName} ({verifyTarget.line.item?.category?.code})
                </p>
              </div>
              <button type="button" onClick={() => setVerifyTarget(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {modalError && (
              <div className="sticky top-0 z-10 bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 shadow-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {modalError}
              </div>
            )}

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                Security Received Qty: <strong className="font-mono">{formatQty(verifyTarget.line.receivedQty, verifyTarget.line.item?.uom)}</strong>
              </div>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${itemNeedsIqc(verifyTarget.line.item) ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-teal-50 text-teal-700 border-teal-200'}`}>
                {itemNeedsIqc(verifyTarget.line.item) ? 'Auto-Route: Mandatory IQC' : 'Auto-Route: Direct Store'}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Physically Verified Quantity *</span>
                  <input
                    required
                    type="number"
                    min="0.001"
                    step="any"
                    value={verifyForm.storeVerifiedQty}
                    onChange={(e) => setVerifyForm({ ...verifyForm, storeVerifiedQty: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </label>
                <label className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2 self-end cursor-pointer bg-slate-50">
                  <input
                    type="checkbox"
                    checked={verifyForm.poInvoiceMatch}
                    onChange={(e) => setVerifyForm({ ...verifyForm, poInvoiceMatch: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span className="font-semibold text-slate-800">Material as per PO &amp; Invoice</span>
                </label>
              </div>

              <label className="flex items-center gap-2 border border-orange-200 bg-orange-50/50 rounded-lg px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifyForm.manualIssueFlag}
                  onChange={(e) => setVerifyForm({ ...verifyForm, manualIssueFlag: e.target.checked })}
                  className="w-4 h-4 accent-orange-600"
                />
                <span className="font-semibold text-orange-900">Raise Other Issue / Request Rejection or Hold from Purchase Team</span>
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">
                  Quantity Mismatch / Verification Remark {(verifyQtyMismatch || verifyForm.manualIssueFlag) ? <span className="text-rose-600">* (Mandatory)</span> : <span className="font-normal text-slate-400">(opt)</span>}
                </span>
                <textarea
                  rows={2}
                  required={verifyQtyMismatch || verifyForm.manualIssueFlag}
                  value={verifyForm.qtyMismatchRemark}
                  onChange={(e) => setVerifyForm({ ...verifyForm, qtyMismatchRemark: e.target.value })}
                  placeholder="Enter mismatch details, wrong grade/shade, or store notes..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </label>

              {/* Any Damage */}
              <div className="border border-slate-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Any Damage?</span>
                  <div className="flex items-center gap-2">
                    {[false, true].map((val) => (
                      <button
                        key={String(val)}
                        type="button"
                        onClick={() => setVerifyForm({ ...verifyForm, hasDamage: val })}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          verifyForm.hasDamage === val
                            ? val
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {val ? 'Yes' : 'No'}
                      </button>
                    ))}
                  </div>
                </div>
                {verifyForm.hasDamage && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <label className="space-y-1">
                      <span className="font-semibold text-rose-700">Damage Remark *</span>
                      <input
                        required
                        value={verifyForm.damageRemark}
                        onChange={(e) => setVerifyForm({ ...verifyForm, damageRemark: e.target.value })}
                        placeholder="Describe damage..."
                        className="w-full px-3 py-2 border border-rose-300 rounded-lg"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-rose-700">Damage Photograph *</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            setDamagePhoto({ data: await fileToBase64(f), fileName: f.name });
                          } catch {
                            setModalError('Failed to read damage photograph.');
                          }
                        }}
                        className="w-full text-[11px] border border-rose-300 rounded-lg p-1.5"
                      />
                      {damagePhoto && <div className="text-[10px] text-emerald-700 font-semibold">{damagePhoto.fileName}</div>}
                    </label>
                  </div>
                )}
              </div>

              {/* Poor Packaging */}
              <div className="border border-slate-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Poor Packaging?</span>
                  <div className="flex items-center gap-2">
                    {[false, true].map((val) => (
                      <button
                        key={String(val)}
                        type="button"
                        onClick={() => setVerifyForm({ ...verifyForm, hasPoorPackaging: val })}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          verifyForm.hasPoorPackaging === val
                            ? val
                              ? 'bg-orange-600 text-white border-orange-600'
                              : 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {val ? 'Yes' : 'No'}
                      </button>
                    ))}
                  </div>
                </div>
                {verifyForm.hasPoorPackaging && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <label className="space-y-1">
                      <span className="font-semibold text-orange-700">Packaging Remark *</span>
                      <input
                        required
                        value={verifyForm.packagingRemark}
                        onChange={(e) => setVerifyForm({ ...verifyForm, packagingRemark: e.target.value })}
                        placeholder="Describe packaging issue..."
                        className="w-full px-3 py-2 border border-orange-300 rounded-lg"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-orange-700">Packaging Photograph *</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            setPackagingPhoto({ data: await fileToBase64(f), fileName: f.name });
                          } catch {
                            setModalError('Failed to read packaging photograph.');
                          }
                        }}
                        className="w-full text-[11px] border border-orange-300 rounded-lg p-1.5"
                      />
                      {packagingPhoto && <div className="text-[10px] text-emerald-700 font-semibold">{packagingPhoto.fileName}</div>}
                    </label>
                  </div>
                )}
              </div>

              {/* Verifying Person Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Verified By (Name) *</span>
                  <input
                    required
                    value={verifyForm.storeVerifiedByName}
                    onChange={(e) => setVerifyForm({ ...verifyForm, storeVerifiedByName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Contact Number *</span>
                  <input
                    required
                    value={verifyForm.storeVerifiedContact}
                    onChange={(e) => setVerifyForm({ ...verifyForm, storeVerifiedContact: e.target.value })}
                    placeholder="e.g. 9876543210"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </label>
              </div>

              {/* Live Outcome Preview */}
              <div className={`px-3 py-2.5 rounded-xl border text-[11px] font-semibold ${
                verifyWillRaiseIssue
                  ? 'bg-orange-50 border-orange-200 text-orange-800'
                  : itemNeedsIqc(verifyTarget.line.item)
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}>
                {verifyWillRaiseIssue
                  ? '⚠ Issue detected — status will change to ON HOLD and Approval Request will automatically go to Purchase Team.'
                  : itemNeedsIqc(verifyTarget.line.item)
                    ? '✓ Clean pass — IQC Required item will automatically move to IQC Pending.'
                    : '✓ Clean pass — Direct Store item will skip IQC and post directly to Live Store Inventory.'}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setVerifyTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">Cancel</button>
              <button
                type="submit"
                disabled={saving}
                className={`px-4 py-2 rounded-lg text-white text-xs font-semibold disabled:opacity-50 cursor-pointer ${verifyWillRaiseIssue ? 'bg-orange-600 hover:bg-orange-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
              >
                {saving ? 'Saving...' : verifyWillRaiseIssue ? 'Flag Issue → Send to Purchase' : 'Complete Verification'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL 3: Purchase Team Approval (Hold / Reject / Deviation) ── */}
      {approvalTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleApprovalSubmit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Purchase Approval — {approvalTarget.entry.entryNo}</h3>
                <p className="text-[11px] text-slate-500">{approvalTarget.line.item?.itemCode} — {approvalTarget.line.item?.itemName}</p>
              </div>
              <button type="button" onClick={() => setApprovalTarget(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">{modalError}</div>
            )}

            {/* Issue Summary */}
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 text-xs space-y-1.5">
              <div className="font-bold text-orange-900">Issues Flagged by Store Team:</div>
              <div>Recv: <strong>{approvalTarget.line.receivedQty}</strong> • Verified: <strong>{approvalTarget.line.storeVerifiedQty}</strong> • PO Match: <strong>{approvalTarget.line.poInvoiceMatch === false ? 'NO' : 'YES'}</strong></div>
              {approvalTarget.line.qtyMismatchRemark && <div>Mismatch Remark: {approvalTarget.line.qtyMismatchRemark}</div>}
              {approvalTarget.line.hasDamage && (
                <div className="flex flex-wrap items-center gap-2 text-rose-700 font-semibold">
                  <span>Damage: {approvalTarget.line.damageRemark}</span>
                  {approvalTarget.line.damagePhotoUrl && (
                    <a href={resolveRmUploadUrl(approvalTarget.line.damagePhotoUrl)} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">
                      View Photo <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
              {approvalTarget.line.hasPoorPackaging && (
                <div className="flex flex-wrap items-center gap-2 text-orange-800 font-semibold">
                  <span>Poor Packaging: {approvalTarget.line.packagingRemark}</span>
                  {approvalTarget.line.packagingPhotoUrl && (
                    <a href={resolveRmUploadUrl(approvalTarget.line.packagingPhotoUrl)} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">
                      View Photo <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
              <div className="text-[11px] text-slate-600">
                Verified by: {approvalTarget.line.storeVerifiedByName || '—'} ({approvalTarget.line.storeVerifiedContact || '—'})
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="font-semibold text-slate-700">Select Purchase Decision *</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {([
                  { key: 'HOLD', label: 'Hold', desc: 'Moves to Hold Stock', cls: 'border-amber-400 bg-amber-50 text-amber-900' },
                  { key: 'REJECTED', label: 'Rejection Approved', desc: 'Moves to Rejected Stock', cls: 'border-rose-400 bg-rose-50 text-rose-900' },
                  { key: 'PASS_UNDER_DEVIATION', label: 'Pass Under Deviation', desc: itemNeedsIqc(approvalTarget.line.item) ? 'Routes to IQC w/ tag' : 'Posts Direct Store w/ tag', cls: 'border-teal-400 bg-teal-50 text-teal-900' },
                ] as const).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setApprovalDecision(opt.key)}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      approvalDecision === opt.key ? `${opt.cls} ring-2 ring-slate-900/20` : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold">{opt.label}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Decision Remark * <span className="text-rose-600">(Mandatory)</span></span>
                <textarea
                  required
                  rows={3}
                  value={approvalRemarks}
                  onChange={(e) => setApprovalRemarks(e.target.value)}
                  placeholder="Enter reason for Hold / Rejection / Deviation approval..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setApprovalTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
                {saving ? 'Saving...' : 'Submit Decision'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL 4: Unified Gate Entry Detail & Complete Audit Trail ── */}
      {(detailEntry || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {detailLoading ? 'Loading Gate Entry...' : `Gate Entry Full Record — ${detailEntry?.entryNo}`}
                </h3>
                {detailEntry && (
                  <p className="text-[11px] text-slate-500">
                    {detailEntry.companyName || detailEntry.supplier?.name} • Created {formatDateTime(detailEntry.createdAt)} by {detailEntry.securityBy?.name || 'Security'}
                  </p>
                )}
              </div>
              <button type="button" onClick={() => setDetailEntry(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {detailEntry && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div><div className="text-[10px] text-slate-500 uppercase">Overall Status</div><span className={`inline-flex mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${RM_STATUS_BADGE[detailEntry.overallStatus] || ''}`}>{RM_OVERALL_STATUS_LABEL[detailEntry.overallStatus] || detailEntry.overallStatus}</span></div>
                  <div><div className="text-[10px] text-slate-500 uppercase">Transport / Vehicle</div><div className="font-semibold">{detailEntry.transportMode || '—'} {detailEntry.vehicleNumber ? `• ${detailEntry.vehicleNumber}` : ''}</div></div>
                  <div><div className="text-[10px] text-slate-500 uppercase">Delivered By</div><div className="font-semibold">{detailEntry.deliveredBy || detailEntry.broughtBy || '—'}</div></div>
                  <div>
                    <div className="text-[10px] text-slate-500 uppercase">Invoice</div>
                    {detailEntry.invoiceUrl ? (
                      <a href={resolveRmUploadUrl(detailEntry.invoiceUrl)} target="_blank" rel="noreferrer" className="text-blue-600 font-semibold hover:underline inline-flex items-center gap-0.5">
                        {detailEntry.invoiceNo || 'View Copy'} <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span>{detailEntry.invoiceNo || '—'}</span>
                    )}
                  </div>
                </div>

                {/* Per-Material Cards */}
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-700">Material Verification, Approval &amp; Routing</div>
                  {(detailEntry.items || []).map((li: any) => (
                    <div key={li.id} className="border border-slate-200 rounded-xl p-3.5 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{li.item?.itemCode}</span>
                          <span className="font-semibold text-slate-800">{li.item?.itemName}</span>
                          <span className="text-[10px] text-slate-500">({li.item?.category?.code} • {li.item?.category?.name})</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${RM_STATUS_BADGE[li.routingType] || ''}`}>
                            {li.routingType === 'IQC' ? 'Mandatory IQC' : 'Direct Store'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${RM_STATUS_BADGE[li.overallStatus] || ''}`}>
                            {RM_OVERALL_STATUS_LABEL[li.overallStatus] || li.overallStatus}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <div><span className="text-slate-500">Batch:</span> <strong className="font-mono">{li.batchNo || '—'}</strong></div>
                        <div><span className="text-slate-500">Received:</span> <strong className="font-mono">{formatQty(li.receivedQty, li.item?.uom)}</strong></div>
                        <div><span className="text-slate-500">Mfg Date:</span> <strong>{formatDate(li.mfgDate)}</strong></div>
                        <div><span className="text-slate-500">Expiry Date:</span> <strong>{formatDate(li.expiryDate)}</strong></div>
                      </div>

                      {(li.photoUrls || []).length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="text-slate-500">Material Photos:</span>
                          {li.photoUrls.map((u: string, i: number) => (
                            <a key={i} href={resolveRmUploadUrl(u)} target="_blank" rel="noreferrer" className="text-blue-600 font-semibold hover:underline inline-flex items-center gap-0.5">
                              Photo {i + 1} <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                      )}

                      {/* Store Verification Box */}
                      <div className="bg-slate-50 rounded-lg p-2.5 text-[11px] space-y-1">
                        <div className="font-bold text-slate-800 flex items-center gap-1.5">
                          <ClipboardCheck className="w-3.5 h-3.5 text-slate-500" />
                          Store Verification: {li.storeStatus}
                        </div>
                        {li.storeVerifiedAt ? (
                          <>
                            <div>
                              Verified Qty: <strong className="font-mono">{formatQty(li.storeVerifiedQty, li.item?.uom)}</strong> •
                              PO &amp; Invoice Match: <strong>{li.poInvoiceMatch === false ? 'NO' : 'YES'}</strong> •
                              Damage: <strong className={li.hasDamage ? 'text-rose-600' : ''}>{li.hasDamage ? 'YES' : 'NO'}</strong> •
                              Poor Pkg: <strong className={li.hasPoorPackaging ? 'text-orange-600' : ''}>{li.hasPoorPackaging ? 'YES' : 'NO'}</strong>
                            </div>
                            {li.qtyMismatchRemark && <div>Remark: {li.qtyMismatchRemark}</div>}
                            {li.damageRemark && (
                              <div className="text-rose-700">
                                Damage: {li.damageRemark}{' '}
                                {li.damagePhotoUrl && <a href={resolveRmUploadUrl(li.damagePhotoUrl)} target="_blank" rel="noreferrer" className="underline ml-1">Photo</a>}
                              </div>
                            )}
                            {li.packagingRemark && (
                              <div className="text-orange-700">
                                Packaging: {li.packagingRemark}{' '}
                                {li.packagingPhotoUrl && <a href={resolveRmUploadUrl(li.packagingPhotoUrl)} target="_blank" rel="noreferrer" className="underline ml-1">Photo</a>}
                              </div>
                            )}
                            <div className="text-slate-500">By: {li.storeVerifiedByName || li.storeVerifiedBy?.name} ({li.storeVerifiedContact || '—'}) • {formatDateTime(li.storeVerifiedAt)}</div>
                          </>
                        ) : (
                          <div className="text-slate-500">Pending Store Verification</div>
                        )}
                      </div>

                      {/* Purchase Approval Box */}
                      {li.purchaseApprovalStatus !== 'NOT_REQUIRED' && (
                        <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2.5 text-[11px] space-y-1">
                          <div className="font-bold text-amber-900">Purchase Approval: {li.purchaseApprovalStatus.replace(/_/g, ' ')}</div>
                          {li.purchaseRemark && <div>Remark: {li.purchaseRemark}</div>}
                          {li.purchaseApprovedAt && (
                            <div className="text-amber-800/80">By: {li.purchaseApprovedBy?.name || 'Purchase Team'} • {formatDateTime(li.purchaseApprovedAt)}</div>
                          )}
                        </div>
                      )}

                      {/* Module 2C: 6-Stage Automatic Date & Time Tracking */}
                      <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-2.5 text-[10px] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                        {[
                          { label: '1. Gate Entry', ts: detailEntry.securityCompletedAt || detailEntry.createdAt, waitFrom: null },
                          { label: '2. Store Verify', ts: li.storeVerifiedAt, waitFrom: detailEntry.securityCompletedAt || detailEntry.createdAt },
                          { label: '3. Purchase Appr', ts: li.purchaseApprovedAt, waitFrom: li.purchaseApprovalStatus === 'PENDING' ? li.storeVerifiedAt : null },
                          { label: '4. IQC Inspect', ts: li.iqcInspectedAt, waitFrom: li.iqcStatus === 'PENDING' ? (li.purchaseApprovedAt || li.storeVerifiedAt) : null },
                          { label: '5. Final Approval', ts: li.finalApprovedAt, waitFrom: null },
                          { label: '6. Store Stock', ts: li.storeStockPostedAt, waitFrom: null },
                        ].map((st) => (
                          <div key={st.label} className="bg-white border border-slate-200 rounded px-2 py-1.5">
                            <div className="font-bold text-slate-600">{st.label}</div>
                            {st.ts ? (
                              <div className="text-emerald-700 font-mono mt-0.5">{formatDateTime(st.ts)}</div>
                            ) : st.waitFrom ? (
                              <div className="text-amber-700 font-semibold mt-0.5">Waiting {formatPendingAge(st.waitFrom)}</div>
                            ) : (
                              <div className="text-slate-400 mt-0.5">—</div>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* IQC / Direct Store Result */}
                      <div className="text-[11px] flex flex-wrap items-center gap-3 text-slate-600">
                        <span><strong>IQC:</strong> {li.iqcStatus === 'SKIPPED_DIRECT_STORE' ? 'Skipped (Direct Store)' : li.iqcStatus}</span>
                        {li.iqcStatus !== 'NOT_READY' && li.iqcStatus !== 'SKIPPED_DIRECT_STORE' && li.iqcStatus !== 'PENDING' && (
                          <span className="font-mono">OK: {li.iqcApprovedQty} / Rej: {li.iqcRejectedQty} / Hold: {li.iqcHoldQty}</span>
                        )}
                        {li.iqcReportUrl && (
                          <a href={resolveRmUploadUrl(li.iqcReportUrl)} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-0.5">
                            IQC Report <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Complete Audit Trail */}
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-700">Audit Trail &amp; Approval History</div>
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {(detailEntry.auditLogs || []).map((log: any) => (
                      <div key={log.id} className="p-2.5 text-[11px] flex items-start justify-between gap-3">
                        <div>
                          <div className="font-bold text-slate-800">{AUDIT_ACTION_LABEL[log.action] || log.action}</div>
                          {log.remarks && <div className="text-slate-600 mt-0.5">{log.remarks}</div>}
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {log.actorName || 'User'} ({log.actorRole || '—'})
                            {log.toStatus ? ` • ${RM_OVERALL_STATUS_LABEL[log.fromStatus] || log.fromStatus || '—'} → ${RM_OVERALL_STATUS_LABEL[log.toStatus] || log.toStatus}` : ''}
                          </div>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 whitespace-nowrap">{formatDateTime(log.createdAt)}</div>
                      </div>
                    ))}
                    {(!detailEntry.auditLogs || detailEntry.auditLogs.length === 0) && (
                      <div className="p-4 text-center text-xs text-slate-400">No audit trail entries logged yet.</div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
