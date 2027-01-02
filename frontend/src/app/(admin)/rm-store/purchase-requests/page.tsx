'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, Filter, Plus, Trash2, X } from 'lucide-react';
import {
  canRmApprove,
  canRmManageMasters,
  canRmPurchaseApprove,
  formatCurrency,
  formatDateTime,
  formatPendingAge,
  formatQty,
  isRmSuperAdmin,
  RM_PR_PRIORITIES,
  RM_PR_STATUS_OPTIONS,
  RM_PROCESS_DEPARTMENTS,
  RM_PURCHASERS,
  RM_STATUS_BADGE,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { RmItemSelect } from '@/components/rm-store/RmItemSelect';

const EMPTY_FORM = {
  purchaseType: 'EXISTING' as 'EXISTING' | 'NEW',
  itemId: '',
  newMaterialName: '',
  newMaterialSpecs: '',
  newMaterialReason: '',
  departmentName: '',
  requestedByName: '',
  requestedForName: '',
  purchaserName: '',
  supplierId: '',
  requestedQty: '',
  estimatedUnitPrice: '',
  targetDateTime: '',
  priority: 'NORMAL',
  remarks: '',
};

export default function RmPurchaseRequestsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [dashboard, setDashboard] = useState<any>(null);
  const [lookups, setLookups] = useState<any>({ items: [], suppliers: [], departments: [] });
  const [filters, setFilters] = useState({
    status: 'ALL',
    priority: '',
    purchaserName: '',
    departmentName: '',
    requestedByName: '',
    search: '',
    dateFrom: '',
    dateTo: '',
    targetDate: '',
    sortBy: 'PRIORITY',
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [role, setRole] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  // Status update modal
  const [updRow, setUpdRow] = useState<any>(null);
  const [updForm, setUpdForm] = useState({ status: 'UNDER_PROCESS', purchaserName: '', poNo: '', piNo: '', orderedQty: '', remarks: '' });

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
      const [prs, dash, lkp] = await Promise.all([
        fetchApi(`/rm-store/purchase-requests${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/purchase-requests/dashboard'),
        fetchApi('/rm-store/lookups'),
      ]);
      setRows(Array.isArray(prs) ? prs : []);
      setDashboard(dash || null);
      setLookups(lkp || { items: [], suppliers: [], departments: [] });
    } catch (err: any) {
      setError(err?.message || 'Failed to load purchase requests');
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      const res = await fetchApi('/rm-store/purchase-requests', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          requestedQty: Number(form.requestedQty),
          estimatedUnitPrice: form.estimatedUnitPrice ? Number(form.estimatedUnitPrice) : undefined,
          supplierId: form.supplierId || undefined,
          targetDateTime: form.targetDateTime || undefined,
        }),
      });
      setShowCreate(false);
      setForm(EMPTY_FORM);
      setSuccessMsg(`Purchase Request ${res.prNo} submitted.`);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to raise purchase request');
    } finally {
      setSaving(false);
    }
  };

  const submitStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updRow) return;
    setSaving(true);
    setModalError('');
    try {
      await fetchApi(`/rm-store/purchase-requests/${updRow.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...updForm,
          orderedQty: updForm.orderedQty ? Number(updForm.orderedQty) : undefined,
        }),
      });
      setUpdRow(null);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Status update failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePr = async (pr: any) => {
    if (!confirm(`Delete Purchase Request ${pr.prNo}?\n(Only allowed when no Gate Entries are linked to it.)`)) return;
    setError('');
    try {
      await fetchApi(`/rm-store/purchase-requests/${pr.id}`, { method: 'DELETE' });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const priorityMeta = (key?: string) => RM_PR_PRIORITIES.find((p) => p.key === key) || RM_PR_PRIORITIES[3];

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Purchase Requests & PO Tracking"
        subtitle="Existing & New Material requests • 32 depts • 10 purchasers • 5 priorities • Ageing & overdue tracking"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          (canRmManageMasters(role) || canRmPurchaseApprove(role)) && (
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setForm({ ...EMPTY_FORM, requestedByName: localStorage.getItem('userName') || '' });
                setShowCreate(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Raise Purchase Request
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

      {/* PR Dashboard Strip (Clean Minimalist Enterprise Cards) */}
      {dashboard && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          {[
            { label: 'Total Requests', hint: 'All submitted', val: dashboard.total, bar: 'bg-slate-600', dot: 'bg-slate-600', valCls: 'text-slate-900' },
            { label: 'Pending', hint: 'Awaiting action', val: dashboard.pending, bar: 'bg-amber-500', dot: 'bg-amber-500', valCls: 'text-slate-900' },
            { label: 'Under Process', hint: 'In procurement', val: dashboard.underProcess, bar: 'bg-blue-600', dot: 'bg-blue-600', valCls: 'text-blue-700' },
            { label: 'Completed', hint: 'Closed / received', val: dashboard.completed, bar: 'bg-emerald-500', dot: 'bg-emerald-500', valCls: 'text-emerald-700' },
            { label: 'Rejected / Cancelled', hint: 'Closed without PO', val: dashboard.rejectedOrCancelled, bar: 'bg-slate-400', dot: 'bg-slate-400', valCls: 'text-slate-700' },
            { label: 'Overdue', hint: 'Past target date', val: dashboard.overdue, bar: dashboard.overdue > 0 ? 'bg-rose-500' : 'bg-slate-300', dot: dashboard.overdue > 0 ? 'bg-rose-500' : 'bg-slate-300', valCls: dashboard.overdue > 0 ? 'text-rose-700' : 'text-slate-700' },
          ].map((k) => (
            <div key={k.label} className="relative overflow-hidden bg-white rounded-lg border border-slate-200 px-3.5 py-2.5 pl-4">
              <span aria-hidden="true" className={`absolute left-0 top-0 bottom-0 w-[3px] ${k.bar}`} />
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${k.dot}`} />
                <span className="text-[10.5px] font-bold uppercase tracking-wide text-slate-600 truncate">{k.label}</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className={`text-[21px] font-mono font-extrabold tabular-nums leading-none ${k.valCls}`}>{k.val}</span>
                <span className="text-[10px] font-medium text-slate-400 truncate">{k.hint}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Filters (Module 11L) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700"><Filter className="w-3.5 h-3.5" /> PR Filters</span>
          <button type="button" onClick={() => setFilters({ status: 'ALL', priority: '', purchaserName: '', departmentName: '', requestedByName: '', search: '', dateFrom: '', dateTo: '', targetDate: '', sortBy: 'PRIORITY' })} className="text-blue-600 font-semibold hover:underline cursor-pointer">Reset</button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          <input placeholder="PR / PO / PI / Material..." value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg">
            <option value="ALL">All Statuses</option>
            {RM_PR_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
          <select value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg">
            <option value="">All Priorities</option>
            {RM_PR_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <select value={filters.purchaserName} onChange={(e) => setFilters({ ...filters, purchaserName: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg">
            <option value="">All Purchasers</option>
            {RM_PURCHASERS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={filters.departmentName} onChange={(e) => setFilters({ ...filters, departmentName: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg">
            <option value="">All Departments</option>
            {RM_PROCESS_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <input placeholder="Requester name..." value={filters.requestedByName} onChange={(e) => setFilters({ ...filters, requestedByName: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <input type="date" title="Created From" value={filters.dateFrom} onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input type="date" title="Created To" value={filters.dateTo} onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <input type="date" title="Target Required Date" value={filters.targetDate} onChange={(e) => setFilters({ ...filters, targetDate: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          <select value={filters.sortBy} onChange={(e) => setFilters({ ...filters, sortBy: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" title="Sort Order">
            <option value="PRIORITY">Sort: Priority (Urgent First)</option>
            <option value="NEWEST">Sort: Newest First</option>
          </select>
        </div>
      </div>

      {/* Priority / Purchaser / Department Breakdowns */}
      {dashboard && dashboard.total > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-[11px]">
          <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5">
            <div className="font-bold text-slate-700 uppercase text-[10px]">Priority-Wise Summary</div>
            <div className="flex flex-wrap gap-1.5">
              {RM_PR_PRIORITIES.map((p) => (
                <button key={p.key} type="button" onClick={() => setFilters({ ...filters, priority: filters.priority === p.key ? '' : p.key })} className={`px-2 py-0.5 rounded border font-semibold cursor-pointer ${p.cls}`}>
                  {p.label}: {dashboard.byPriority?.[p.key] || 0}
                </button>
              ))}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5 max-h-32 overflow-y-auto">
            <div className="font-bold text-slate-700 uppercase text-[10px]">Purchaser-Wise Summary</div>
            <div className="space-y-0.5">
              {Object.entries(dashboard.byPurchaser || {}).map(([name, st]: [string, any]) => (
                <div key={name} className="flex justify-between gap-2">
                  <button type="button" onClick={() => setFilters({ ...filters, purchaserName: filters.purchaserName === name ? '' : name })} className="text-left font-medium text-slate-800 hover:underline truncate cursor-pointer">{name}</button>
                  <span className="font-mono shrink-0 text-slate-600">{st.pending}p / {st.completed}d{st.overdue > 0 ? <span className="text-rose-600 font-bold"> • {st.overdue}!</span> : ''}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5 max-h-32 overflow-y-auto">
            <div className="font-bold text-slate-700 uppercase text-[10px]">Department-Wise Summary</div>
            <div className="space-y-0.5">
              {Object.entries(dashboard.byDepartment || {}).map(([name, st]: [string, any]) => (
                <div key={name} className="flex justify-between gap-2">
                  <button type="button" onClick={() => setFilters({ ...filters, departmentName: filters.departmentName === name ? '' : name })} className="text-left font-medium text-slate-800 hover:underline truncate cursor-pointer">{name}</button>
                  <span className="font-mono shrink-0 text-slate-600">{st.pending}p / {st.completed}d</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">PR No / Age</th>
                <th className="py-2.5 px-3">Material &amp; Type</th>
                <th className="py-2.5 px-3">Dept / Req By / For</th>
                <th className="py-2.5 px-3">Purchaser / Target</th>
                <th className="py-2.5 px-3 text-right">Qty (Req / Recv)</th>
                <th className="py-2.5 px-3">PO / PI Ref</th>
                <th className="py-2.5 px-3 text-center">Priority / Status</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const pm = priorityMeta(r.priority);
                const isClosed = ['COMPLETED', 'RECEIVED', 'REJECTED', 'CANCELLED'].includes(r.status);
                return (
                  <tr key={r.id} className={`hover:bg-slate-50 align-top ${r.isOverdue ? 'bg-rose-50/40' : ''}`}>
                    <td className="py-3 px-3">
                      <div className="font-mono font-bold">{r.prNo}</div>
                      <div className="text-[10px] text-slate-500">{formatDateTime(r.createdAt)}</div>
                      <div className={`text-[10px] font-semibold mt-0.5 ${r.isOverdue ? 'text-rose-700' : 'text-slate-600'}`}>
                        Age: {r.pendingDuration?.label || formatPendingAge(r.createdAt)}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{r.item?.itemName || r.newMaterialName}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {r.purchaseType === 'NEW' ? 'NEW MATERIAL' : r.item?.itemCode || 'EXISTING'}
                      </div>
                      {r.newMaterialReason && <div className="text-[10px] text-slate-600 max-w-[220px]">Reason: {r.newMaterialReason}</div>}
                    </td>
                    <td className="py-3 px-3 text-[11px]">
                      <div className="font-semibold">{r.departmentName || r.department?.name || '—'}</div>
                      <div>By: {r.requestedByName || r.requestedBy?.name || '—'}</div>
                      <div className="text-slate-500">For: {r.requestedForName || '—'}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px]">
                      <div className="font-semibold">{r.purchaserName || 'Unassigned'}</div>
                      <div className={r.isOverdue ? 'text-rose-700 font-bold inline-flex items-center gap-0.5' : 'text-slate-500'}>
                        {r.isOverdue && <AlertTriangle className="w-3 h-3" />}
                        {r.priority === 'ANYTIME' ? 'Anytime' : r.targetDateTime ? formatDateTime(r.targetDateTime) : '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      <div className="font-bold">{formatQty(r.requestedQty, r.item?.uom)}</div>
                      <div className="text-[10px] text-emerald-700">Recv: {r.receivedQty || 0} / {r.orderedQty || r.requestedQty}</div>
                      <div className="text-[10px] text-slate-500">{formatCurrency(r.estimatedCost)}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px]">
                      <div>PO: {r.poNo || '—'}</div>
                      <div>PI: {r.piNo || '—'}</div>
                    </td>
                    <td className="py-3 px-3 text-center space-y-1">
                      <div><span className={`inline-flex px-1.5 py-0.5 rounded text-[9px] font-bold border ${pm.cls}`}>{pm.label}</span></div>
                      <div><span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold border ${RM_STATUS_BADGE[r.status] || ''}`}>{r.status.replace(/_/g, ' ')}</span></div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap space-x-1">
                      {!isClosed && (canRmApprove(role) || canRmManageMasters(role) || canRmPurchaseApprove(role)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setUpdRow(r);
                            setUpdForm({
                              status: r.status === 'PENDING' ? 'ASSIGNED_TO_PURCHASER' : r.status,
                              purchaserName: r.purchaserName || '',
                              poNo: r.poNo || '',
                              piNo: r.piNo || '',
                              orderedQty: String(r.orderedQty || r.requestedQty || ''),
                              remarks: r.remarks || '',
                            });
                            setModalError('');
                          }}
                          className="px-2.5 py-1 rounded bg-slate-900 text-white text-[10px] font-semibold cursor-pointer"
                        >
                          Update
                        </button>
                      )}
                      {isRmSuperAdmin(role) && (
                        <button
                          type="button"
                          onClick={() => handleDeletePr(r)}
                          className="inline-flex items-center p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer align-middle"
                          title="Delete Purchase Request (Admin only)"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!isLoading && rows.length === 0 && (
                <tr><td colSpan={8} className="py-10 text-center text-slate-400">No purchase requests found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Purchase Request Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">New Purchase Request</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setForm({ ...form, purchaseType: 'EXISTING' })} className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${form.purchaseType === 'EXISTING' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
                Existing Material Purchase
              </button>
              <button type="button" onClick={() => setForm({ ...form, purchaseType: 'NEW', itemId: '' })} className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${form.purchaseType === 'NEW' ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-blue-700 border-blue-200'}`}>
                New Material Purchase
              </button>
            </div>

            {form.purchaseType === 'EXISTING' ? (
              <div className="space-y-1">
                <span className="font-semibold">Material from Item Master *</span>
                <RmItemSelect required showStock items={lookups.items || []} value={form.itemId} onChange={(id) => setForm({ ...form, itemId: id })} emptyLabel="Search & Select Item" />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-blue-50/40 border border-blue-200 rounded-xl p-3">
                <label className="space-y-1"><span className="font-semibold">Proposed Material Name *</span><input required value={form.newMaterialName} onChange={(e) => setForm({ ...form, newMaterialName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white" /></label>
                <label className="space-y-1"><span className="font-semibold">Estimated Unit Price (₹)</span><input type="number" step="any" min="0" value={form.estimatedUnitPrice} onChange={(e) => setForm({ ...form, estimatedUnitPrice: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white" /></label>
                <label className="space-y-1 sm:col-span-2"><span className="font-semibold">Specifications / Description *</span><textarea required rows={2} value={form.newMaterialSpecs} onChange={(e) => setForm({ ...form, newMaterialSpecs: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white" /></label>
                <label className="space-y-1 sm:col-span-2"><span className="font-semibold text-blue-950">Why is This Material Required? *</span><textarea required rows={2} value={form.newMaterialReason} onChange={(e) => setForm({ ...form, newMaterialReason: e.target.value })} className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-white" /></label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1"><span className="font-semibold">Requested Quantity *</span><input type="number" step="any" min="0.01" required value={form.requestedQty} onChange={(e) => setForm({ ...form, requestedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1">
                <span className="font-semibold">Department (32) *</span>
                <select required value={form.departmentName} onChange={(e) => setForm({ ...form, departmentName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Department</option>
                  {RM_PROCESS_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <label className="space-y-1"><span className="font-semibold">Requested By *</span><input required value={form.requestedByName} onChange={(e) => setForm({ ...form, requestedByName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Requested For *</span><input required value={form.requestedForName} onChange={(e) => setForm({ ...form, requestedForName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1">
                <span className="font-semibold">Purchaser Name (10)</span>
                <select value={form.purchaserName} onChange={(e) => setForm({ ...form, purchaserName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Unassigned</option>
                  {RM_PURCHASERS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Priority *</span>
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  {RM_PR_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Required By / Target Date &amp; Time {form.priority === 'ANYTIME' ? '(Optional)' : ''}</span>
                <input type="datetime-local" value={form.targetDateTime} onChange={(e) => setForm({ ...form, targetDateTime: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Supplier (Blocked BSUP excluded)</span>
                <select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Auto / Preferred</option>
                  {(lookups.suppliers || []).map((s: any) => <option key={s.id} value={s.id}>{s.supplierCode} — {s.name}</option>)}
                </select>
              </label>
            </div>
            <label className="block space-y-1"><span className="font-semibold">Remarks</span><textarea rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Submitting...' : 'Submit PR'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Status Update Modal */}
      {updRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitStatusUpdate} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">Update PR — {updRow.prNo}</h3>
              <button type="button" onClick={() => setUpdRow(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{modalError}</div>}
            <label className="block space-y-1">
              <span className="font-semibold">Status *</span>
              <select value={updForm.status} onChange={(e) => setUpdForm({ ...updForm, status: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                {RM_PR_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Assign Purchaser</span>
              <select value={updForm.purchaserName} onChange={(e) => setUpdForm({ ...updForm, purchaserName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                <option value="">Unassigned</option>
                {RM_PURCHASERS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1"><span className="font-semibold">PO Number</span><input value={updForm.poNo} onChange={(e) => setUpdForm({ ...updForm, poNo: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" /></label>
              <label className="space-y-1"><span className="font-semibold">PI Number</span><input value={updForm.piNo} onChange={(e) => setUpdForm({ ...updForm, piNo: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" /></label>
            </div>
            <label className="block space-y-1"><span className="font-semibold">Ordered Quantity</span><input type="number" step="any" min="0" value={updForm.orderedQty} onChange={(e) => setUpdForm({ ...updForm, orderedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1"><span className="font-semibold">Remarks</span><textarea rows={2} value={updForm.remarks} onChange={(e) => setUpdForm({ ...updForm, remarks: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setUpdRow(null)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Save Update'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
