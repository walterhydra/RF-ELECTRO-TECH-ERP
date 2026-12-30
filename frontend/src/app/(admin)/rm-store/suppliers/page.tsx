'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Download, Edit2, Eye, Plus, X } from 'lucide-react';
import {
  canRmManageMasters,
  exportRowsToExcelCsv,
  formatDateTime,
  formatQty,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';

const EMPTY = { supplierCode: '', name: '', contactPerson: '', phone: '', email: '', gstNo: '', address: '', isActive: true };

export default function RmSuppliersPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState(EMPTY);
  const [detail, setDetail] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      const data = await fetchApi(`/rm-store/suppliers${qs}`);
      setRows(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load suppliers');
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openDetail = async (id: string) => {
    try {
      setDetail(await fetchApi(`/rm-store/suppliers/${id}`));
    } catch (err: any) {
      setError(err?.message || 'Failed to load supplier detail');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      if (editing) {
        await fetchApi(`/rm-store/suppliers/${editing.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        await fetchApi('/rm-store/suppliers', { method: 'POST', body: JSON.stringify(form) });
      }
      setShowModal(false);
      setModalError('');
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    exportRowsToExcelCsv(
      `rm-suppliers-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Supplier Code', 'Supplier Name', 'Contact Person', 'Phone', 'Email', 'GST No', 'Address', 'Items', 'Inwards', 'PRs', 'Status'],
      rows.map((s) => [
        s.supplierCode,
        s.name,
        s.contactPerson || '',
        s.phone || '',
        s.email || '',
        s.gstNo || '',
        s.address || '',
        s._count?.preferredItems || 0,
        s._count?.gateEntries || 0,
        s._count?.purchaseRequests || 0,
        s.isActive === false ? 'INACTIVE' : 'ACTIVE',
      ]),
    );
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Supplier Master List"
        subtitle="Supplier details, GST, supplied material list, purchase & inward history"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleExportCsv} disabled={rows.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export Excel (CSV)
            </button>
            {canRmManageMasters(role) && (
              <button type="button" onClick={() => { setEditing(null); setModalError(''); setForm(EMPTY); setShowModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Supplier
              </button>
            )}
          </div>
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-xl p-3 text-xs">
        <input placeholder="Search supplier code, name, GST, contact..." value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg min-w-[260px]" />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Code</th>
                <th className="py-2.5 px-3">Supplier Name</th>
                <th className="py-2.5 px-3">Contact</th>
                <th className="py-2.5 px-3">GST No</th>
                <th className="py-2.5 px-3 text-right">Items / Inwards / PRs</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((s) => (
                <tr key={s.id} className={`hover:bg-slate-50 ${s.isActive === false ? 'opacity-60 bg-slate-50/60' : ''}`}>
                  <td className="py-3 px-3 font-mono font-bold">
                    {s.supplierCode}
                    {s.isActive === false && (
                      <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-sans uppercase">Inactive</span>
                    )}
                  </td>
                  <td className="py-3 px-3"><div className="font-semibold text-slate-900">{s.name}</div><div className="text-[10px] text-slate-500 truncate max-w-xs">{s.address || '—'}</div></td>
                  <td className="py-3 px-3 text-[11px]"><div>{s.contactPerson || '—'}</div><div className="text-slate-500">{[s.phone, s.email].filter(Boolean).join(' • ') || '—'}</div></td>
                  <td className="py-3 px-3 font-mono">{s.gstNo || '—'}</td>
                  <td className="py-3 px-3 text-right font-mono">{s._count?.preferredItems || 0} / {s._count?.gateEntries || 0} / {s._count?.purchaseRequests || 0}</td>
                  <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                    <button type="button" onClick={() => openDetail(s.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"><Eye className="w-3.5 h-3.5" /> History</button>
                    {canRmManageMasters(role) && (
                      <button type="button" onClick={() => { setEditing(s); setModalError(''); setForm({ supplierCode: s.supplierCode || '', name: s.name || '', contactPerson: s.contactPerson || '', phone: s.phone || '', email: s.email || '', gstNo: s.gstNo || '', address: s.address || '', isActive: s.isActive !== false }); setShowModal(true); }} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"><Edit2 className="w-3.5 h-3.5" /></button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-slate-400">No suppliers added yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">{editing ? `Edit Supplier — ${editing.supplierCode}` : 'Add Supplier'}</h3>
              <button type="button" onClick={() => setShowModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1"><span className="font-semibold">Supplier Code *</span><input required value={form.supplierCode} onChange={(e) => setForm({ ...form, supplierCode: e.target.value })} placeholder="SUP-001" className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono uppercase" /></label>
              <label className="space-y-1"><span className="font-semibold">GST Number</span><input value={form.gstNo} onChange={(e) => setForm({ ...form, gstNo: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono uppercase" /></label>
            </div>
            <label className="block space-y-1"><span className="font-semibold">Supplier Name *</span><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1"><span className="font-semibold">Contact Person</span><input value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
              <label className="space-y-1"><span className="font-semibold">Phone</span><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            </div>
            <label className="block space-y-1"><span className="font-semibold">Email</span><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1"><span className="font-semibold">Complete Address</span><textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            {editing && (
              <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="w-4 h-4 accent-emerald-600"
                />
                <span className="font-semibold text-slate-800">Active Supplier</span>
                <span className="text-[10px] text-slate-500">(Uncheck to hide from dropdowns without deleting history)</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Save Supplier'}</button>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[85vh] overflow-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div><h3 className="text-sm font-bold">{detail.name} ({detail.supplierCode})</h3><p className="text-slate-500">GST: {detail.gstNo || '—'} • {detail.address || '—'}</p></div>
              <button type="button" onClick={() => setDetail(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-2">Supplied Materials ({detail.preferredItems?.length || 0})</h4>
              <div className="flex flex-wrap gap-1.5">{(detail.preferredItems || []).map((i: any) => <span key={i.id} className="px-2 py-1 rounded bg-slate-100 font-mono text-[11px]">{i.itemCode} — {i.itemName}</span>)}</div>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-2">Inward History ({detail.gateEntries?.length || 0})</h4>
              <table className="w-full text-left border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="p-2">Entry</th><th className="p-2">Item</th><th className="p-2 text-right">Qty</th><th className="p-2">IQC</th><th className="p-2">Date</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(detail.gateEntries || []).map((g: any) => <tr key={g.id}><td className="p-2 font-mono">{g.entryNo}</td><td className="p-2">{g.item?.itemName}</td><td className="p-2 text-right font-mono">{formatQty(g.receivedQty, g.item?.uom)}</td><td className="p-2">{g.iqcStatus}</td><td className="p-2">{formatDateTime(g.createdAt)}</td></tr>)}
                  {(detail.gateEntries || []).length === 0 && <tr><td colSpan={5} className="p-3 text-center text-slate-400">No inward entries yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-2">Purchase Request History ({detail.purchaseRequests?.length || 0})</h4>
              <table className="w-full text-left border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="p-2">PR No</th><th className="p-2">Item</th><th className="p-2 text-right">Qty</th><th className="p-2">PO No</th><th className="p-2">Status</th><th className="p-2">Date</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(detail.purchaseRequests || []).map((pr: any) => <tr key={pr.id}><td className="p-2 font-mono">{pr.prNo}</td><td className="p-2">{pr.item?.itemName}</td><td className="p-2 text-right font-mono">{formatQty(pr.requestedQty, pr.item?.uom)}</td><td className="p-2 font-mono">{pr.poNo || '—'}</td><td className="p-2">{pr.status}</td><td className="p-2">{formatDateTime(pr.createdAt)}</td></tr>)}
                  {(detail.purchaseRequests || []).length === 0 && <tr><td colSpan={6} className="p-3 text-center text-slate-400">No purchase requests yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
