'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Edit2, Plus, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { canRmManageMasters, formatCurrency, formatQty } from '@/components/rm-store/rm-utils';

const EMPTY_FORM = {
  itemCode: '',
  itemName: '',
  categoryId: '',
  subCategory1: '',
  subCategory2: '',
  uom: 'NOS',
  minStockLevel: '0',
  avgStockLevel: '0',
  maxStockLevel: '0',
  shelfLifeDays: '',
  nearExpiryDays: '30',
  storageLocation: '',
  preferredSupplierId: '',
  unitPrice: '0',
  standardConsumptionPerSqm: '',
};

export default function RmItemsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [stockStatus, setStockStatus] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [editing, setEditing] = useState<any>(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('stockStatus')) setStockStatus(sp.get('stockStatus')!);
    if (sp.get('categoryId')) setCategoryId(sp.get('categoryId')!);
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (categoryId) qs.set('categoryId', categoryId);
      if (stockStatus) qs.set('stockStatus', stockStatus);
      const [its, cats, sups] = await Promise.all([
        fetchApi(`/rm-store/items${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/categories'),
        fetchApi('/rm-store/suppliers'),
      ]);
      setItems(Array.isArray(its) ? its : []);
      setCategories(Array.isArray(cats) ? cats : []);
      setSuppliers(Array.isArray(sups) ? sups : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load item master');
    } finally {
      setIsLoading(false);
    }
  }, [search, categoryId, stockStatus]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, categoryId: categories[0]?.id || '' });
    setShowModal(true);
  };

  const openEdit = (it: any) => {
    setEditing(it);
    setForm({
      itemCode: it.itemCode || '',
      itemName: it.itemName || '',
      categoryId: it.categoryId || '',
      subCategory1: it.subCategory1 || '',
      subCategory2: it.subCategory2 || '',
      uom: it.uom || 'NOS',
      minStockLevel: String(it.minStockLevel ?? 0),
      avgStockLevel: String(it.avgStockLevel ?? 0),
      maxStockLevel: String(it.maxStockLevel ?? 0),
      shelfLifeDays: it.shelfLifeDays ? String(it.shelfLifeDays) : '',
      nearExpiryDays: String(it.nearExpiryDays ?? 30),
      storageLocation: it.storageLocation || '',
      preferredSupplierId: it.preferredSupplierId || '',
      unitPrice: String(it.unitPrice ?? 0),
      standardConsumptionPerSqm: it.standardConsumptionPerSqm != null ? String(it.standardConsumptionPerSqm) : '',
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        minStockLevel: Number(form.minStockLevel || 0),
        avgStockLevel: Number(form.avgStockLevel || 0),
        maxStockLevel: Number(form.maxStockLevel || 0),
        shelfLifeDays: form.shelfLifeDays ? Number(form.shelfLifeDays) : null,
        nearExpiryDays: Number(form.nearExpiryDays || 30),
        preferredSupplierId: form.preferredSupplierId || null,
        unitPrice: Number(form.unitPrice || 0),
        standardConsumptionPerSqm: form.standardConsumptionPerSqm !== '' ? Number(form.standardConsumptionPerSqm) : null,
      };
      if (editing) {
        await fetchApi(`/rm-store/items/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await fetchApi('/rm-store/items', { method: 'POST', body: JSON.stringify(payload) });
      }
      setShowModal(false);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Item Master List (RFMS1–RFMS10)"
        subtitle="Centralized raw material & consumable master with stock level thresholds, shelf life & standard SQM rate"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          canRmManageMasters(role) && (
            <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Add Item
            </button>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <input placeholder="Search code, name, sub-category, location..." value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg min-w-[240px]" />
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg">
          <option value="">All Categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
        </select>
        <select value={stockStatus} onChange={(e) => setStockStatus(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg">
          <option value="">All Stock Levels</option>
          <option value="OUT">Out of Stock (0)</option>
          <option value="BELOW_MIN">Below Min Stock</option>
          <option value="BELOW_AVG">Below Avg Stock</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Item Code</th>
                <th className="py-2.5 px-3">Item Name</th>
                <th className="py-2.5 px-3">Category / Sub</th>
                <th className="py-2.5 px-3 text-right">Live Stock</th>
                <th className="py-2.5 px-3 text-right">Min / Avg / Max</th>
                <th className="py-2.5 px-3 text-right">Shelf Life</th>
                <th className="py-2.5 px-3">Location / Supplier</th>
                <th className="py-2.5 px-3 text-right">Rate / Value</th>
                <th className="py-2.5 px-3 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((it) => (
                <tr key={it.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3 font-mono font-bold text-slate-900">{it.itemCode}</td>
                  <td className="py-3 px-3 font-semibold text-slate-900">{it.itemName}</td>
                  <td className="py-3 px-3 text-[11px]">
                    <div>{it.category?.code} • {it.category?.name}</div>
                    {(it.subCategory1 || it.subCategory2) && <div className="text-slate-500">{[it.subCategory1, it.subCategory2].filter(Boolean).join(' / ')}</div>}
                  </td>
                  <td className={`py-3 px-3 text-right font-mono font-bold ${it.isOutOfStock ? 'text-rose-600' : it.isBelowMin ? 'text-amber-600' : 'text-emerald-700'}`}>
                    {formatQty(it.liveQty, it.uom)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-600">{it.minStockLevel} / {it.avgStockLevel} / {it.maxStockLevel}</td>
                  <td className="py-3 px-3 text-right font-mono">{it.shelfLifeDays ? `${it.shelfLifeDays} d` : 'N/A'}</td>
                  <td className="py-3 px-3 text-[11px]">
                    <div>{it.storageLocation || '—'}</div>
                    <div className="text-slate-500">{it.preferredSupplier?.name || '—'}</div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono">
                    <div>{formatCurrency(it.avgUnitCost)}</div>
                    <div className="text-[10px] text-slate-500">{formatCurrency(it.stockValue)}</div>
                  </td>
                  <td className="py-3 px-3 text-right">
                    {canRmManageMasters(role) && (
                      <button type="button" onClick={() => openEdit(it)} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"><Edit2 className="w-3.5 h-3.5" /></button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && items.length === 0 && <tr><td colSpan={9} className="py-10 text-center text-slate-400">No items added yet. Click &ldquo;Add Item&rdquo; to start building your Item Master.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">{editing ? `Edit Item — ${editing.itemCode}` : 'Add New RM Item'}</h3>
              <button type="button" onClick={() => setShowModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold">Item Code *</span>
                <input required value={form.itemCode} onChange={(e) => setForm({ ...form, itemCode: e.target.value })} placeholder="e.g. RM-CCL-16" className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono uppercase" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Item Name *</span>
                <input required value={form.itemName} onChange={(e) => setForm({ ...form, itemName: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Main Category (RFMS1–RFMS10) *</span>
                <select required value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">Select Category</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">UOM (Unit of Measurement) *</span>
                <input required value={form.uom} onChange={(e) => setForm({ ...form, uom: e.target.value })} placeholder="NOS, KG, LTR, SHEET, SQM" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Sub Category 1</span>
                <input value={form.subCategory1} onChange={(e) => setForm({ ...form, subCategory1: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Sub Category 2</span>
                <input value={form.subCategory2} onChange={(e) => setForm({ ...form, subCategory2: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <label className="space-y-1">
                  <span className="font-semibold">Min Stock</span>
                  <input type="number" step="any" value={form.minStockLevel} onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Avg Stock</span>
                  <input type="number" step="any" value={form.avgStockLevel} onChange={(e) => setForm({ ...form, avgStockLevel: e.target.value })} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Max Stock</span>
                  <input type="number" step="any" value={form.maxStockLevel} onChange={(e) => setForm({ ...form, maxStockLevel: e.target.value })} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                </label>
              </div>
              <label className="space-y-1">
                <span className="font-semibold">Shelf Life (Days, if applicable)</span>
                <input type="number" value={form.shelfLifeDays} onChange={(e) => setForm({ ...form, shelfLifeDays: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Near-Expiry Alert Days</span>
                <input type="number" value={form.nearExpiryDays} onChange={(e) => setForm({ ...form, nearExpiryDays: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Storage Location</span>
                <input value={form.storageLocation} onChange={(e) => setForm({ ...form, storageLocation: e.target.value })} placeholder="Rack A-02 / Bin 3" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Preferred Supplier</span>
                <select value={form.preferredSupplierId} onChange={(e) => setForm({ ...form, preferredSupplierId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">None</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierCode} — {s.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Default Unit Price (₹)</span>
                <input type="number" step="any" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Std Consumption per SQM</span>
                <input type="number" step="any" value={form.standardConsumptionPerSqm} onChange={(e) => setForm({ ...form, standardConsumptionPerSqm: e.target.value })} placeholder="Optional (for Std vs Actual)" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Save Item'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
