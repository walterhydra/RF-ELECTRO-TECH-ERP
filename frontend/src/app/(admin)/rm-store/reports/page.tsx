'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Download, Printer } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { RmItemSelect } from '@/components/rm-store/RmItemSelect';
import { exportRowsToExcelCsv, formatCurrency, formatDate, formatDateTime } from '@/components/rm-store/rm-utils';

const REPORTS = [
  { key: 'daily-inward', label: '1. Daily Inward Report' },
  { key: 'monthly-inward', label: '2. Monthly Inward Report' },
  { key: 'current-inventory', label: '3. Current Inventory Report' },
  { key: 'stock-valuation', label: '4. Stock Valuation Report' },
  { key: 'material-issue', label: '5. Material Issue Report' },
  { key: 'material-return', label: '6. Material Return Report' },
  { key: 'iqc-status', label: '7. IQC OK / Rejected Report' },
  { key: 'expiry', label: '8. Expiry Report' },
  { key: 'scrap', label: '9. Scrap Report' },
  { key: 'consumption', label: '10. Consumption Report' },
  { key: 'purchase-pending', label: '11. Purchase Pending Report' },
  { key: 'item-ledger', label: '12. Item Transaction History' },
];

function buildColumns(reportType: string): Array<{ header: string; get: (r: any) => string | number }> {
  switch (reportType) {
    case 'daily-inward':
    case 'monthly-inward':
      return [
        { header: 'Entry No', get: (r) => r.entryNo },
        { header: 'Date', get: (r) => formatDateTime(r.createdAt) },
        { header: 'Item Code', get: (r) => r.item?.itemCode || '' },
        { header: 'Item Name', get: (r) => r.item?.itemName || '' },
        { header: 'Supplier', get: (r) => r.supplier?.name || '' },
        { header: 'Qty', get: (r) => r.receivedQty },
        { header: 'UOM', get: (r) => r.item?.uom || '' },
        { header: 'Store Status', get: (r) => r.storeStatus },
        { header: 'Purchase Decision', get: (r) => r.purchaseApprovalStatus || 'NOT_REQUIRED' },
        { header: 'Overall Status', get: (r) => r.overallStatus || '' },
        { header: 'Route', get: (r) => r.routingType || '' },
        { header: 'IQC Status', get: (r) => r.iqcStatus },
        { header: 'Delivered By', get: (r) => r.deliveredBy || '' },
        { header: 'Transport', get: (r) => r.transportMode || '' },
        { header: 'Vehicle No', get: (r) => r.vehicleNumber || '' },
      ];
    case 'current-inventory':
    case 'stock-valuation':
      return [
        { header: 'Item Code', get: (r) => r.itemCode },
        { header: 'Item Name', get: (r) => r.itemName },
        { header: 'Category', get: (r) => `${r.category?.code || ''} ${r.category?.name || ''}`.trim() },
        { header: 'Live Qty', get: (r) => r.liveQty },
        { header: 'Hold', get: (r) => r.holdQty },
        { header: 'Rejected', get: (r) => r.rejectedQty },
        { header: 'Expired', get: (r) => r.expiredQty },
        { header: 'Scrap', get: (r) => r.scrapQty },
        { header: 'Avg Rate', get: (r) => formatCurrency(r.avgUnitCost) },
        { header: 'Live Value', get: (r) => formatCurrency(r.stockValue) },
      ];
    case 'material-issue':
      return [
        { header: 'Issue No', get: (r) => r.issueNo },
        { header: 'Date', get: (r) => formatDateTime(r.issuedAt) },
        { header: 'Item Code', get: (r) => r.item?.itemCode || '' },
        { header: 'Item Name', get: (r) => r.item?.itemName || '' },
        { header: 'Department', get: (r) => r.department?.name || '' },
        { header: 'Material Given To', get: (r) => r.materialGivenTo || r.employeeName || '' },
        { header: 'Process HOD', get: (r) => r.processHodName || '' },
        { header: 'Job Card', get: (r) => r.jobCard?.jobCardNo || 'General' },
        { header: 'Issued Qty', get: (r) => r.issuedQty },
        { header: 'Returned Qty', get: (r) => r.returnedQty || 0 },
      ];
    case 'material-return':
      return [
        { header: 'Return No', get: (r) => r.returnNo },
        { header: 'Date', get: (r) => formatDateTime(r.returnedAt) },
        { header: 'Ref Issue', get: (r) => r.issue?.issueNo || '' },
        { header: 'Item Code', get: (r) => r.item?.itemCode || '' },
        { header: 'Item Name', get: (r) => r.item?.itemName || '' },
        { header: 'Return Qty', get: (r) => r.returnQty },
        { header: 'Reason', get: (r) => r.reason || '' },
      ];
    case 'iqc-status':
      return [
        { header: 'Entry No', get: (r) => r.entryNo },
        { header: 'Date', get: (r) => formatDateTime(r.iqcInspectedAt || r.createdAt) },
        { header: 'Item Code', get: (r) => r.item?.itemCode || '' },
        { header: 'Item Name', get: (r) => r.item?.itemName || '' },
        { header: 'Category', get: (r) => r.item?.category?.code || '' },
        { header: 'Supplier', get: (r) => r.supplier?.name || '' },
        { header: 'QC By', get: (r) => r.qcPerformedByName || '' },
        { header: 'QC Contact', get: (r) => r.qcPerformedContact || '' },
        { header: 'MTC', get: (r) => (r.mtcReportUrl ? 'Attached' : 'Missing') },
        { header: 'Status', get: (r) => r.iqcStatus },
        { header: 'OK Qty', get: (r) => r.iqcApprovedQty || 0 },
        { header: 'Rejected Qty', get: (r) => r.iqcRejectedQty || 0 },
        { header: 'Hold Qty', get: (r) => r.iqcHoldQty || 0 },
      ];
    case 'expiry':
      return [
        { header: 'Batch No', get: (r) => r.batchNo },
        { header: 'Item Code', get: (r) => r.item?.itemCode || '' },
        { header: 'Item Name', get: (r) => r.item?.itemName || '' },
        { header: 'Mfg Date', get: (r) => formatDate(r.mfgDate) },
        { header: 'Expiry Date', get: (r) => formatDate(r.expiryDate) },
        { header: 'Days Remaining', get: (r) => r.daysRemaining ?? '' },
        { header: 'Available Qty', get: (r) => r.availableQty },
        { header: 'Expired Qty', get: (r) => r.expiredQty || 0 },
        { header: 'Status', get: (r) => r.status },
      ];
    case 'scrap':
      return [
        { header: 'Scrap No', get: (r) => r.scrapNo },
        { header: 'Date', get: (r) => formatDateTime(r.createdAt) },
        { header: 'Material', get: (r) => r.scrapMaterialName || r.item?.itemName || '' },
        { header: 'Code / Type', get: (r) => (r.isPredefinedScrap ? 'Predefined' : r.item?.itemCode || '') },
        { header: 'Process', get: (r) => r.scrapProcess || r.department?.name || '' },
        { header: 'Qty', get: (r) => `${r.qty} ${r.unit || r.item?.uom || ''}`.trim() },
        { header: 'Value', get: (r) => (r.totalValue ? formatCurrency(r.totalValue) : '') },
        { header: 'Buyer', get: (r) => r.purchasingBusinessName || '' },
        { header: 'Status', get: (r) => r.status },
      ];
    case 'consumption':
      return [
        { header: 'Issue No', get: (r) => r.issueNo },
        { header: 'Date', get: (r) => formatDate(r.date) },
        { header: 'Item', get: (r) => `${r.itemCode} — ${r.itemName}` },
        { header: 'Department', get: (r) => r.departmentName },
        { header: 'Job Card', get: (r) => r.jobCardNo },
        { header: 'SQM', get: (r) => r.productionSqm },
        { header: 'Actual Qty', get: (r) => r.actualConsumptionQty },
        { header: 'Std Qty', get: (r) => r.standardQty ?? '' },
        { header: 'Variance', get: (r) => r.varianceQty ?? '' },
        { header: 'Value', get: (r) => formatCurrency(r.value) },
      ];
    case 'purchase-pending':
      return [
        { header: 'PR No', get: (r) => r.prNo },
        { header: 'Date', get: (r) => formatDateTime(r.createdAt) },
        { header: 'Code / Type', get: (r) => (r.purchaseType === 'NEW' ? 'NEW' : r.item?.itemCode || '') },
        { header: 'Material Name', get: (r) => r.item?.itemName || r.newMaterialName || '' },
        { header: 'Dept', get: (r) => r.departmentName || r.department?.name || '' },
        { header: 'Purchaser', get: (r) => r.purchaserName || '' },
        { header: 'Priority', get: (r) => (r.priority || 'NORMAL').replace(/_/g, ' ') },
        { header: 'Req / Recv', get: (r) => `${r.requestedQty} / ${r.receivedQty || 0}` },
        { header: 'PO / PI', get: (r) => r.poNo || r.piNo || '' },
        { header: 'Age', get: (r) => r.pendingDuration?.label || '' },
        { header: 'Status', get: (r) => r.status },
      ];
    default:
      return [
        { header: 'Date', get: (r) => formatDateTime(r.createdAt) },
        { header: 'Item Code', get: (r) => r.item?.itemCode || '' },
        { header: 'Item Name', get: (r) => r.item?.itemName || '' },
        { header: 'Type', get: (r) => r.txType },
        { header: 'Bucket', get: (r) => r.bucket },
        { header: 'Dir', get: (r) => r.direction },
        { header: 'Qty', get: (r) => r.qty },
        { header: 'Balance After', get: (r) => r.balanceAfter },
        { header: 'Source Ref', get: (r) => r.sourceRef || '' },
        { header: 'User', get: (r) => r.createdBy?.name || '' },
      ];
  }
}

export default function RmReportsPage() {
  const [reportType, setReportType] = useState('current-inventory');
  const [rows, setRows] = useState<any[]>([]);
  const [lookups, setLookups] = useState<any>({ categories: [], items: [], departments: [] });
  const [date, setDate] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemId, setItemId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [generatedAt, setGeneratedAt] = useState('');

  useEffect(() => {
    setGeneratedAt(new Date().toLocaleString('en-IN'));
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('type')) setReportType(sp.get('type')!);
    if (sp.get('categoryId')) setCategoryId(sp.get('categoryId')!);
    if (sp.get('status')) setStatus(sp.get('status')!);
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (date) qs.set('date', date);
      if (month) qs.set('month', month);
      if (year) qs.set('year', year);
      if (categoryId) qs.set('categoryId', categoryId);
      if (itemId) qs.set('itemId', itemId);
      if (departmentId) qs.set('departmentId', departmentId);
      if (status) qs.set('status', status);
      const [rep, lkp] = await Promise.all([
        fetchApi(`/rm-store/reports/${reportType}${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/lookups'),
      ]);
      setRows(Array.isArray(rep?.rows) ? rep.rows : []);
      setLookups(lkp || { categories: [], items: [], departments: [] });
    } catch (err: any) {
      setError(err?.message || 'Failed to load report');
    } finally {
      setIsLoading(false);
    }
  }, [reportType, date, month, year, categoryId, itemId, departmentId, status]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const cols = buildColumns(reportType);
  const reportLabel = REPORTS.find((r) => r.key === reportType)?.label || reportType;

  const handleExportExcel = () => {
    exportRowsToExcelCsv(
      `rm-store-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.header),
      rows.map((r) => cols.map((c) => c.get(r))),
    );
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="RM Store Reports Center (12 Reports)"
        subtitle="Real-time reports with Date, Month, Year, Item, Category & Department filters • Excel, PDF & Print"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleExportExcel} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export Excel (CSV)
            </button>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer">
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
          </div>
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold print:hidden">{error}</div>}

      {/* Report Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 print:hidden">
        {REPORTS.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setReportType(r.key)}
            className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border text-left transition-colors cursor-pointer ${
              reportType === r.key ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs print:hidden">
        <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setMonth(''); setYear(''); }} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" title="Date Filter" />
        <input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setDate(''); setYear(''); }} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" title="Month Filter" />
        <input type="number" placeholder="Year (e.g. 2026)" value={year} onChange={(e) => { setYear(e.target.value); setDate(''); setMonth(''); }} className="px-2.5 py-1.5 border border-slate-200 rounded-lg w-32" />
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="px-2.5 py-1.5 border border-slate-200 rounded-lg">
          <option value="">All Categories</option>
          {lookups.categories.map((c: any) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
        </select>
        <RmItemSelect
          items={lookups.items}
          value={itemId}
          onChange={setItemId}
          emptyLabel="All Items"
          className="min-w-[240px]"
        />
        <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="px-2.5 py-1.5 border border-slate-200 rounded-lg">
          <option value="">All Departments</option>
          {lookups.departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {(date || month || year || categoryId || itemId || departmentId || status) && (
          <button type="button" onClick={() => { setDate(''); setMonth(''); setYear(''); setCategoryId(''); setItemId(''); setDepartmentId(''); setStatus(''); }} className="text-blue-600 font-semibold hover:underline cursor-pointer">
            Reset
          </button>
        )}
      </div>

      {/* Print header */}
      <div className="hidden print:block mb-4">
        <h2 className="text-lg font-bold">R.F. ELECTROTECH — RM Store: {reportLabel}</h2>
        <p className="text-xs text-slate-600">Generated: {generatedAt}</p>
      </div>

      {/* Report Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
          <span className="font-bold text-slate-800">{reportLabel}</span>
          <span className="font-mono text-slate-500">{rows.length} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>{cols.map((c) => <th key={c.header} className="py-2.5 px-3 whitespace-nowrap">{c.header}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, i) => (
                <tr key={r.id || i} className="hover:bg-slate-50">
                  {cols.map((c) => <td key={c.header} className="py-2.5 px-3 whitespace-nowrap">{c.get(r)}</td>)}
                </tr>
              ))}
              {!isLoading && rows.length === 0 && (
                <tr><td colSpan={cols.length} className="py-10 text-center text-slate-400">No records found for selected filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
