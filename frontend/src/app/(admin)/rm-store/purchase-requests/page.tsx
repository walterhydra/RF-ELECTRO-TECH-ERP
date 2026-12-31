'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Plus, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { RmItemSelect } from '@/components/rm-store/RmItemSelect';
import { canRmApprove, canRmManageMasters, formatCurrency, formatDateTime, formatQty, RM_STATUS_BADGE } from '@/components/rm-store/rm-utils';

export default function RmPurchaseRequestsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [lookups, setLookups] = useState<any>({ items: [], suppliers: [], departments: [] });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ itemId: '', departmentId: '', supplierId: '', requestedQty: '', remarks: '' });
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [prs, lkp] = await Promise.all([
        fetchApi(`/rm-store/purchase-requests?status=${statusFilter}`),
        fetchApi('/rm-store/lookups'),
      ]);
      setRows(Array.isArray(prs) ? prs : []);
      setLookups(lkp || { items: [], suppliers: [], departments: [] });
    } catch (err: any) {
      setError(err?.message || 'Failed to load purchase requests');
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
      await fetchApi('/rm-store/purchase-requests', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          requestedQty: Number(form.requestedQty),
          departmentId: form.departmentId || undefined,
          supplierId: form.supplierId || undefined,
        }),
      });
      setShowCreate(false);
      setModalError('');
      setForm({ itemId: '', departmentId: '', supplierId: '', requestedQty: '', remarks: '' });
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to raise purchase request');
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (id: string, status: string) => {
    const poNo = status === 'PO_PLACED' ? prompt('Enter Purchase Order (PO) Number:') || undefined : undefined;
    try {
      await fetchApi(`/rm-store/purchase-requests/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, poNo }),
      });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update status');
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Purchase Requests & PO Tracking"
        subtitle="Auto-generated when stock drops below Min Level + manual department purchase workflow"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          canRmManageMasters(role) && (
            <button type="button" onClick={() => { setModalError(''); setShowCreate(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Raise Purchase Request
            </button>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        {['ALL', 'PENDING', 'PENDING_APPROVAL', 'APPROVED', 'PO_PLACED', 'RECEIVED', 'REJECTED'].map((s) => (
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
                <th className="py-2.5 px-3">PR No / Source</th>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Dept / Supplier</th>
                <th className="py-2.5 px-3 text-right">Req Qty</th>
                <th className="py-2.5 px-3 text-right">Est Cost</th>
                <th className="py-2.5 px-3">PO No</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3">
                    <div className="font-mono font-bold">{r.prNo}</div>
                    <div className="text-[10px] text-slate-500">{r.source === 'AUTO_MIN_STOCK' ? 'Auto Min-Stock Alert' : 'Manual'} • {formatDateTime(r.createdAt)}</div>
                  </td>
                  <td className="py-3 px-3"><div className="font-semibold">{r.item?.itemName}</div><div className="text-[10px] font-mono text-slate-500">{r.item?.itemCode}</div></td>
                  <td className="py-3 px-3">{r.department?.name || '—'} / {r.supplier?.name || '—'}</td>
                  <td className="py-3 px-3 text-right font-mono font-bold">{formatQty(r.requestedQty, r.item?.uom)}</td>
                  <td className="py-3 px-3 text-right font-mono">{formatCurrency(r.estimatedCost)}</td>
                  <td className="py-3 px-3 font-mono">{r.poNo || '—'}</td>
                  <td className="py-3 px-3 text-center"><span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[r.status] || ''}`}>{r.status.replace(/_/g, ' ')}</span></td>
                  <td className="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                    {canRmApprove(role) && r.status === 'PENDING_APPROVAL' && (
                      <>
                        <button type="button" onClick={() => handleStatus(r.id, 'APPROVED')} className="px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer">Approve</button>
                        <button type="button" onClick={() => handleStatus(r.id, 'REJECTED')} className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer">Reject</button>
                      </>
                    )}
                    {(canRmManageMasters(role) || canRmApprove(role)) && r.status === 'APPROVED' && (
                      <button type="button" onClick={() => handleStatus(r.id, 'PO_PLACED')} className="px-2 py-1 rounded bg-blue-600 text-white text-[10px] font-semibold cursor-pointer">Mark PO Placed</button>
                    )}
                    {(canRmManageMasters(role) || canRmApprove(role)) && r.status === 'PO_PLACED' && (
                      <button type="button" onClick={() => handleStatus(r.id, 'RECEIVED')} className="px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-semibold cursor-pointer">Mark Received</button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-slate-400">No purchase requests found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">Raise Purchase Request</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="block space-y-1">
              <span className="font-semibold">Item *</span>
              <RmItemSelect
                required
                showStock
                items={lookups.items}
                value={form.itemId}
                onChange={(id) => setForm({ ...form, itemId: id })}
                emptyLabel="Select Item"
              />
            </div>
            <label className="block space-y-1"><span className="font-semibold">Requested Qty *</span><input type="number" step="any" required value={form.requestedQty} onChange={(e) => setForm({ ...form, requestedQty: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1"><span className="font-semibold">Department</span><select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg"><option value="">Select Dept</option>{lookups.departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label className="block space-y-1"><span className="font-semibold">Preferred Supplier</span><select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg"><option value="">Auto / Preferred</option>{lookups.suppliers.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label className="block space-y-1"><span className="font-semibold">Remarks</span><textarea rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Submit PR'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
