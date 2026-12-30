'use client';

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Download, Edit2, ExternalLink, Eye, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  canRmManageMasters,
  exportRowsToExcelCsv,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatQty,
  isRmSuperAdmin,
  resolveRmUploadUrl,
  RM_STATUS_BADGE,
  rmFetchJson as fetchApi,
} from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';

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
  isActive: true,
};

export default function RmItemsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [taxonomy, setTaxonomy] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subCat1Filter, setSubCat1Filter] = useState('');
  const [subCat2Filter, setSubCat2Filter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [stockStatus, setStockStatus] = useState('');
  const [sortBy, setSortBy] = useState<'CODE_ASC' | 'NEWEST' | 'NAME_ASC'>('CODE_ASC');
  const [recentItemCode, setRecentItemCode] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [editing, setEditing] = useState<any>(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');
  const [codeBreakdown, setCodeBreakdown] = useState<any>(null);
  const [codeLoading, setCodeLoading] = useState(false);
  const [manualCodeEdited, setManualCodeEdited] = useState(false);
  const [addingNewSc1, setAddingNewSc1] = useState(false);
  const [addingNewSc2, setAddingNewSc2] = useState(false);
  const codeReqIdRef = useRef(0);
  const listReqIdRef = useRef(0);

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('stockStatus')) setStockStatus(sp.get('stockStatus')!);
    if (sp.get('categoryId')) setCategoryId(sp.get('categoryId')!);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadMeta = useCallback(async () => {
    try {
      const [cats, sups, tax] = await Promise.all([
        fetchApi('/rm-store/categories'),
        fetchApi('/rm-store/suppliers'),
        fetchApi('/rm-store/items/taxonomy'),
      ]);
      setCategories(Array.isArray(cats) ? cats : []);
      setSuppliers(Array.isArray(sups) ? sups : []);
      setTaxonomy(Array.isArray(tax) ? tax : []);
    } catch {
      // Meta errors surface on primary load or user refresh
    }
  }, []);

  const loadItems = useCallback(async () => {
    const reqId = ++listReqIdRef.current;
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (categoryId) qs.set('categoryId', categoryId);
      if (stockStatus) qs.set('stockStatus', stockStatus);
      const its = await fetchApi(`/rm-store/items${qs.toString() ? `?${qs}` : ''}`);
      if (reqId !== listReqIdRef.current) return;
      setItems(Array.isArray(its) ? its : []);
    } catch (err: any) {
      if (reqId !== listReqIdRef.current) return;
      setError(err?.message || 'Failed to load item master');
    } finally {
      if (reqId === listReqIdRef.current) setIsLoading(false);
    }
  }, [debouncedSearch, categoryId, stockStatus]);

  const loadData = useCallback(async () => {
    await Promise.all([loadMeta(), loadItems()]);
  }, [loadMeta, loadItems]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setError('');
    try {
      const data = await fetchApi(`/rm-store/items/${id}`);
      setDetail(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load item detail');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDelete = async (it: any) => {
    if (!confirm(`Delete item "${it.itemCode} — ${it.itemName}"?\n(Only allowed when item has zero linked ERP history.)`)) return;
    setError('');
    setSuccessMsg('');
    try {
      await fetchApi(`/rm-store/items/${it.id}`, { method: 'DELETE' });
      setSuccessMsg(`Deleted ${it.itemCode} — ${it.itemName}`);
      if (recentItemCode === it.itemCode) setRecentItemCode('');
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const filterTaxCat = taxonomy.find((t) => t.categoryId === categoryId);
  const filterSc1Options: any[] = useMemo(() => {
    if (filterTaxCat) return filterTaxCat.subCategories1 || [];
    const seen = new Set<string>();
    const out: any[] = [];
    for (const it of items) {
      const s = String(it.subCategory1 || '').trim();
      if (s && !seen.has(s.toUpperCase())) {
        seen.add(s.toUpperCase());
        out.push({ name: s, subCategories2: [] });
      }
    }
    return out;
  }, [filterTaxCat, items]);

  const filterSc2Options: any[] = useMemo(() => {
    if (subCat1Filter) {
      const match = filterSc1Options.find((s) => s.name.trim().toUpperCase() === subCat1Filter.trim().toUpperCase());
      if (match?.subCategories2?.length) return match.subCategories2;
    }
    const seen = new Set<string>();
    const out: any[] = [];
    for (const it of items) {
      if (subCat1Filter && String(it.subCategory1 || '').trim().toUpperCase() !== subCat1Filter.trim().toUpperCase()) continue;
      const s = String(it.subCategory2 || '').trim();
      if (s && !seen.has(s.toUpperCase())) {
        seen.add(s.toUpperCase());
        out.push({ name: s });
      }
    }
    return out;
  }, [filterSc1Options, items, subCat1Filter]);

  const filteredItems = useMemo(() => {
    const list = items.filter((it) => {
      if (statusFilter === 'ACTIVE' && it.isActive === false) return false;
      if (statusFilter === 'INACTIVE' && it.isActive !== false) return false;
      if (subCat1Filter && String(it.subCategory1 || '').trim().toUpperCase() !== subCat1Filter.trim().toUpperCase()) return false;
      if (subCat2Filter && String(it.subCategory2 || '').trim().toUpperCase() !== subCat2Filter.trim().toUpperCase()) return false;
      return true;
    });
    const sorted = [...list].sort((a, b) => {
      if (recentItemCode) {
        const aRecent = a.itemCode === recentItemCode ? 1 : 0;
        const bRecent = b.itemCode === recentItemCode ? 1 : 0;
        if (aRecent !== bRecent) return bRecent - aRecent;
      }
      if (sortBy === 'NEWEST') {
        const ta = new Date(a.createdAt || 0).getTime();
        const tb = new Date(b.createdAt || 0).getTime();
        if (ta !== tb) return tb - ta;
      }
      if (sortBy === 'NAME_ASC') {
        return String(a.itemName || '').localeCompare(String(b.itemName || ''));
      }
      return String(a.itemCode || '').localeCompare(String(b.itemCode || ''));
    });
    return sorted;
  }, [items, statusFilter, subCat1Filter, subCat2Filter, sortBy, recentItemCode]);

  const handleExportCsv = () => {
    exportRowsToExcelCsv(
      `rm-item-master-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Item Code', 'Item Name', 'Main Category Code', 'Main Category', 'Sub Category 1', 'Sub Category 2', 'UOM', 'Live Stock', 'Min Stock', 'Avg Stock', 'Max Stock', 'Shelf Life (Days)', 'Location', 'Preferred Supplier', 'Unit Price (INR)', 'Stock Value (INR)', 'Status'],
      filteredItems.map((it) => [
        it.itemCode,
        it.itemName,
        it.category?.code || '',
        it.category?.name || '',
        it.subCategory1 || '',
        it.subCategory2 || '',
        it.uom,
        it.liveQty,
        it.minStockLevel,
        it.avgStockLevel,
        it.maxStockLevel,
        it.shelfLifeDays ?? '',
        it.storageLocation || '',
        it.preferredSupplier?.name || '',
        it.avgUnitCost,
        it.stockValue,
        it.isActive === false ? 'INACTIVE' : 'ACTIVE',
      ]),
    );
  };

  const activeTaxCat = taxonomy.find((t) => t.categoryId === form.categoryId);
  const sc1Options: any[] = activeTaxCat?.subCategories1 || [];
  const activeTaxSc1 = sc1Options.find(
    (s) => s.name.trim().toUpperCase() === form.subCategory1.trim().toUpperCase(),
  );
  const sc2Options: any[] = activeTaxSc1?.subCategories2 || [];

  const fetchNextCode = useCallback(async (catId: string, sc1: string, sc2: string, forceApply = false) => {
    if (!catId) return;
    const reqId = ++codeReqIdRef.current;
    setCodeLoading(true);
    try {
      const qs = new URLSearchParams({ categoryId: catId });
      if (sc1.trim()) qs.set('subCategory1', sc1.trim());
      if (sc2.trim()) qs.set('subCategory2', sc2.trim());
      const res = await fetchApi(`/rm-store/items/next-code?${qs.toString()}`);
      if (reqId !== codeReqIdRef.current) return;
      if (res?.itemCode) {
        setCodeBreakdown(res.breakdown || null);
        if (forceApply || !manualCodeEdited) {
          setForm((prev) => ({ ...prev, itemCode: res.itemCode }));
        }
      }
    } catch {
      // Non-fatal: user can still type code manually
    } finally {
      if (reqId === codeReqIdRef.current) setCodeLoading(false);
    }
  }, [manualCodeEdited]);

  useEffect(() => {
    if (showModal && !editing && form.categoryId) {
      const timer = setTimeout(() => {
        fetchNextCode(form.categoryId, form.subCategory1, form.subCategory2, false);
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [showModal, editing, form.categoryId, form.subCategory1, form.subCategory2, fetchNextCode]);

  const openCreate = () => {
    const firstCatId = categories[0]?.id || '';
    setEditing(null);
    setModalError('');
    setManualCodeEdited(false);
    setAddingNewSc1(false);
    setAddingNewSc2(false);
    setCodeBreakdown(null);
    setForm({ ...EMPTY_FORM, categoryId: firstCatId });
    setShowModal(true);
  };

  const openEdit = (it: any) => {
    setEditing(it);
    setModalError('');
    setManualCodeEdited(true);
    setAddingNewSc1(false);
    setAddingNewSc2(false);
    setCodeBreakdown(null);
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
      isActive: it.isActive !== false,
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      const minQty = Number(form.minStockLevel || 0);
      const avgQty = Number(form.avgStockLevel || 0);
      const maxQty = Number(form.maxStockLevel || 0);
      const unitPrice = Number(form.unitPrice || 0);
      const shelfLife = form.shelfLifeDays !== '' ? Number(form.shelfLifeDays) : null;
      const nearExpiry = Number(form.nearExpiryDays || 30);
      const stdCons = form.standardConsumptionPerSqm !== '' ? Number(form.standardConsumptionPerSqm) : null;
      if (minQty < 0 || avgQty < 0 || maxQty < 0 || unitPrice < 0 || (stdCons !== null && stdCons < 0)) {
        setModalError('Stock levels, unit price, and consumption rate cannot be negative.');
        setSaving(false);
        return;
      }
      if ((shelfLife !== null && shelfLife < 1) || nearExpiry < 1) {
        setModalError('Shelf life and near-expiry alert days must be at least 1.');
        setSaving(false);
        return;
      }
      if (maxQty > 0 && (minQty > maxQty || avgQty > maxQty)) {
        setModalError('Max Stock Level must be greater than or equal to Min and Avg Stock Levels.');
        setSaving(false);
        return;
      }
      const payload = {
        ...form,
        minStockLevel: minQty,
        avgStockLevel: avgQty,
        maxStockLevel: maxQty,
        shelfLifeDays: shelfLife,
        nearExpiryDays: nearExpiry,
        preferredSupplierId: form.preferredSupplierId || null,
        unitPrice,
        standardConsumptionPerSqm: stdCons,
      };
      if (editing) {
        await fetchApi(`/rm-store/items/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setSuccessMsg(`Updated ${payload.itemCode.toUpperCase()} — ${payload.itemName}`);
        setRecentItemCode(payload.itemCode.toUpperCase());
      } else {
        const created = await fetchApi('/rm-store/items', { method: 'POST', body: JSON.stringify(payload) });
        const createdCode = String(created?.itemCode || payload.itemCode).toUpperCase();
        setRecentItemCode(createdCode);
        setSuccessMsg(`Added ${createdCode} — ${payload.itemName} (shown at top of list)`);
        setSearch('');
        setCategoryId('');
        setSubCat1Filter('');
        setSubCat2Filter('');
        setStockStatus('');
        setStatusFilter('ACTIVE');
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

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Item Master List (RFMS1–RFMS10)"
        subtitle="Centralized raw material & consumable master with stock level thresholds, shelf life & standard SQM rate"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleExportCsv} disabled={filteredItems.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export Excel (CSV)
            </button>
            {canRmManageMasters(role) && (
              <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Item
              </button>
            )}
          </div>
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-emerald-700 hover:underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <input placeholder="Search code, name, sub-category, location..." value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg min-w-[230px]" />
        <select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubCat1Filter(''); setSubCat2Filter(''); }} className="px-3 py-1.5 border border-slate-200 rounded-lg">
          <option value="">All Categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
        </select>
        <select value={subCat1Filter} onChange={(e) => { setSubCat1Filter(e.target.value); setSubCat2Filter(''); }} disabled={filterSc1Options.length === 0} className="px-3 py-1.5 border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-400">
          <option value="">All Sub Cat 1</option>
          {filterSc1Options.map((s) => <option key={s.name} value={s.name}>{s.num ? `${s.num}. ` : ''}{s.name}</option>)}
        </select>
        <select value={subCat2Filter} onChange={(e) => setSubCat2Filter(e.target.value)} disabled={filterSc2Options.length === 0} className="px-3 py-1.5 border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-400">
          <option value="">All Sub Cat 2</option>
          {filterSc2Options.map((s) => <option key={s.name} value={s.name}>{s.num ? `${s.num}. ` : ''}{s.name}</option>)}
        </select>
        <select value={stockStatus} onChange={(e) => setStockStatus(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg">
          <option value="">All Stock Levels</option>
          <option value="OUT">Out of Stock (0)</option>
          <option value="BELOW_MIN">Below Min Stock</option>
          <option value="BELOW_AVG">Below Avg Stock</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg">
          <option value="ACTIVE">Active Only</option>
          <option value="INACTIVE">Inactive Only</option>
          <option value="ALL">All Status</option>
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className="px-3 py-1.5 border border-slate-200 rounded-lg" title="Sort Order">
          <option value="CODE_ASC">Sort: Code (A–Z)</option>
          <option value="NEWEST">Sort: Newest First</option>
          <option value="NAME_ASC">Sort: Name (A–Z)</option>
        </select>
        {(search || categoryId || subCat1Filter || subCat2Filter || stockStatus || statusFilter !== 'ACTIVE' || sortBy !== 'CODE_ASC') && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setDebouncedSearch('');
              setCategoryId('');
              setSubCat1Filter('');
              setSubCat2Filter('');
              setStockStatus('');
              setStatusFilter('ACTIVE');
              setSortBy('CODE_ASC');
            }}
            className="text-blue-600 font-semibold hover:underline cursor-pointer"
          >
            Reset
          </button>
        )}
        <span className="ml-auto px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold font-mono">
          Showing {filteredItems.length} of {items.length}
        </span>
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
              {filteredItems.map((it) => (
                <tr key={it.id} className={`hover:bg-slate-50 ${it.isActive === false ? 'opacity-60 bg-slate-50/60' : it.itemCode === recentItemCode ? 'bg-emerald-50/60' : ''}`}>
                  <td className="py-3 px-3 font-mono font-bold text-slate-900">
                    {it.itemCode}
                    {it.itemCode === recentItemCode && it.isActive !== false && (
                      <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-sans uppercase">New</span>
                    )}
                    {it.isActive === false && (
                      <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-sans uppercase">Inactive</span>
                    )}
                  </td>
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
                  <td className="py-3 px-3 text-right whitespace-nowrap space-x-1">
                    <button type="button" onClick={() => openDetail(it.id)} disabled={detailLoading} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer" title="View History, Batches & SOP Docs">
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {canRmManageMasters(role) && (
                      <button type="button" onClick={() => openEdit(it)} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer" title="Edit Item">
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {isRmSuperAdmin(role) && (
                      <button type="button" onClick={() => handleDelete(it)} className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete unused item (Admin only)">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && filteredItems.length === 0 && <tr><td colSpan={9} className="py-10 text-center text-slate-400">No items match the current filters.</td></tr>}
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
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold">Main Category (RFMS1–RFMS10) *</span>
                <select
                  required
                  value={form.categoryId}
                  onChange={(e) => {
                    setAddingNewSc1(false);
                    setAddingNewSc2(false);
                    setManualCodeEdited(false);
                    setForm({ ...form, categoryId: e.target.value, subCategory1: '', subCategory2: '' });
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                >
                  <option value="">Select Category</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Item Name *</span>
                <input required value={form.itemName} onChange={(e) => setForm({ ...form, itemName: e.target.value })} placeholder="e.g. DS FR-4 1.6 MM, 18 MIC" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Sub Category 1</span>
                  {!addingNewSc1 ? (
                    <button
                      type="button"
                      onClick={() => { setAddingNewSc1(true); setForm({ ...form, subCategory1: '', subCategory2: '' }); }}
                      className="text-[10px] font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      + New Sub Cat 1
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setAddingNewSc1(false); setForm({ ...form, subCategory1: '', subCategory2: '' }); }}
                      className="text-[10px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Choose Existing
                    </button>
                  )}
                </div>
                {addingNewSc1 ? (
                  <input
                    value={form.subCategory1}
                    onChange={(e) => { setManualCodeEdited(false); setForm({ ...form, subCategory1: e.target.value, subCategory2: '' }); }}
                    placeholder="Enter new Sub Category 1"
                    className="w-full px-3 py-2 border border-blue-300 bg-blue-50/40 rounded-lg"
                  />
                ) : (
                  <select
                    value={sc1Options.some((s) => s.name === form.subCategory1) ? form.subCategory1 : (form.subCategory1 ? '__CUSTOM__' : '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__NEW__') {
                        setAddingNewSc1(true);
                        setForm({ ...form, subCategory1: '', subCategory2: '' });
                        return;
                      }
                      setAddingNewSc2(false);
                      setManualCodeEdited(false);
                      setForm({ ...form, subCategory1: val === '__CUSTOM__' ? form.subCategory1 : val, subCategory2: '' });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  >
                    <option value="">None (code digit: 0)</option>
                    {sc1Options.map((s) => (
                      <option key={s.name} value={s.name}>{s.num}. {s.name}</option>
                    ))}
                    {form.subCategory1 && !sc1Options.some((s) => s.name === form.subCategory1) && (
                      <option value="__CUSTOM__">{form.subCategory1}</option>
                    )}
                    <option value="__NEW__">+ Add New Sub Category 1...</option>
                  </select>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Sub Category 2</span>
                  {form.subCategory1 && !addingNewSc2 && (
                    <button
                      type="button"
                      onClick={() => { setAddingNewSc2(true); setForm({ ...form, subCategory2: '' }); }}
                      className="text-[10px] font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      + New Sub Cat 2
                    </button>
                  )}
                  {addingNewSc2 && (
                    <button
                      type="button"
                      onClick={() => { setAddingNewSc2(false); setForm({ ...form, subCategory2: '' }); }}
                      className="text-[10px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Choose Existing
                    </button>
                  )}
                </div>
                {addingNewSc2 ? (
                  <input
                    value={form.subCategory2}
                    onChange={(e) => { setManualCodeEdited(false); setForm({ ...form, subCategory2: e.target.value }); }}
                    placeholder="Enter new Sub Category 2"
                    className="w-full px-3 py-2 border border-blue-300 bg-blue-50/40 rounded-lg"
                  />
                ) : (
                  <select
                    disabled={!form.subCategory1}
                    value={sc2Options.some((s) => s.name === form.subCategory2) ? form.subCategory2 : (form.subCategory2 ? '__CUSTOM__' : '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__NEW__') {
                        setAddingNewSc2(true);
                        setForm({ ...form, subCategory2: '' });
                        return;
                      }
                      setManualCodeEdited(false);
                      setForm({ ...form, subCategory2: val === '__CUSTOM__' ? form.subCategory2 : val });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">None (code digit: 0)</option>
                    {sc2Options.map((s) => (
                      <option key={s.name} value={s.name}>{s.num}. {s.name}</option>
                    ))}
                    {form.subCategory2 && !sc2Options.some((s) => s.name === form.subCategory2) && (
                      <option value="__CUSTOM__">{form.subCategory2}</option>
                    )}
                    {form.subCategory1 && <option value="__NEW__">+ Add New Sub Category 2...</option>}
                  </select>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Item Code (RFMS Format) *</span>
                  {!editing && (
                    <button
                      type="button"
                      onClick={() => { setManualCodeEdited(false); fetchNextCode(form.categoryId, form.subCategory1, form.subCategory2, true); }}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" /> {codeLoading ? 'Generating...' : 'Auto-Generate'}
                    </button>
                  )}
                </div>
                <input
                  required
                  value={form.itemCode}
                  onChange={(e) => { setManualCodeEdited(true); setForm({ ...form, itemCode: e.target.value.toUpperCase() }); }}
                  placeholder="e.g. RFMS11101"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono uppercase font-bold"
                />
                {!editing && codeBreakdown && (
                  <div className="text-[10px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-1 font-mono">
                    {codeBreakdown.brand} · Main <b>{codeBreakdown.mainNum}</b> · SC1 <b>{codeBreakdown.sc1Num}</b>{codeBreakdown.isNewSc1 ? ' (new)' : ''} · SC2 <b>{codeBreakdown.sc2Num}</b>{codeBreakdown.isNewSc2 ? ' (new)' : ''} · Serial <b>{codeBreakdown.serial}</b>
                  </div>
                )}
              </div>
              <label className="space-y-1">
                <span className="font-semibold">UOM (Unit of Measurement) *</span>
                <input list="rm-uom-options" required value={form.uom} onChange={(e) => setForm({ ...form, uom: e.target.value.toUpperCase() })} placeholder="NOS, KG, LTR, SHEET, SQM" className="w-full px-3 py-2 border border-slate-200 rounded-lg uppercase" />
                <datalist id="rm-uom-options">
                  {['NOS', 'PCS', 'SHEET', 'KG', 'GM', 'LTR', 'ML', 'ROLL', 'BOX', 'SET', 'PKT', 'SQM', 'MTR', 'PAIR', 'BOTTLE'].map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </label>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <label className="space-y-1">
                  <span className="font-semibold">Min Stock</span>
                  <input type="number" min="0" step="any" value={form.minStockLevel} onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Avg Stock</span>
                  <input type="number" min="0" step="any" value={form.avgStockLevel} onChange={(e) => setForm({ ...form, avgStockLevel: e.target.value })} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Max Stock</span>
                  <input type="number" min="0" step="any" value={form.maxStockLevel} onChange={(e) => setForm({ ...form, maxStockLevel: e.target.value })} className="w-full px-2.5 py-2 border border-slate-200 rounded-lg" />
                </label>
              </div>
              <label className="space-y-1">
                <span className="font-semibold">Shelf Life (Days, if applicable)</span>
                <input type="number" min="1" value={form.shelfLifeDays} onChange={(e) => setForm({ ...form, shelfLifeDays: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Near-Expiry Alert Days</span>
                <input type="number" min="1" value={form.nearExpiryDays} onChange={(e) => setForm({ ...form, nearExpiryDays: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Storage Location</span>
                <input value={form.storageLocation} onChange={(e) => setForm({ ...form, storageLocation: e.target.value })} placeholder="Rack A-02 / Bin 3" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Preferred Supplier</span>
                <select value={form.preferredSupplierId} onChange={(e) => setForm({ ...form, preferredSupplierId: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="">None</option>
                  {suppliers
                    .filter((s) => s.isActive !== false || s.id === form.preferredSupplierId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.supplierCode} — {s.name}{s.isActive === false ? ' (Inactive)' : ''}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Default Unit Price (₹)</span>
                <input type="number" min="0" step="any" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Std Consumption per SQM</span>
                <input type="number" min="0" step="any" value={form.standardConsumptionPerSqm} onChange={(e) => setForm({ ...form, standardConsumptionPerSqm: e.target.value })} placeholder="Optional (for Std vs Actual)" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              {editing && (
                <label className="flex items-center gap-2 sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span className="font-semibold text-slate-800">Active Item</span>
                  <span className="text-[10px] text-slate-500">(Uncheck to hide from Gate Entry / Issue dropdowns without deleting history)</span>
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Saving...' : 'Save Item'}</button>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-4xl max-h-[88vh] overflow-auto p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 font-mono">
                  {detail.itemCode} — <span className="font-sans">{detail.itemName}</span>
                </h3>
                <p className="text-slate-500 mt-0.5">
                  {detail.category?.code} • {detail.category?.name}
                  {[detail.subCategory1, detail.subCategory2].filter(Boolean).length > 0 && ` / ${[detail.subCategory1, detail.subCategory2].filter(Boolean).join(' / ')}`}
                  {' • '}UOM: <strong>{detail.uom}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setDetail(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
              {[
                { label: 'Live', val: detail.stockBucket?.liveQty || 0, cls: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
                { label: 'Hold', val: detail.stockBucket?.holdQty || 0, cls: 'bg-amber-50 border-amber-200 text-amber-800' },
                { label: 'Rejected', val: detail.stockBucket?.rejectedQty || 0, cls: 'bg-rose-50 border-rose-200 text-rose-800' },
                { label: 'Expired', val: detail.stockBucket?.expiredQty || 0, cls: 'bg-rose-50 border-rose-300 text-rose-900' },
                { label: 'Scrap', val: detail.stockBucket?.scrapQty || 0, cls: 'bg-slate-100 border-slate-200 text-slate-800' },
              ].map((b) => (
                <div key={b.label} className={`border rounded-lg p-2 ${b.cls}`}>
                  <div className="text-[10px] uppercase font-semibold">{b.label}</div>
                  <div className="text-sm font-mono font-bold">{formatQty(b.val, detail.uom)}</div>
                </div>
              ))}
            </div>

            <div>
              <h4 className="font-bold text-slate-800 mb-1.5">Linked SOP / TDS / MSDS Documents ({detail.documents?.length || 0})</h4>
              {(detail.documents || []).length === 0 ? (
                <p className="text-slate-400">No documents uploaded for this item yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {detail.documents.map((doc: any) => (
                    <a key={doc.id} href={resolveRmUploadUrl(doc.fileUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-blue-700 font-semibold">
                      [{doc.docType}] {doc.title} ({doc.version}) {doc.isLatestApproved ? '✓' : '(Archived)'} <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-slate-800 mb-1.5">Batches & Expiry ({detail.batches?.length || 0})</h4>
              <table className="w-full text-left border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="p-2">Batch</th><th className="p-2">Expiry</th><th className="p-2 text-right">Live</th><th className="p-2 text-right">Hold / Rej / Exp</th><th className="p-2 text-center">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(detail.batches || []).map((bt: any) => (
                    <tr key={bt.id}>
                      <td className="p-2 font-mono">{bt.batchNo}</td>
                      <td className="p-2">{formatDate(bt.expiryDate)}</td>
                      <td className="p-2 text-right font-mono font-semibold text-emerald-700">{formatQty(bt.availableQty, detail.uom)}</td>
                      <td className="p-2 text-right font-mono">{bt.holdQty || 0} / {bt.rejectedQty || 0} / {bt.expiredQty || 0}</td>
                      <td className="p-2 text-center"><span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RM_STATUS_BADGE[bt.status] || ''}`}>{bt.status}</span></td>
                    </tr>
                  ))}
                  {(detail.batches || []).length === 0 && <tr><td colSpan={5} className="p-3 text-center text-slate-400">No batches received yet.</td></tr>}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="font-bold text-slate-800 mb-1.5">Recent Stock Transactions ({detail.transactions?.length || 0})</h4>
              <table className="w-full text-left border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50 text-slate-500 uppercase"><tr><th className="p-2">Date</th><th className="p-2">Type</th><th className="p-2">Bucket</th><th className="p-2 text-right">Qty</th><th className="p-2 text-right">Balance</th><th className="p-2">Ref / User</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(detail.transactions || []).map((tx: any) => (
                    <tr key={tx.id}>
                      <td className="p-2">{formatDateTime(tx.createdAt)}</td>
                      <td className="p-2 font-mono">{tx.txType}</td>
                      <td className="p-2">{tx.bucket}</td>
                      <td className={`p-2 text-right font-mono font-bold ${tx.direction === 'IN' ? 'text-emerald-700' : 'text-rose-600'}`}>{tx.direction === 'IN' ? '+' : '-'}{tx.qty}</td>
                      <td className="p-2 text-right font-mono">{tx.balanceAfter}</td>
                      <td className="p-2 text-[11px]">{tx.sourceRef || '—'} • {tx.createdBy?.name || '—'}</td>
                    </tr>
                  ))}
                  {(detail.transactions || []).length === 0 && <tr><td colSpan={6} className="p-3 text-center text-slate-400">No transactions yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
