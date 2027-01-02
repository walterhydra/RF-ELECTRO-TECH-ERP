'use client';

import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, ShoppingCart, Calendar, Building2, Cpu, CheckCircle2, ArrowLeft } from 'lucide-react';
import { format } from 'date-fns';
import { getApiBaseUrl, fetchApi } from '@/lib/utils';

export default function OrdersReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchReport = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchApi('/reports/orders');
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json)) {
          setData(json);
        } else if (json && Array.isArray(json.data)) {
          setData(json.data);
        } else {
          setData([]);
        }
      } else {
        const posRes = await fetchApi('/customer-pos');
        if (posRes.ok) {
          const posJson = await posRes.json();
          setData(Array.isArray(posJson) ? posJson : []);
        } else {
          setData([]);
          setErrorMsg(`Failed to load orders report (HTTP ${res.status}).`);
        }
      }
    } catch (error) {
      console.error('Error fetching order report:', error);
      setData([]);
      setErrorMsg('Unable to reach server. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
    const handleModuleChange = () => fetchReport();
    window.addEventListener('erp-module-changed', handleModuleChange);
    return () => window.removeEventListener('erp-module-changed', handleModuleChange);
  }, []);

  const safeFormatDate = (val: unknown) => {
    if (!val) return '—';
    const d = new Date(val as string);
    return isNaN(d.getTime()) ? '—' : format(d, 'dd MMM yyyy');
  };

  const exportCsv = () => {
    if (!Array.isArray(data) || data.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['PO No', 'Customer', 'Product', 'Order Qty (PCS)', 'Area (SQM)', 'WIP (PCS / SQM)', 'Pending (PCS / SQM)', 'Completed (PCS / SQM)', 'PO Date', 'Expected Delivery', 'Status'];
    const csvContent = [
      headers.map(esc).join(','),
      ...data.map((r) =>
        [
          r.poNo || '',
          r.customer?.companyName || '',
          r.product?.name || '',
          r.orderQty || 0,
          Number(r.orderAreaSqm || 0).toFixed(2),
          `${r.wipPcbQty || 0} / ${Number(r.wipSqm || 0).toFixed(2)}`,
          `${r.pendingPcbQty || 0} / ${Number(r.pendingSqm || 0).toFixed(2)}`,
          `${r.completedPcbQty || 0} / ${Number(r.completedSqm || 0).toFixed(2)}`,
          r.poDate ? new Date(r.poDate).toLocaleDateString() : '',
          r.expectedDeliveryDate ? new Date(r.expectedDeliveryDate).toLocaleDateString() : '',
          r.status || '',
        ]
          .map(esc)
          .join(','),
      ),
    ].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `orders_report_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const safeData = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-6 p-6 max-w-[1400px] mx-auto pb-16 bg-slate-100 min-h-screen text-slate-900 font-sans">
      
      {/* Header */}
      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <a
            href="/reports"
            className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors shrink-0"
            title="Back to Reports Hub"
          >
            <ArrowLeft className="w-5 h-5" />
          </a>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Customer PO Production Status Report</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                Commercial Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Comprehensive breakdown of customer purchase orders and their real-time manufacturing stage progress.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={fetchReport}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={exportCsv}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-xs font-semibold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={fetchReport} className="underline cursor-pointer">Retry</button>
        </div>
      )}

      {/* Main Data Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">PO Number</th>
                <th className="py-3.5 px-4">Customer Company</th>
                <th className="py-3.5 px-4">Product Name</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Order (PCB / SQM)</th>
                <th className="py-3.5 px-4 whitespace-nowrap">PO Date</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Expected Delivery</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin text-amber-500 mx-auto mb-2" />
                    <p className="font-medium text-xs">Loading PO status report data...</p>
                  </td>
                </tr>
              ) : safeData.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <ShoppingCart className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-medium text-sm">No customer purchase orders found.</p>
                  </td>
                </tr>
              ) : (
                safeData.map((row: any, i: number) => (
                  <tr key={row.id || i} className="hover:bg-slate-50/80 transition-colors">
                    
                    {/* PO Number */}
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                        {row.poNo}
                      </span>
                    </td>

                    {/* Customer */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-semibold text-slate-900">{row.customer?.companyName || '—'}</span>
                      </div>
                    </td>

                    {/* Product */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <Cpu className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span className="font-semibold text-slate-900">{row.product?.name || '—'}</span>
                      </div>
                    </td>

                    {/* Order Qty & SQM */}
                    <td className="py-3.5 px-4 text-right font-mono whitespace-nowrap">
                      <div className="font-bold text-slate-900">
                        {row.orderQty ? Number(row.orderQty).toLocaleString() : 0} <span className="text-[10px] font-normal text-slate-500">pcs</span>
                      </div>
                      <div className="text-[10.5px] font-semibold text-emerald-700">
                        {Number(row.orderAreaSqm || 0).toFixed(2)} Sqm
                      </div>
                    </td>

                    {/* PO Date */}
                    <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {safeFormatDate(row.poDate)}
                    </td>

                    {/* Expected Delivery */}
                    <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 text-amber-700 font-semibold">
                        <Calendar className="w-3 h-3 text-amber-500 shrink-0" />
                        <span>{safeFormatDate(row.expectedDeliveryDate)}</span>
                      </div>
                    </td>

                    {/* Status */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        row.status === 'COMPLETED' || row.status === 'READY'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : row.status === 'IN_PRODUCTION'
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-blue-50 text-blue-700 border border-blue-200'
                      }`}>
                        {row.status || 'OPEN'}
                      </span>
                    </td>

                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
}
