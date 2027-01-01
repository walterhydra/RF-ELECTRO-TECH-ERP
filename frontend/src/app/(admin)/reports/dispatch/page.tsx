'use client';

import React, { useEffect, useState } from 'react';
import { Truck, Download, RefreshCw, ArrowLeft } from 'lucide-react';
import { getApiBaseUrl, fetchApi } from '@/lib/utils';

export default function DispatchReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/reports/dispatch');
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json)) setData(json);
        else if (json && Array.isArray(json.data)) setData(json.data);
        else setData([]);
      } else {
        setError(res.status === 401 ? 'Session expired (401). Please sign in again.' : `Failed to load report (HTTP ${res.status}).`);
        setData([]);
      }
    } catch (err) {
      console.error(err);
      setError('Unable to reach server. Please check connection and retry.');
      setData([]);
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

  const getCustomerName = (r: any) =>
    r?.customerName ||
    r?.jobCard?.customerPO?.customer?.companyName ||
    '—';

  const getQtyDispatched = (r: any) =>
    Number(r?.qtyDispatched ?? r?.dispatchedQty ?? 0);

  const getDispatchStatus = (r: any) =>
    r?.status || r?.deliveryStatus || 'DISPATCHED';

  const getDispatchDate = (r: any) =>
    r?.dispatchDate || r?.createdAt || null;

  const exportCsv = () => {
    if (!Array.isArray(data) || data.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Dispatch No', 'Job Card No', 'Customer', 'Vehicle / LR No', 'Qty Dispatched (PCS)', 'Dispatched Area (SQM)', 'Status', 'Date'];
    const csvContent = [
      headers.join(','),
      ...data.map((r) => [
        esc(r.dispatchNo || ''),
        esc(r.jobCard?.jobCardNo || ''),
        esc(getCustomerName(r)),
        esc(r.vehicleNo || r.trackingLrNo || ''),
        getQtyDispatched(r),
        Number(r.dispatchedSqm ?? 0).toFixed(2),
        esc(getDispatchStatus(r)),
        esc(getDispatchDate(r) ? new Date(getDispatchDate(r)).toLocaleDateString('en-GB') : ''),
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dispatch_report_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const safeData = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-6 p-6 max-w-[1400px] mx-auto pb-16 bg-slate-100 min-h-screen text-slate-900 font-sans">
      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <a href="/reports" className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </a>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Dispatch & Delivery History Report</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-50 text-amber-800 font-semibold border border-amber-200">
                Gate Pass Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Challan history, gate pass compliance, carrier tracking & delivered PCB volumes.</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button onClick={fetchReport} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 shadow-2xs">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button onClick={exportCsv} className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm">
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 text-xs font-bold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button onClick={fetchReport} className="px-3 py-1.5 bg-rose-600 text-white rounded-lg cursor-pointer">Retry</button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-white border border-amber-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-amber-700 uppercase font-mono">Total Dispatched PCBs</div>
          <div className="text-lg font-black text-amber-950 font-mono mt-0.5">
            {safeData.reduce((s, r) => s + getQtyDispatched(r), 0).toLocaleString()} PCBs
          </div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-emerald-700 uppercase font-mono">Total Dispatched Area (SQM)</div>
          <div className="text-lg font-black text-emerald-950 font-mono mt-0.5">
            {safeData.reduce((s, r) => s + Number(r.dispatchedSqm ?? 0), 0).toFixed(2)} Sqm
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">Challan / Gate Pass #</th>
                <th className="py-3.5 px-4">Customer Company</th>
                <th className="py-3.5 px-4">Vehicle / LR #</th>
                <th className="py-3.5 px-4 text-right">Dispatched (PCB / SQM)</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin text-amber-500 mx-auto mb-2" />
                    <p className="font-medium text-xs">Loading dispatch report data...</p>
                  </td>
                </tr>
              ) : safeData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <Truck className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-medium text-sm">No dispatch records found.</p>
                  </td>
                </tr>
              ) : (
                safeData.map((row: any, i: number) => (
                  <tr key={row.id || i} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">{row.dispatchNo}</td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{getCustomerName(row)}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">{row.vehicleNo || row.trackingLrNo || '—'}</td>
                    <td className="py-3.5 px-4 text-right font-mono">
                      <div className="font-bold text-amber-800">{getQtyDispatched(row).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-emerald-700 font-semibold">{Number(row.dispatchedSqm ?? 0).toFixed(2)} Sqm</div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {getDispatchStatus(row)}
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
