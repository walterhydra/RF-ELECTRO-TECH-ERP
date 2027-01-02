'use client';

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Check, Copy, Download, Edit2, ExternalLink, Eye, PencilLine, Plus, Printer, QrCode, Sparkles, Trash2, Upload, X } from 'lucide-react';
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
  RM_UOMS,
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
  leadTimeDays: '',
  hasExpiryCondition: false,
  iqcRequired: true,
  storageLocation: '',
  preferredSupplierId: '',
  unitPrice: '0',
  standardConsumptionPerSqm: '',
  isActive: true,
};

function parseCsvRows(text: string): Array<Record<string, string>> {
  const clean = text.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) matrix.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) matrix.push(row);
  if (matrix.length < 2) return [];

  const headerMap = matrix[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const pickKey = (norm: string): string => {
    if (norm === 'itemcode' || norm === 'code') return 'itemCode';
    if (norm === 'itemname' || norm === 'name') return 'itemName';
    if (norm === 'categorycode' || norm === 'maincategorycode' || norm === 'maincode') return 'categoryCode';
    if (norm === 'subcategory1' || norm === 'subcat1') return 'subCategory1';
    if (norm === 'subcategory2' || norm === 'subcat2') return 'subCategory2';
    if (norm === 'uom') return 'uom';
    if (norm === 'minstocklevel' || norm === 'minstock' || norm === 'min') return 'minStockLevel';
    if (norm === 'avgstocklevel' || norm === 'avgstock' || norm === 'avg') return 'avgStockLevel';
    if (norm === 'maxstocklevel' || norm === 'maxstock' || norm === 'max') return 'maxStockLevel';
    if (norm === 'shelflifedays' || norm === 'shelflife') return 'shelfLifeDays';
    if (norm === 'nearexpirydays' || norm === 'nearexpiry') return 'nearExpiryDays';
    if (norm === 'leadtimedays' || norm === 'leadtime') return 'leadTimeDays';
    if (norm === 'hasexpirycondition' || norm === 'expirycondition' || norm === 'expiryapplicable') return 'hasExpiryCondition';
    if (norm === 'iqcrequired' || norm === 'iqc') return 'iqcRequired';
    if (norm === 'storagelocation' || norm === 'location' || norm === 'rack') return 'storageLocation';
    if (norm === 'preferredsuppliercode' || norm === 'suppliercode') return 'preferredSupplierCode';
    if (norm === 'unitprice' || norm === 'unitpriceinr' || norm === 'rate' || norm === 'price') return 'unitPrice';
    if (norm === 'standardconsumptionpersqm' || norm === 'stdconsumptionpersqm') return 'standardConsumptionPerSqm';
    return '';
  };

  const out: Array<Record<string, string>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const obj: Record<string, string> = {};
    for (let c = 0; c < headerMap.length; c++) {
      const k = pickKey(headerMap[c]);
      if (k) obj[k] = (matrix[r][c] ?? '').trim();
    }
    if (obj.itemCode) out.push(obj);
  }
  return out;
}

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

  // Quick Inline Edit mode
  const [quickEditMode, setQuickEditMode] = useState(false);
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, { uom: string; minStockLevel: string; avgStockLevel: string; maxStockLevel: string; storageLocation: string; unitPrice: string }>>({});
  const [inlineSavingId, setInlineSavingId] = useState('');
  const [inlineSavedId, setInlineSavedId] = useState('');

  // Pagination
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);

  // Bulk Upload modal
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkRows, setBulkRows] = useState<Array<Record<string, string>>>([]);
  const [bulkFileName, setBulkFileName] = useState('');
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkResult, setBulkResult] = useState<any>(null);
  const [bulkError, setBulkError] = useState('');

  // QR Sticker modal
  const [qrData, setQrData] = useState<any>(null);
  const [qrLoadingId, setQrLoadingId] = useState('');
  const [qrCopied, setQrCopied] = useState(false);

  // Duplicate-name warning inside Add/Edit modal
  const [dupMatches, setDupMatches] = useState<any[]>([]);
  const dupReqIdRef = useRef(0);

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
    if (sp.get('search')) {
      const q = sp.get('search')!;
      setSearch(q);
      setDebouncedSearch(q);
    }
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
      if (stockStatus && stockStatus !== 'ABOVE_MAX') qs.set('stockStatus', stockStatus);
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

  const openQr = async (it: any) => {
    setQrLoadingId(it.id);
    setError('');
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const data = await fetchApi(`/rm-store/items/${it.id}/qr?origin=${encodeURIComponent(origin)}`);
      setQrData(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate QR sticker');
    } finally {
      setQrLoadingId('');
    }
  };

  const copyQrCode = async () => {
    if (!qrData?.itemCode) return;
    try {
      await navigator.clipboard.writeText(qrData.itemCode);
      setQrCopied(true);
      setTimeout(() => setQrCopied(false), 1600);
    } catch {
      // Ignore clipboard failures on non-HTTPS origins
    }
  };

  const downloadQrPng = () => {
    if (!qrData?.qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrData.qrDataUrl;
    a.download = `${qrData.itemCode}-QR.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const printQrSticker = () => {
    if (!qrData) return;
    const win = window.open('', '_blank', 'width=520,height=340');
    if (!win) {
      window.print();
      return;
    }
    const esc = (s: string) => String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]!));
    win.document.write(`<!doctype html><html><head><title>${esc(qrData.itemCode)} — Bin Label</title><style>
      @page{size:auto;margin:8mm}
      *{box-sizing:border-box}
      body{font-family:Inter,system-ui,-apple-system,sans-serif;margin:0;padding:12px;display:flex;justify-content:center;align-items:center;background:#fff;color:#0f172a}
      .label{width:380px;border:1.5px solid #0f172a;border-radius:6px;overflow:hidden;background:#fff}
      .hdr{background:#0f172a;color:#fff;padding:6px 12px;display:flex;justify-content:space-between;align-items:center;font-size:9px;font-weight:700;letter-spacing:.9px;text-transform:uppercase}
      .hdr span.sub{color:#cbd5e1;font-weight:600;letter-spacing:.6px}
      .body{display:flex;align-items:center;gap:14px;padding:12px}
      .qrbox{width:124px;height:124px;border:1px solid #e2e8f0;border-radius:4px;padding:5px;flex-shrink:0;display:flex;align-items:center;justify-content:center}
      .qrbox img{width:100%;height:100%;display:block}
      .info{min-width:0;flex:1}
      .lbl{font-size:8px;font-weight:700;letter-spacing:.8px;color:#64748b;text-transform:uppercase}
      .code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:21px;font-weight:800;letter-spacing:.3px;color:#0f172a;margin:2px 0 6px;line-height:1}
      .name{font-size:11px;font-weight:600;color:#1e293b;line-height:1.35;word-break:break-word}
      .cat{font-size:9px;color:#64748b;margin-top:4px}
      .foot{display:grid;grid-template-columns:1.2fr .7fr 1.1fr;border-top:1px solid #cbd5e1;background:#f8fafc}
      .cell{padding:6px 10px;border-right:1px solid #e2e8f0}
      .cell:last-child{border-right:none}
      .cell .k{font-size:7.5px;font-weight:700;letter-spacing:.7px;color:#64748b;text-transform:uppercase}
      .cell .v{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10.5px;font-weight:700;color:#0f172a;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    </style></head><body><div class="label">
      <div class="hdr"><span>R.F. Electrotech</span><span class="sub">RM Store • Bin Label</span></div>
      <div class="body">
        <div class="qrbox"><img src="${qrData.qrDataUrl}" alt="QR" /></div>
        <div class="info">
          <div class="lbl">Material Code</div>
          <div class="code">${esc(qrData.itemCode)}</div>
          <div class="name">${esc(qrData.itemName)}</div>
          ${qrData.subCategory1 ? `<div class="cat">${esc(qrData.subCategory1)}</div>` : ''}
        </div>
      </div>
      <div class="foot">
        <div class="cell"><div class="k">Category</div><div class="v">${esc(qrData.categoryCode)}</div></div>
        <div class="cell"><div class="k">UOM</div><div class="v">${esc(qrData.uom)}</div></div>
        <div class="cell"><div class="k">Rack / Bin</div><div class="v">${esc(qrData.storageLocation || '—')}</div></div>
      </div>
    </div><script>window.onload=function(){window.print();setTimeout(function(){window.close();},300);};</script></body></html>`);
    win.document.close();
  };

  const getDraft = (it: any) =>
    inlineDrafts[it.id] || {
      uom: it.uom || 'NOS',
      minStockLevel: String(it.minStockLevel ?? 0),
      avgStockLevel: String(it.avgStockLevel ?? 0),
      maxStockLevel: String(it.maxStockLevel ?? 0),
      storageLocation: it.storageLocation || '',
      unitPrice: String(it.unitPrice ?? 0),
    };

  const updateDraft = (id: string, it: any, field: string, value: string) => {
    setInlineDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || getDraft(it)), [field]: value },
    }));
  };

  const saveInlineRow = async (it: any) => {
    const d = getDraft(it);
    const minStockLevel = Number(d.minStockLevel || 0);
    const avgStockLevel = Number(d.avgStockLevel || 0);
    const maxStockLevel = Number(d.maxStockLevel || 0);
    const unitPrice = Number(d.unitPrice || 0);
    if (minStockLevel < 0 || avgStockLevel < 0 || maxStockLevel < 0 || unitPrice < 0) {
      setError(`Row ${it.itemCode}: negative values are not allowed.`);
      return;
    }
    if (maxStockLevel > 0 && (minStockLevel > maxStockLevel || avgStockLevel > maxStockLevel)) {
      setError(`Row ${it.itemCode}: Max Stock must be >= Min and Avg Stock.`);
      return;
    }
    setInlineSavingId(it.id);
    setError('');
    try {
      await fetchApi(`/rm-store/items/${it.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          uom: d.uom.trim().toUpperCase() || 'NOS',
          minStockLevel,
          avgStockLevel,
          maxStockLevel,
          storageLocation: d.storageLocation.trim(),
          unitPrice,
        }),
      });
      setInlineSavedId(it.id);
      setTimeout(() => setInlineSavedId((cur) => (cur === it.id ? '' : cur)), 2000);
      loadItems();
    } catch (err: any) {
      setError(err?.message || `Failed to save ${it.itemCode}`);
    } finally {
      setInlineSavingId('');
    }
  };

  const downloadBulkTemplate = () => {
    exportRowsToExcelCsv(
      `rm-item-master-bulk-template-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'itemCode',
        'itemName',
        'categoryCode',
        'subCategory1',
        'subCategory2',
        'uom',
        'minStockLevel',
        'avgStockLevel',
        'maxStockLevel',
        'shelfLifeDays',
        'nearExpiryDays',
        'leadTimeDays',
        'hasExpiryCondition',
        'iqcRequired',
        'storageLocation',
        'preferredSupplierCode',
        'unitPrice',
        'standardConsumptionPerSqm',
      ],
      items.map((it) => [
        it.itemCode,
        it.itemName,
        it.category?.code || '',
        it.subCategory1 || '',
        it.subCategory2 || '',
        it.uom || 'NOS',
        it.minStockLevel ?? 0,
        it.avgStockLevel ?? 0,
        it.maxStockLevel ?? 0,
        it.shelfLifeDays ?? '',
        it.nearExpiryDays ?? 30,
        it.leadTimeDays ?? '',
        it.hasExpiryCondition ? 'YES' : 'NO',
        it.iqcRequired !== false ? 'YES' : 'NO',
        it.storageLocation || '',
        it.preferredSupplier?.supplierCode || '',
        it.unitPrice ?? 0,
        it.standardConsumptionPerSqm ?? '',
      ]),
    );
  };

  const handleBulkFileChange = async (file?: File | null) => {
    setBulkError('');
    setBulkResult(null);
    if (!file) {
      setBulkRows([]);
      setBulkFileName('');
      return;
    }
    try {
      const txt = await file.text();
      const parsed = parseCsvRows(txt);
      if (parsed.length === 0) {
        setBulkError('No valid rows found. Ensure row 1 has headers (itemCode, itemName, categoryCode, ...).');
        setBulkRows([]);
      } else {
        setBulkRows(parsed);
        setBulkFileName(file.name);
      }
    } catch {
      setBulkError('Could not read CSV file.');
    }
  };

  const handleBulkSubmit = async () => {
    if (bulkRows.length === 0) return;
    setBulkUploading(true);
    setBulkError('');
    setBulkResult(null);
    try {
      const res = await fetchApi('/rm-store/items/bulk-upsert', {
        method: 'POST',
        body: JSON.stringify({ rows: bulkRows }),
      });
      setBulkResult(res);
      setSuccessMsg(`Bulk update complete: ${res.created || 0} created, ${res.updated || 0} updated${res.errors?.length ? `, ${res.errors.length} error(s)` : ''}.`);
      loadData();
    } catch (err: any) {
      setBulkError(err?.message || 'Bulk upload failed');
    } finally {
      setBulkUploading(false);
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
      if (stockStatus === 'ABOVE_MAX' && !(Number(it.maxStockLevel || 0) > 0 && Number(it.liveQty || 0) > Number(it.maxStockLevel || 0))) return false;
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

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    if (pageSize === 0) return filteredItems;
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, pageSize, safePage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, categoryId, subCat1Filter, subCat2Filter, stockStatus, statusFilter, sortBy, pageSize]);

  useEffect(() => {
    if (!showModal) {
      setDupMatches([]);
      return;
    }
    const q = form.itemName.trim();
    if (q.length < 3) {
      setDupMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      const reqId = ++dupReqIdRef.current;
      try {
        const qs = new URLSearchParams({ name: q });
        if (editing?.id) qs.set('excludeId', editing.id);
        const matches = await fetchApi(`/rm-store/items/check-duplicate?${qs.toString()}`);
        if (reqId === dupReqIdRef.current) {
          setDupMatches(Array.isArray(matches) ? matches : []);
        }
      } catch {
        // Non-fatal soft check
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [showModal, form.itemName, editing?.id]);

  const handleExportCsv = () => {
    exportRowsToExcelCsv(
      `rm-item-master-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Item Code', 'Item Name', 'Main Category Code', 'Main Category', 'Sub Category 1', 'Sub Category 2', 'UOM', 'Live Stock', 'Min Stock', 'Avg Stock', 'Max Stock', 'Lead Time (Days)', 'Expiry Condition', 'Shelf Life (Days)', 'Location', 'Preferred Supplier', 'Unit Price (INR)', 'Stock Value (INR)', 'Status'],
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
        it.leadTimeDays ?? '',
        it.hasExpiryCondition ? 'YES' : 'NO',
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
      leadTimeDays: it.leadTimeDays != null ? String(it.leadTimeDays) : '',
      hasExpiryCondition: Boolean(it.hasExpiryCondition),
      iqcRequired: it.iqcRequired !== false,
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
      const leadTime = form.leadTimeDays !== '' ? Number(form.leadTimeDays) : null;
      const stdCons = form.standardConsumptionPerSqm !== '' ? Number(form.standardConsumptionPerSqm) : null;
      if (minQty < 0 || avgQty < 0 || maxQty < 0 || unitPrice < 0 || (stdCons !== null && stdCons < 0) || (leadTime !== null && leadTime < 0)) {
        setModalError('Stock levels, lead time, unit price, and consumption rate cannot be negative.');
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
        leadTimeDays: leadTime,
        hasExpiryCondition: Boolean(form.hasExpiryCondition),
        iqcRequired: Boolean(form.iqcRequired),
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
          <div className="flex items-center gap-2 flex-wrap">
            {isRmSuperAdmin(role) && (
              <>
                <button
                  type="button"
                  onClick={() => setQuickEditMode((q) => !q)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    quickEditMode ? 'bg-amber-50 border-amber-300 text-amber-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <PencilLine className="w-3.5 h-3.5" /> {quickEditMode ? 'Exit Quick Edit' : 'Quick Edit'}
                </button>
                <button
                  type="button"
                  onClick={() => { setBulkError(''); setBulkResult(null); setBulkRows([]); setBulkFileName(''); setShowBulkModal(true); }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Bulk Update (CSV)
                </button>
              </>
            )}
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
          <option value="ABOVE_MAX">Above Max Stock</option>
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
                <th className="py-2.5 px-3 text-left min-w-[144px]">Lead / Rules</th>
                <th className="py-2.5 px-3">Location / Supplier</th>
                <th className="py-2.5 px-3 text-right">Rate / Value</th>
                <th className="py-2.5 px-3 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedItems.map((it) => {
                const d = quickEditMode ? getDraft(it) : null;
                return (
                <tr key={it.id} className={`hover:bg-slate-50 ${it.isActive === false ? 'opacity-60 bg-slate-50/60' : inlineSavedId === it.id ? 'bg-emerald-50' : it.itemCode === recentItemCode ? 'bg-emerald-50/60' : ''}`}>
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
                    {quickEditMode && d ? (
                      <select
                        value={d.uom}
                        onChange={(e) => updateDraft(it.id, it, 'uom', e.target.value)}
                        className="w-20 px-1 py-1 border border-amber-300 rounded text-xs text-slate-900 bg-white"
                        title="UOM"
                      >
                        {RM_UOMS.map((u) => <option key={u} value={u}>{u}</option>)}
                        {!RM_UOMS.some((u) => u.toUpperCase() === String(d.uom || '').toUpperCase()) && d.uom && (
                          <option value={d.uom}>{d.uom}</option>
                        )}
                      </select>
                    ) : (
                      formatQty(it.liveQty, it.uom)
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-600">
                    {quickEditMode && d ? (
                      <div className="inline-flex items-center gap-1">
                        <input type="number" min="0" value={d.minStockLevel} onChange={(e) => updateDraft(it.id, it, 'minStockLevel', e.target.value)} className="w-14 px-1 py-1 border border-amber-300 rounded text-[11px] bg-white" title="Min" />
                        <input type="number" min="0" value={d.avgStockLevel} onChange={(e) => updateDraft(it.id, it, 'avgStockLevel', e.target.value)} className="w-14 px-1 py-1 border border-amber-300 rounded text-[11px] bg-white" title="Avg" />
                        <input type="number" min="0" value={d.maxStockLevel} onChange={(e) => updateDraft(it.id, it, 'maxStockLevel', e.target.value)} className="w-14 px-1 py-1 border border-amber-300 rounded text-[11px] bg-white" title="Max" />
                      </div>
                    ) : (
                      `${it.minStockLevel} / ${it.avgStockLevel} / ${it.maxStockLevel}`
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-left whitespace-nowrap align-middle min-w-[144px]">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border leading-none ${
                          it.iqcRequired !== false
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-teal-50 text-teal-700 border-teal-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            it.iqcRequired !== false ? 'bg-blue-600' : 'bg-teal-600'
                          }`}
                        />
                        {it.iqcRequired !== false ? 'IQC' : 'Direct'}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border leading-none ${
                          it.hasExpiryCondition
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200'
                        }`}
                      >
                        {it.hasExpiryCondition ? 'Exp: Yes' : 'Exp: No'}
                      </span>
                    </div>
                    {(it.leadTimeDays != null || it.shelfLifeDays) && (
                      <div className="mt-1 text-[10px] font-mono text-slate-500 flex items-center gap-2">
                        {it.leadTimeDays != null && <span>Lead: <strong className="text-slate-700">{it.leadTimeDays}d</strong></span>}
                        {it.shelfLifeDays ? <span>Shelf: <strong className="text-slate-700">{it.shelfLifeDays}d</strong></span> : null}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-[11px]">
                    {quickEditMode && d ? (
                      <input value={d.storageLocation} onChange={(e) => updateDraft(it.id, it, 'storageLocation', e.target.value)} placeholder="Rack / Bin" className="w-28 px-1.5 py-1 border border-amber-300 rounded text-[11px] bg-white" />
                    ) : (
                      <div>{it.storageLocation || '—'}</div>
                    )}
                    <div className="text-slate-500">{it.preferredSupplier?.name || '—'}</div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono">
                    {quickEditMode && d ? (
                      <input type="number" min="0" step="any" value={d.unitPrice} onChange={(e) => updateDraft(it.id, it, 'unitPrice', e.target.value)} className="w-20 px-1.5 py-1 border border-amber-300 rounded text-[11px] text-right bg-white" title="Unit Price (₹)" />
                    ) : (
                      <>
                        <div>{formatCurrency(it.avgUnitCost)}</div>
                        <div className="text-[10px] text-slate-500">{formatCurrency(it.stockValue)}</div>
                      </>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap space-x-1">
                    {quickEditMode && isRmSuperAdmin(role) ? (
                      <button
                        type="button"
                        disabled={inlineSavingId === it.id}
                        onClick={() => saveInlineRow(it)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                          inlineSavedId === it.id ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        <Check className="w-3 h-3" /> {inlineSavingId === it.id ? '...' : inlineSavedId === it.id ? 'Saved' : 'Save'}
                      </button>
                    ) : (
                      <>
                        <button type="button" onClick={() => openQr(it)} disabled={qrLoadingId === it.id} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer" title="Print Rack / Bin QR Sticker">
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => openDetail(it.id)} disabled={detailLoading} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer" title="View History, Batches & SOP Docs">
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {isRmSuperAdmin(role) && (
                          <button type="button" onClick={() => openEdit(it)} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 cursor-pointer" title="Edit Item (Admin only)">
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isRmSuperAdmin(role) && (
                          <button type="button" onClick={() => handleDelete(it)} className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete unused item (Admin only)">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
              })}
              {!isLoading && filteredItems.length === 0 && <tr><td colSpan={9} className="py-10 text-center text-slate-400">No items match the current filters.</td></tr>}
            </tbody>
          </table>
        </div>
        {/* Pagination Footer */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-600">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2 py-1 border border-slate-200 rounded bg-white font-semibold"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={0}>All</option>
            </select>
            <span className="font-mono text-slate-500">
              {filteredItems.length === 0
                ? '0 items'
                : pageSize === 0
                  ? `1–${filteredItems.length} of ${filteredItems.length}`
                  : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, filteredItems.length)} of ${filteredItems.length}`}
            </span>
          </div>
          {pageSize > 0 && totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <span className="font-mono text-slate-700">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Shared UOM datalist restricted to the 6 approved units */}
      <datalist id="rm-uom-options">
        {RM_UOMS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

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
              <div className="space-y-1">
                <span className="font-semibold">Item Name *</span>
                <input required value={form.itemName} onChange={(e) => setForm({ ...form, itemName: e.target.value })} placeholder="e.g. DS FR-4 1.6 MM, 18 MIC" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                {dupMatches.length > 0 && (
                  <div className="text-[10px] bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-2 py-1 space-y-0.5">
                    <div className="font-semibold">Similar item(s) already exist:</div>
                    {dupMatches.map((m) => (
                      <div key={m.id} className="truncate font-mono">
                        {m.itemCode} — <span className="font-sans">{m.itemName}</span> ({m.category?.code}{m.isActive === false ? ', Inactive' : ''})
                      </div>
                    ))}
                  </div>
                )}
              </div>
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
                <select required value={form.uom} onChange={(e) => setForm({ ...form, uom: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white">
                  {RM_UOMS.map((u) => <option key={u} value={u}>{u}</option>)}
                  {!RM_UOMS.some((u) => u.toUpperCase() === String(form.uom || '').toUpperCase()) && form.uom && (
                    <option value={form.uom}>{form.uom} (Existing)</option>
                  )}
                </select>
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
                <span className="font-semibold">Lead Time (Days)</span>
                <input type="number" min="0" value={form.leadTimeDays} onChange={(e) => setForm({ ...form, leadTimeDays: e.target.value })} placeholder="Days to procure" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </label>
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-blue-200 bg-blue-50/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.iqcRequired)}
                    onChange={(e) => setForm({ ...form, iqcRequired: e.target.checked })}
                    className="w-4 h-4 mt-0.5 accent-blue-700"
                  />
                  <div>
                    <div className="font-semibold text-blue-950">IQC Required</div>
                    <div className="text-[10px] text-blue-800/80">Checked → Routes to IQC after Store Verification. Unchecked → Moves directly to Store.</div>
                  </div>
                </label>
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-200 bg-amber-50/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.hasExpiryCondition)}
                    onChange={(e) => setForm({ ...form, hasExpiryCondition: e.target.checked })}
                    className="w-4 h-4 mt-0.5 accent-amber-600"
                  />
                  <div>
                    <div className="font-semibold text-amber-950">Expiry Condition</div>
                    <div className="text-[10px] text-amber-800/80">Checked → Mfg Date &amp; Expiry Date mandatory during Gate Entry. Unchecked → Optional.</div>
                  </div>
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

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              <div><span className="text-slate-500">Min / Avg / Max:</span> <strong className="font-mono">{detail.minStockLevel} / {detail.avgStockLevel} / {detail.maxStockLevel}</strong></div>
              <div><span className="text-slate-500">Lead Time:</span> <strong className="font-mono">{detail.leadTimeDays != null ? `${detail.leadTimeDays} days` : '—'}</strong></div>
              <div><span className="text-slate-500">IQC Routing:</span> <strong className={detail.iqcRequired !== false ? 'text-blue-700' : 'text-teal-700'}>{detail.iqcRequired !== false ? 'Mandatory IQC' : 'Direct to Store'}</strong></div>
              <div><span className="text-slate-500">Expiry Condition:</span> <strong className={detail.hasExpiryCondition ? 'text-amber-700' : 'text-slate-700'}>{detail.hasExpiryCondition ? 'YES (Mandatory at Gate)' : 'NO (Optional)'}</strong></div>
              <div><span className="text-slate-500">Shelf Life:</span> <strong className="font-mono">{detail.shelfLifeDays ? `${detail.shelfLifeDays} days` : 'N/A'}</strong></div>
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

      {/* Bulk CSV Import / Update Modal */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] overflow-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Bulk Item Update / Import (Excel CSV)</h3>
                <p className="text-[11px] text-slate-500">Download template, fill UOM / Min-Avg-Max / Price / Location / Shelf Life / Supplier Code, and upload once.</p>
              </div>
              <button type="button" onClick={() => setShowBulkModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {bulkError && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg font-semibold">{bulkError}</div>}
            <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <button type="button" onClick={downloadBulkTemplate} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold hover:bg-slate-100 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> 1. Download Template ({items.length} Items)
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> 2. Choose Updated CSV
                <input type="file" accept=".csv,text/csv" onChange={(e) => handleBulkFileChange(e.target.files?.[0])} className="hidden" />
              </label>
              {bulkFileName && <span className="font-mono text-slate-700">{bulkFileName} ({bulkRows.length} rows ready)</span>}
            </div>
            <p className="text-[10px] text-slate-500">
              Existing items are matched by <b>itemCode</b> and updated safely (<b>Live Stock balances are never overwritten</b>). Blank cells keep existing values. New rows require <b>itemCode</b>, <b>itemName</b>, and <b>categoryCode</b> (RFMS1–RFMS10).
            </p>
            {bulkResult && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-3 space-y-2">
                <div className="font-bold">
                  Done: {bulkResult.created} created • {bulkResult.updated} updated • {bulkResult.skipped} skipped • {bulkResult.errors?.length || 0} error(s)
                </div>
                {bulkResult.errors?.length > 0 && (
                  <div className="max-h-36 overflow-y-auto bg-white border border-rose-200 rounded p-2 text-[11px] text-rose-800 space-y-1">
                    {bulkResult.errors.map((er: any, idx: number) => (
                      <div key={idx} className="font-mono">Row {er.row} ({er.itemCode}): {er.message}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setShowBulkModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Close</button>
              <button type="button" disabled={bulkUploading || bulkRows.length === 0} onClick={handleBulkSubmit} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold disabled:opacity-40 cursor-pointer">
                {bulkUploading ? 'Uploading...' : `3. Upload & Update (${bulkRows.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Rack / Bin QR Sticker Modal */}
      {qrData && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setQrData(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-[460px] overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 leading-tight">Rack / Bin QR Label</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">Scan with phone camera to open item details</p>
              </div>
              <button
                type="button"
                onClick={() => setQrData(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Label Preview Area */}
            <div className="p-5 bg-slate-50/80">
              <div className="bg-white border border-slate-900/80 rounded-lg overflow-hidden shadow-xs">
                <div className="bg-slate-900 text-white px-3.5 py-2 flex items-center justify-between text-[9px] font-bold tracking-[0.12em] uppercase">
                  <span>R.F. Electrotech</span>
                  <span className="text-slate-300 font-semibold tracking-[0.08em]">RM Store • Bin Label</span>
                </div>

                <div className="p-4 flex items-center gap-4">
                  <div className="w-[120px] h-[120px] shrink-0 rounded-md border border-slate-200 bg-white p-1.5 flex items-center justify-center">
                    <img
                      src={qrData.qrDataUrl}
                      alt={`QR ${qrData.itemCode}`}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div>
                      <div className="text-[9px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        Material Code
                      </div>
                      <div className="font-mono text-[22px] font-extrabold text-slate-900 leading-tight tracking-tight">
                        {qrData.itemCode}
                      </div>
                    </div>
                    <p className="text-[11.5px] font-semibold text-slate-700 leading-snug break-words">
                      {qrData.itemName}
                    </p>
                    {qrData.subCategory1 && (
                      <div className="text-[10px] text-slate-500 truncate">
                        {qrData.subCategory1}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 border-t border-slate-200 bg-slate-50 divide-x divide-slate-200">
                  <div className="px-3 py-2">
                    <div className="text-[8px] font-bold uppercase tracking-[0.08em] text-slate-400">Category</div>
                    <div className="font-mono text-[11px] font-bold text-slate-900 mt-0.5 truncate">{qrData.categoryCode}</div>
                  </div>
                  <div className="px-3 py-2">
                    <div className="text-[8px] font-bold uppercase tracking-[0.08em] text-slate-400">UOM</div>
                    <div className="font-mono text-[11px] font-bold text-slate-900 mt-0.5 truncate">{qrData.uom}</div>
                  </div>
                  <div className="px-3 py-2">
                    <div className="text-[8px] font-bold uppercase tracking-[0.08em] text-slate-400">Rack / Bin</div>
                    <div className="font-mono text-[11px] font-bold text-slate-900 mt-0.5 truncate">{qrData.storageLocation || '—'}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-2 bg-white">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={copyQrCode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {qrCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {qrCopied ? 'Copied' : 'Copy Code'}
                </button>
                <button
                  type="button"
                  onClick={downloadQrPng}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> PNG
                </button>
              </div>
              <button
                type="button"
                onClick={printQrSticker}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print Label
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
