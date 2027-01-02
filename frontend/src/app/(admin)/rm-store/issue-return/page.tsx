'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { ArrowUpRight, Filter, RotateCcw, Trash2, X } from 'lucide-react';
import {
  canRmVerifyStore,
  formatDate,
  formatDateTime,
  formatQty,
  isRmSuperAdmin,
  RM_PROCESS_DEPARTMENTS,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { RmItemSelect } from '@/components/rm-store/RmItemSelect';
import { RmHierarchySelect } from '@/components/rm-store/RmHierarchySelect';

export default function RmIssueReturnPage() {
  const [tab, setTab] = useState<'ISSUE' | 'RETURN'>('ISSUE');
  const [issues, setIssues] = useState<any[]>([]);
  const [allIssues, setAllIssues] = useState<any[]>([]);
  const [returns, setReturns] = useState<any[]>([]);
  const [lookups, setLookups] = useState<any>({ items: [], departments: [], categories: [], jobCards: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  // Advanced Issue Filters (Module 4D)
  const [filters, setFilters] = useState({
    issueNo: '',
    date: '',
    dateFrom: '',
    dateTo: '',
    timeFrom: '',
    timeTo: '',
    categoryId: '',
    subCategory1: '',
    subCategory2: '',
    itemId: '',
    departmentId: '',
  });

  // Issue modal state
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueHierarchy, setIssueHierarchy] = useState({ categoryId: '', subCategory1: '', subCategory2: '' });
  const [issueForm, setIssueForm] = useState({
    itemId: '',
    departmentId: '',
    departmentName: '',
    materialGivenTo: '',
    processHodName: '',
    jobCardId: '',
    issuedQty: '',
    remarks: '',
  });

  // Return modal state (Option 1 vs Option 2)
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnMode, setReturnMode] = useState<'BY_ISSUE' | 'DIRECT'>('BY_ISSUE');
  const [issueSearch, setIssueSearch] = useState('');
  const [retForm, setRetForm] = useState({ issueId: '', itemId: '', returnQty: '', returnedByName: '', reason: '' });

  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const [lkp, ret, openIss] = await Promise.all([
        fetchApi('/rm-store/lookups'),
        fetchApi('/rm-store/returns'),
        fetchApi('/rm-store/issues'),
      ]);
      setLookups(lkp || { items: [], departments: [], categories: [], jobCards: [] });
      setReturns(Array.isArray(ret) ? ret : []);
      setAllIssues(Array.isArray(openIss) ? openIss : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load lookups');
    }
  }, []);

  const loadIssues = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v && String(v).trim()) qs.set(k, String(v).trim());
      });
      const iss = await fetchApi(`/rm-store/issues${qs.toString() ? `?${qs}` : ''}`);
      setIssues(Array.isArray(iss) ? iss : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load issues');
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  const loadAll = useCallback(async () => {
    await Promise.all([loadMeta(), loadIssues()]);
  }, [loadMeta, loadIssues]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadIssues();
  }, [loadIssues]);

  // Map 32 predefined process departments to DB department IDs when available
  const deptOptions = useMemo(() => {
    const dbMap = new Map<string, any>();
    for (const d of lookups.departments || []) {
      dbMap.set(String(d.name || '').trim().toUpperCase(), d);
    }
    const merged: Array<{ id: string; name: string }> = [];
    for (const name of RM_PROCESS_DEPARTMENTS) {
      const hit = dbMap.get(name.toUpperCase());
      if (hit) {
        merged.push({ id: hit.id, name: hit.name });
        dbMap.delete(name.toUpperCase());
      }
    }
    // Include any extra DB departments at end
    dbMap.forEach((d) => merged.push({ id: d.id, name: d.name }));
    return merged;
  }, [lookups.departments]);

  const returnableIssues = useMemo(() => {
    const q = issueSearch.trim().toLowerCase();
    return allIssues
      .filter((i) => i.issuedQty > (i.returnedQty || 0))
      .filter((i) => !q || `${i.issueNo} ${i.item?.itemCode || ''} ${i.item?.itemName || ''}`.toLowerCase().includes(q));
  }, [allIssues, issueSearch]);

  const selectedReturnIssue = allIssues.find((i) => i.id === retForm.issueId);
  const selectedIssueItem = (lookups.items || []).find((i: any) => i.id === issueForm.itemId);

  const submitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/issues', {
        method: 'POST',
        body: JSON.stringify({
          itemId: issueForm.itemId,
          departmentId: issueForm.departmentId || undefined,
          materialGivenTo: issueForm.materialGivenTo.trim(),
          employeeName: issueForm.materialGivenTo.trim(),
          processHodName: issueForm.processHodName.trim(),
          jobCardId: issueForm.jobCardId || undefined,
          issuedQty: Number(issueForm.issuedQty),
          remarks: issueForm.remarks,
        }),
      });
      setShowIssueModal(false);
      setIssueForm({ itemId: '', departmentId: '', departmentName: '', materialGivenTo: '', processHodName: '', jobCardId: '', issuedQty: '', remarks: '' });
      setIssueHierarchy({ categoryId: '', subCategory1: '', subCategory2: '' });
      loadAll();
    } catch (err: any) {
      setModalError(err?.message || 'Issue failed');
    } finally {
      setSaving(false);
    }
  };

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (returnMode === 'BY_ISSUE' && !retForm.issueId) {
      setModalError('Please search and select an existing Material Issue Number.');
      return;
    }
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/returns', {
        method: 'POST',
        body: JSON.stringify({
          issueId: returnMode === 'BY_ISSUE' ? retForm.issueId : undefined,
          itemId: returnMode === 'BY_ISSUE' ? selectedReturnIssue?.itemId : retForm.itemId,
          returnQty: Number(retForm.returnQty),
          returnedByName: retForm.returnedByName,
          reason: retForm.reason,
        }),
      });
      setShowReturnModal(false);
      setRetForm({ issueId: '', itemId: '', returnQty: '', returnedByName: '', reason: '' });
      setIssueSearch('');
      loadAll();
    } catch (err: any) {
      setModalError(err?.message || 'Return failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteIssue = async (is: any) => {
    if (!confirm(`Delete Material Issue ${is.issueNo}?\n${is.issuedQty} ${is.item?.uom || ''} will be restored back to LIVE stock. (Blocked if Return entries exist.)`)) return;
    setError('');
    try {
      await fetchApi(`/rm-store/issues/${is.id}`, { method: 'DELETE' });
      loadAll();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const handleDeleteReturn = async (rt: any) => {
    if (!confirm(`Delete Material Return ${rt.returnNo}?\n${rt.returnQty} ${rt.item?.uom || ''} will be reversed from LIVE stock${rt.issue?.issueNo ? ` and Issue ${rt.issue.issueNo}` : ''}.`)) return;
    setError('');
    try {
      await fetchApi(`/rm-store/returns/${rt.id}`, { method: 'DELETE' });
      loadAll();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const clearFilters = () =>
    setFilters({ issueNo: '', date: '', dateFrom: '', dateTo: '', timeFrom: '', timeTo: '', categoryId: '', subCategory1: '', subCategory2: '', itemId: '', departmentId: '' });

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Material Issue & Return"
        subtitle="3-level hierarchy selection • 32 process departments • Recipient & HOD tracking • Issue-linked or direct return"
        onRefresh={loadAll}
        isLoading={isLoading}
        actions={
          canRmVerifyStore(role) && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => { setModalError(''); setShowIssueModal(true); }} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer">
                <ArrowUpRight className="w-3.5 h-3.5" /> Issue Material
              </button>
              <button type="button" onClick={() => { setModalError(''); setReturnMode('BY_ISSUE'); setShowReturnModal(true); }} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer">
                <RotateCcw className="w-3.5 h-3.5" /> Record Return
              </button>
            </div>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setTab('ISSUE')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'ISSUE' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
          Issue History ({issues.length})
        </button>
        <button type="button" onClick={() => setTab('RETURN')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'RETURN' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
          Return History ({returns.length})
        </button>
      </div>

      {/* Module 4D: Advanced Filters */}
      {tab === 'ISSUE' && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700"><Filter className="w-3.5 h-3.5" /> Filters</span>
            <div className="flex items-center gap-3 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]">
                Slips: <strong>{issues.length}</strong> • Issued: <strong>{issues.reduce((s, r) => s + Number(r.issuedQty || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong> • Returned: <strong className="text-emerald-700">{issues.reduce((s, r) => s + Number(r.returnedQty || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong> • Net: <strong>{issues.reduce((s, r) => s + Math.max(0, Number(r.issuedQty || 0) - Number(r.returnedQty || 0)), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
              </span>
              <button type="button" onClick={clearFilters} className="text-blue-600 font-semibold hover:underline cursor-pointer">Reset All</button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            <input placeholder="Search Issue No..." value={filters.issueNo} onChange={(e) => setFilters({ ...filters, issueNo: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
            <input type="date" title="Exact Date" value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value, dateFrom: '', dateTo: '' })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
            <input type="date" title="Date From" value={filters.dateFrom} onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value, date: '' })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
            <input type="date" title="Date To" value={filters.dateTo} onChange={(e) => setFilters({ ...filters, dateTo: e.target.value, date: '' })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
            <input type="time" title="Time From (IST)" value={filters.timeFrom} onChange={(e) => setFilters({ ...filters, timeFrom: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
            <input type="time" title="Time To (IST)" value={filters.timeTo} onChange={(e) => setFilters({ ...filters, timeTo: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RmHierarchySelect
              compact
              categories={lookups.categories || []}
              items={lookups.items || []}
              categoryId={filters.categoryId}
              subCategory1={filters.subCategory1}
              subCategory2={filters.subCategory2}
              itemId={filters.itemId}
              showItemSelect
              onCategoryChange={(v) => setFilters((p) => ({ ...p, categoryId: v }))}
              onSubCat1Change={(v) => setFilters((p) => ({ ...p, subCategory1: v }))}
              onSubCat2Change={(v) => setFilters((p) => ({ ...p, subCategory2: v }))}
              onItemChange={(v) => setFilters((p) => ({ ...p, itemId: v }))}
            />
            <select value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })} className="px-2.5 py-1.5 border border-slate-200 rounded-lg">
              <option value="">All Departments (32)</option>
              {deptOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          {tab === 'ISSUE' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Issue No</th>
                  <th className="py-2.5 px-3">Item / Batch</th>
                  <th className="py-2.5 px-3">Department</th>
                  <th className="py-2.5 px-3">Given To / HOD</th>
                  <th className="py-2.5 px-3">Job Card</th>
                  <th className="py-2.5 px-3 text-right">Issued</th>
                  <th className="py-2.5 px-3 text-right">Returned</th>
                  <th className="py-2.5 px-3 text-right">Net Used</th>
                  <th className="py-2.5 px-3">Issued By</th>
                  {isRmSuperAdmin(role) && <th className="py-2.5 px-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {issues.map((is) => (
                  <tr key={is.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3">
                      <div className="font-mono font-bold">{is.issueNo}</div>
                      <div className="text-[10px] text-slate-500">{formatDateTime(is.issuedAt)}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{is.item?.itemName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{is.item?.itemCode}{is.batch?.batchNo ? ` • Batch: ${is.batch.batchNo}` : ''}{is.batch?.expiryDate ? ` (Exp ${formatDate(is.batch.expiryDate)})` : ''}</div>
                    </td>
                    <td className="py-3 px-3 font-medium">{is.department?.name || '—'}</td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-900">{is.materialGivenTo || is.employeeName || '—'}</div>
                      <div className="text-[10px] text-slate-500">HOD: {is.processHodName || '—'}</div>
                    </td>
                    <td className="py-3 px-3 font-mono">{is.jobCard?.jobCardNo || 'General'}</td>
                    <td className="py-3 px-3 text-right font-mono font-semibold">{formatQty(is.issuedQty, is.item?.uom)}</td>
                    <td className="py-3 px-3 text-right font-mono text-emerald-700">{is.returnedQty || 0}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold">{Math.max(0, is.issuedQty - (is.returnedQty || 0))}</td>
                    <td className="py-3 px-3 text-slate-600">{is.issuedBy?.name || '—'}</td>
                    {isRmSuperAdmin(role) && (
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteIssue(is)}
                          className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete Issue & restore LIVE stock (Admin only)"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {!isLoading && issues.length === 0 && <tr><td colSpan={isRmSuperAdmin(role) ? 10 : 9} className="py-10 text-center text-slate-400">No material issues match the current filters.</td></tr>}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Return No</th>
                  <th className="py-2.5 px-3">Ref Issue</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3">Dept / Returned By</th>
                  <th className="py-2.5 px-3 text-right">Return Qty</th>
                  <th className="py-2.5 px-3">Reason</th>
                  <th className="py-2.5 px-3">Received By</th>
                  {isRmSuperAdmin(role) && <th className="py-2.5 px-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returns.map((rt) => (
                  <tr key={rt.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3"><div className="font-mono font-bold">{rt.returnNo}</div><div className="text-[10px] text-slate-500">{formatDateTime(rt.returnedAt)}</div></td>
                    <td className="py-3 px-3 font-mono">{rt.issue?.issueNo || 'Direct'}</td>
                    <td className="py-3 px-3"><div className="font-semibold">{rt.item?.itemName}</div><div className="text-[10px] font-mono text-slate-500">{rt.item?.itemCode}</div></td>
                    <td className="py-3 px-3">{rt.department?.name || '—'} / {rt.returnedByName || '—'}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">+{formatQty(rt.returnQty, rt.item?.uom)}</td>
                    <td className="py-3 px-3">{rt.reason || '—'}</td>
                    <td className="py-3 px-3">{rt.receivedBy?.name || '—'}</td>
                    {isRmSuperAdmin(role) && (
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteReturn(rt)}
                          className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete Return & reverse LIVE stock (Admin only)"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {!isLoading && returns.length === 0 && <tr><td colSpan={isRmSuperAdmin(role) ? 8 : 7} className="py-10 text-center text-slate-400">No material returns recorded yet.</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Issue Material Modal */}
      {showIssueModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitIssue} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Issue Material (Live Stock Only • Expired Blocked)</h3>
              <button type="button" onClick={() => setShowIssueModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">{modalError}</div>}

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <RmHierarchySelect
                categories={lookups.categories || []}
                items={lookups.items || []}
                categoryId={issueHierarchy.categoryId}
                subCategory1={issueHierarchy.subCategory1}
                subCategory2={issueHierarchy.subCategory2}
                itemId={issueForm.itemId}
                showItemSelect
                itemRequired
                onCategoryChange={(v) => setIssueHierarchy((p) => ({ ...p, categoryId: v }))}
                onSubCat1Change={(v) => setIssueHierarchy((p) => ({ ...p, subCategory1: v }))}
                onSubCat2Change={(v) => setIssueHierarchy((p) => ({ ...p, subCategory2: v }))}
                onItemChange={(id) => setIssueForm((p) => ({ ...p, itemId: id }))}
              />
            </div>

            {selectedIssueItem && (
              <div className="text-[11px] bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg text-emerald-900">
                Available Live Stock: <strong>{formatQty(selectedIssueItem.stockBucket?.liveQty || 0, selectedIssueItem.uom)}</strong> • Min: {selectedIssueItem.minStockLevel}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold">Issue Quantity *</span>
                <input type="number" step="any" min="0.01" required value={issueForm.issuedQty} onChange={(e) => setIssueForm({ ...issueForm, issuedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Select Department (32) *</span>
                <select required value={issueForm.departmentId} onChange={(e) => setIssueForm({ ...issueForm, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Department</option>
                  {deptOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Material Given To *</span>
                <input required value={issueForm.materialGivenTo} onChange={(e) => setIssueForm({ ...issueForm, materialGivenTo: e.target.value })} placeholder="Recipient name" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Process HOD Name *</span>
                <input required value={issueForm.processHodName} onChange={(e) => setIssueForm({ ...issueForm, processHodName: e.target.value })} placeholder="Department HOD name" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Job Card (Production Link)</span>
              <select value={issueForm.jobCardId} onChange={(e) => setIssueForm({ ...issueForm, jobCardId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                <option value="">General (No Job)</option>
                {(lookups.jobCards || []).map((j: any) => (
                  <option key={j.id} value={j.id}>{j.jobCardNo} ({j.category}) — {j.prodPnlAreaSqm || j.custPnlAreaSqm || 0} SQM</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Remarks</span>
              <input value={issueForm.remarks} onChange={(e) => setIssueForm({ ...issueForm, remarks: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowIssueModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Issuing...' : 'Issue Material'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Return Material Modal (Option 1 vs Option 2) */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitReturn} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Record Unused Material Return</h3>
              <button type="button" onClick={() => setShowReturnModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">{modalError}</div>}

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setReturnMode('BY_ISSUE'); setRetForm((p) => ({ ...p, issueId: '' })); }} className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${returnMode === 'BY_ISSUE' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
                Option 1: Against Issue No
              </button>
              <button type="button" onClick={() => { setReturnMode('DIRECT'); setRetForm((p) => ({ ...p, issueId: '' })); }} className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${returnMode === 'DIRECT' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
                Option 2: Direct Return
              </button>
            </div>

            {returnMode === 'BY_ISSUE' ? (
              <div className="space-y-2">
                <input
                  placeholder="Search Material Issue No (e.g. ISS-2026-0001) or item..."
                  value={issueSearch}
                  onChange={(e) => setIssueSearch(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
                <select
                  required
                  value={retForm.issueId}
                  onChange={(e) => {
                    const found = allIssues.find((i) => i.id === e.target.value);
                    setRetForm({ ...retForm, issueId: e.target.value, itemId: found?.itemId || '' });
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                >
                  <option value="">Select Issue Slip ({returnableIssues.length})...</option>
                  {returnableIssues.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.issueNo} — {i.item?.itemName} (Returnable: {i.issuedQty - (i.returnedQty || 0)} {i.item?.uom})
                    </option>
                  ))}
                </select>
                {selectedReturnIssue && (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-[11px] text-blue-950 space-y-0.5">
                    <div><strong>Slip:</strong> {selectedReturnIssue.issueNo} • <strong>Dept:</strong> {selectedReturnIssue.department?.name || '—'}</div>
                    <div><strong>Given To:</strong> {selectedReturnIssue.materialGivenTo || selectedReturnIssue.employeeName || '—'} • <strong>HOD:</strong> {selectedReturnIssue.processHodName || '—'}</div>
                    <div><strong>Issued:</strong> {selectedReturnIssue.issuedQty} {selectedReturnIssue.item?.uom} • <strong>Already Returned:</strong> {selectedReturnIssue.returnedQty || 0} • <strong>Max Return:</strong> {selectedReturnIssue.issuedQty - (selectedReturnIssue.returnedQty || 0)}</div>
                  </div>
                )}
              </div>
            ) : (
              <div className="block space-y-1">
                <span className="font-semibold">Item *</span>
                <RmItemSelect
                  required
                  items={lookups.items || []}
                  value={retForm.itemId}
                  onChange={(id) => setRetForm({ ...retForm, itemId: id })}
                  emptyLabel="Select Item"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Return Quantity *</span>
                <input type="number" step="any" min="0.01" required value={retForm.returnQty} onChange={(e) => setRetForm({ ...retForm, returnQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Returned By</span>
                <input value={retForm.returnedByName} onChange={(e) => setRetForm({ ...retForm, returnedByName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Reason</span>
              <input value={retForm.reason} onChange={(e) => setRetForm({ ...retForm, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowReturnModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Save Return'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
