'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Plus, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { canRmApprove, canRmVerifyStore, formatDateTime, formatQty, RM_STATUS_BADGE } from '@/components/rm-store/rm-utils';

export default function RmScrapPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [lookups, setLookups] = useState<any>({ items: [], departments: [] });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ itemId: '', sourceBucket: 'LIVE', scrapCategory: 'Damaged Material', qty: '', reason: '', departmentId: '' });
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [s, lkp] = await Promise.all([
        fetchApi(`/rm-store/scraps?status=${statusFilter}`),
        fetchApi('/rm-store/lookups'),
      ]);
      setRows(Array.isArray(s) ? s : []);
      setLookups(lkp || { items: [], departments: [] });
    } catch (err: any) {
      setError(err?.message || 'Failed to load scrap records');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/scraps', {
        method: 'POST',
        body: JSON.stringify({ ...form, qty: Number(form.qty), departmentId: form.departmentId || undefined }),
      });
      setShowCreate(false);
      setModalError('');
      setForm({ itemId: '', sourceBucket: 'LIVE', scrapCategory: 'Damaged Material', qty: '', reason: '', departmentId: '' });
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to create scrap entry');
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (id: string, status: 'APPROVED' | 'DISPOSED' | 'REJECTED') => {
    const disposalMethod = status === 'DISPOSED' ? prompt('Disposal method (e.g. Authorized Recycler / E-Waste Vendor):') || 'Vendor Disposal' : undefined;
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

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Scrap Material Management"
        subtitle="Record, approve, and track scrap disposal with full bucket & user audit history"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          canRmVerifyStore(role) && (
            <button type="button" onClick={() => { setModalError(''); setShowCreate(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> New Scrap Entry
            </button>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="flex items-center gap-2">
        {['ALL', 'PENDING_APPROVAL', 'APPROVED', 'DISPOSED', 'REJECTED'].map((s) => (
          <button key={s} type="button" onClick={() => setStatusFilter(s)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${statusFilter === s ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
            {s.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Scrap No</th>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Source Bucket</th>
                <th className="py-2.5 px-3">Category / Reason</th>
                <th className="py-2.5 px-3">Department</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3"><div className="font-mono font-bold">{r.scrapNo}</div><div className="text-[10px] text-slate-500">{formatDateTime(r.createdAt)}</div></td>
                  <td className="py-3 px-3"><div className="font-semibold">{r.item?.itemName}</div><div className="text-[10px] font-mono text-slate-500">{r.item?.itemCode}</div></td>
                  <td className="py-3 px-3 font-mono">{r.sourceBucket}</td>
                  <td className="py-3 px-3"><div className="font-medium">{r.scrapCategory}</div><div className="text-[10px] text-slate-500">{r.reason}</div></td>
                  <td className="py-3 px-3">{r.department?.name || '—'}</td>
                  <td className="py-3 px-3 text-right font-mono font-bold">{formatQty(r.qty, r.item?.uom)}</td>
                  <td className="py-3 px-3 text-center">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[r.status] || ''}`}>{r.status}</span>
                    {r.disposalMethod && <div className="text-[10px] text-slate-500 mt-0.5">{r.disposalMethod}</div>}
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
                  </td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-slate-400">No scrap records found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">New Scrap Material Entry</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <label className="block space-y-1">
              <span className="font-semibold">Item *</span>
              <select required value={form.itemId} onChange={(e) => setForm({ ...form, itemId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                <option value="">Select Item</option>
                {lookups.items.map((it: any) => <option key={it.id} value={it.id}>{it.itemCode} — {it.itemName}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Source Bucket *</span>
                <select value={form.sourceBucket} onChange={(e) => setForm({ ...form, sourceBucket: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="LIVE">Live Stock</option>
                  <option value="EXPIRED">Expired Stock</option>
                  <option value="REJECTED">Rejected Stock</option>
                  <option value="HOLD">Hold Stock</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Scrap Qty *</span>
                <input type="number" step="any" required value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Scrap Category</span>
              <input value={form.scrapCategory} onChange={(e) => setForm({ ...form, scrapCategory: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Department</span>
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                <option value="">Select Dept</option>
                {lookups.departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Reason *</span>
              <textarea required rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Submit for Approval'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
