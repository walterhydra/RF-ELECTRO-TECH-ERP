'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { ArrowUpRight, RotateCcw, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { canRmVerifyStore, formatDate, formatDateTime, formatQty } from '@/components/rm-store/rm-utils';

export default function RmIssueReturnPage() {
  const [tab, setTab] = useState<'ISSUE' | 'RETURN'>('ISSUE');
  const [issues, setIssues] = useState<any[]>([]);
  const [returns, setReturns] = useState<any[]>([]);
  const [lookups, setLookups] = useState<any>({ items: [], departments: [], jobCards: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueForm, setIssueForm] = useState({ itemId: '', departmentId: '', employeeName: '', jobCardId: '', issuedQty: '', remarks: '' });
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [retForm, setRetForm] = useState({ issueId: '', itemId: '', returnQty: '', returnedByName: '', reason: '' });
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [iss, ret, lkp] = await Promise.all([
        fetchApi('/rm-store/issues'),
        fetchApi('/rm-store/returns'),
        fetchApi('/rm-store/lookups'),
      ]);
      setIssues(Array.isArray(iss) ? iss : []);
      setReturns(Array.isArray(ret) ? ret : []);
      setLookups(lkp || { items: [], departments: [], jobCards: [] });
    } catch (err: any) {
      setError(err?.message || 'Failed to load issues/returns');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/issues', {
        method: 'POST',
        body: JSON.stringify({
          ...issueForm,
          issuedQty: Number(issueForm.issuedQty),
          departmentId: issueForm.departmentId || undefined,
          jobCardId: issueForm.jobCardId || undefined,
        }),
      });
      setShowIssueModal(false);
      setModalError('');
      setIssueForm({ itemId: '', departmentId: '', employeeName: '', jobCardId: '', issuedQty: '', remarks: '' });
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Issue failed');
    } finally {
      setSaving(false);
    }
  };

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/returns', {
        method: 'POST',
        body: JSON.stringify({
          ...retForm,
          issueId: retForm.issueId || undefined,
          returnQty: Number(retForm.returnQty),
        }),
      });
      setShowReturnModal(false);
      setModalError('');
      setRetForm({ issueId: '', itemId: '', returnQty: '', returnedByName: '', reason: '' });
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Return failed');
    } finally {
      setSaving(false);
    }
  };

  const selectedIssueItem = lookups.items.find((i: any) => i.id === issueForm.itemId);

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Material Issue & Return"
        subtitle="Dept / Employee / Job Card issue (FEFO, expired stock automatically blocked) & unused return tracking"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          canRmVerifyStore(role) && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => { setModalError(''); setShowIssueModal(true); }} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer">
                <ArrowUpRight className="w-3.5 h-3.5" /> Issue Material
              </button>
              <button type="button" onClick={() => { setModalError(''); setShowReturnModal(true); }} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer">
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          {tab === 'ISSUE' ? (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Issue No</th>
                  <th className="py-2.5 px-3">Item / Batch</th>
                  <th className="py-2.5 px-3">Dept / Employee</th>
                  <th className="py-2.5 px-3">Job Card</th>
                  <th className="py-2.5 px-3 text-right">Issued</th>
                  <th className="py-2.5 px-3 text-right">Returned</th>
                  <th className="py-2.5 px-3 text-right">Net Used</th>
                  <th className="py-2.5 px-3">Issued By</th>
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
                    <td className="py-3 px-3">{is.department?.name || '—'} / {is.employeeName || '—'}</td>
                    <td className="py-3 px-3 font-mono">{is.jobCard?.jobCardNo || 'General'}</td>
                    <td className="py-3 px-3 text-right font-mono font-semibold">{formatQty(is.issuedQty, is.item?.uom)}</td>
                    <td className="py-3 px-3 text-right font-mono text-emerald-700">{is.returnedQty || 0}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold">{Math.max(0, is.issuedQty - (is.returnedQty || 0))}</td>
                    <td className="py-3 px-3 text-slate-600">{is.issuedBy?.name || '—'}</td>
                  </tr>
                ))}
                {!isLoading && issues.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-slate-400">No material issues recorded yet.</td></tr>}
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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returns.map((rt) => (
                  <tr key={rt.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3"><div className="font-mono font-bold">{rt.returnNo}</div><div className="text-[10px] text-slate-500">{formatDateTime(rt.returnedAt)}</div></td>
                    <td className="py-3 px-3 font-mono">{rt.issue?.issueNo || '—'}</td>
                    <td className="py-3 px-3"><div className="font-semibold">{rt.item?.itemName}</div><div className="text-[10px] font-mono text-slate-500">{rt.item?.itemCode}</div></td>
                    <td className="py-3 px-3">{rt.department?.name || '—'} / {rt.returnedByName || '—'}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">+{formatQty(rt.returnQty, rt.item?.uom)}</td>
                    <td className="py-3 px-3">{rt.reason || '—'}</td>
                    <td className="py-3 px-3">{rt.receivedBy?.name || '—'}</td>
                  </tr>
                ))}
                {!isLoading && returns.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-slate-400">No material returns recorded yet.</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {showIssueModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitIssue} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Issue Material (Live Stock Only)</h3>
              <button type="button" onClick={() => setShowIssueModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <label className="block space-y-1">
              <span className="font-semibold">Item *</span>
              <select required value={issueForm.itemId} onChange={(e) => setIssueForm({ ...issueForm, itemId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                <option value="">Select Item</option>
                {lookups.items.map((it: any) => (
                  <option key={it.id} value={it.id}>{it.itemCode} — {it.itemName} (Live: {it.stockBucket?.liveQty || 0} {it.uom})</option>
                ))}
              </select>
            </label>
            {selectedIssueItem && (
              <div className="text-[11px] bg-slate-50 px-3 py-2 rounded-lg text-slate-600">
                Available Live Stock: <strong className="text-emerald-700">{formatQty(selectedIssueItem.stockBucket?.liveQty || 0, selectedIssueItem.uom)}</strong> • Min: {selectedIssueItem.minStockLevel}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Issue Quantity *</span>
                <input type="number" step="any" required value={issueForm.issuedQty} onChange={(e) => setIssueForm({ ...issueForm, issuedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Department</span>
                <select value={issueForm.departmentId} onChange={(e) => setIssueForm({ ...issueForm, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Dept</option>
                  {lookups.departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Employee Name</span>
                <input value={issueForm.employeeName} onChange={(e) => setIssueForm({ ...issueForm, employeeName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Job Card (Production Link)</span>
                <select value={issueForm.jobCardId} onChange={(e) => setIssueForm({ ...issueForm, jobCardId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">General (No Job)</option>
                  {lookups.jobCards.map((j: any) => (
                    <option key={j.id} value={j.id}>{j.jobCardNo} ({j.category}) — {j.prodPnlAreaSqm || j.custPnlAreaSqm || 0} SQM</option>
                  ))}
                </select>
              </label>
            </div>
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

      {showReturnModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitReturn} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Record Unused Material Return</h3>
              <button type="button" onClick={() => setShowReturnModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <label className="block space-y-1">
              <span className="font-semibold">Against Issue Entry</span>
              <select
                value={retForm.issueId}
                onChange={(e) => {
                  const found = issues.find((i) => i.id === e.target.value);
                  setRetForm({ ...retForm, issueId: e.target.value, itemId: found?.itemId || retForm.itemId });
                }}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              >
                <option value="">Direct Return (No Ref)</option>
                {issues.filter((i) => i.issuedQty > (i.returnedQty || 0)).map((i) => (
                  <option key={i.id} value={i.id}>{i.issueNo} — {i.item?.itemName} (Returnable: {i.issuedQty - (i.returnedQty || 0)} {i.item?.uom})</option>
                ))}
              </select>
            </label>
            {!retForm.issueId && (
              <label className="block space-y-1">
                <span className="font-semibold">Item *</span>
                <select required value={retForm.itemId} onChange={(e) => setRetForm({ ...retForm, itemId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Item</option>
                  {lookups.items.map((it: any) => <option key={it.id} value={it.id}>{it.itemCode} — {it.itemName}</option>)}
                </select>
              </label>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Return Quantity *</span>
                <input type="number" step="any" required value={retForm.returnQty} onChange={(e) => setRetForm({ ...retForm, returnQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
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
