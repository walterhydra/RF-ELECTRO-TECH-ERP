'use client';

import React, { useEffect, useState } from 'react';
import { Cpu, Download, RefreshCw, ArrowLeft } from 'lucide-react';
import { getApiBaseUrl, fetchApi } from '@/lib/utils';

export default function JobCardsReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/reports/job-cards');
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

  const getProductCode = (r: any) =>
    r?.productCode || r?.product?.code || r?.rfePartCode || '—';

  const getSubLotsCount = (r: any) =>
    Number(r?.subJobCardsCount ?? r?.subJobCards?.length ?? 0);

  const exportCsv = () => {
    if (!Array.isArray(data) || data.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Job Card No', 'Product Code', 'Total Qty', 'Sub-Job Batches', 'Status', 'Created Date'];
    const csvContent = [
      headers.join(','),
      ...data.map((r) => [
        esc(r.jobCardNo || ''),
        esc(getProductCode(r)),
        Number(r.totalPcbQty ?? r.totalQty ?? 0),
        getSubLotsCount(r),
        esc(r.status || ''),
        esc(r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-GB') : ''),
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `job_cards_report_${new Date().toISOString().split('T')[0]}.csv`;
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
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Job Card Launch & Completion Report</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-purple-50 text-purple-700 font-semibold border border-purple-200">
                Lot Lead Time Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Job Card launch status, sub-job lot batches & overall completion cycle times.</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button onClick={fetchReport} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 shadow-2xs">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button onClick={exportCsv} className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm">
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

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">Job Card #</th>
                <th className="py-3.5 px-4">Product Code</th>
                <th className="py-3.5 px-4 text-right">Total Qty</th>
                <th className="py-3.5 px-4 text-right">Sub-Job Batches</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin text-purple-500 mx-auto mb-2" />
                    <p className="font-medium text-xs">Loading job card report data...</p>
                  </td>
                </tr>
              ) : safeData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <Cpu className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-medium text-sm">No job cards found.</p>
                  </td>
                </tr>
              ) : (
                safeData.map((row: any, i: number) => (
                  <tr key={row.id || i} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">{row.jobCardNo}</td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{getProductCode(row)}</td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-purple-700">{Number(row.totalPcbQty ?? row.totalQty ?? 0).toLocaleString()} pcs</td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900">{getSubLotsCount(row)} Batches</td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                        {row.status || 'ACTIVE'}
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
