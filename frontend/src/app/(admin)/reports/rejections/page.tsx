'use client';

import React, { useEffect, useState } from 'react';
import { PieChart, Download, RefreshCw, ArrowLeft } from 'lucide-react';
import { getApiBaseUrl, fetchApi } from '@/lib/utils';

export default function RejectionsReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/reports/rejections');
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

  const getQtyRejected = (r: any) =>
    Number(r?.qtyRejected ?? r?.totalRejected ?? 0);

  const getSqmRejected = (r: any) =>
    Number(r?.qtyRejectedSqm ?? r?.totalRejectedSqm ?? 0);

  const getReasonText = (r: any) => {
    if (r?.reason) return r.reason;
    const entries = Object.entries(r?.reasons || {}) as Array<[string, number]>;
    if (entries.length === 0) return 'Standard Scrap';
    return entries.sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`).join(', ');
  };

  const exportCsv = () => {
    if (!Array.isArray(data) || data.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Stage Code', 'Stage Name', 'Total Rejected (PCS)', 'Total Rejected (SQM)', 'Scrapped (PCS)', 'Scrapped (SQM)', 'Reworked (PCS)', 'Reworked (SQM)', 'Pending Review (PCS)', 'Pending Review (SQM)', 'Defect Reason'];
    const csvContent = [
      headers.join(','),
      ...data.map((r) => [
        esc(r.stageCode || 'QC'),
        esc(r.stageName || ''),
        getQtyRejected(r),
        getSqmRejected(r).toFixed(3),
        Number(r.totalScrapped ?? 0),
        Number(r.totalScrappedSqm ?? 0).toFixed(3),
        Number(r.totalReworked ?? 0),
        Number(r.totalReworkedSqm ?? 0).toFixed(3),
        Number(r.pendingReview ?? 0),
        Number(r.pendingReviewSqm ?? 0).toFixed(3),
        esc(getReasonText(r)),
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rejections_report_${new Date().toISOString().split('T')[0]}.csv`;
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
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Rejection & Scrap Summary Report</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-rose-50 text-rose-700 font-semibold border border-rose-200">
                QC Scrap Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Process-wise rejection analysis, defect Pareto breakdown, and QC scrap disposition totals.</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button onClick={fetchReport} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 shadow-2xs">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button onClick={exportCsv} className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm">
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

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-rose-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-rose-700 uppercase font-mono">Total Rejected</div>
          <div className="text-base font-black text-rose-950 font-mono mt-0.5">{safeData.reduce((s, r) => s + getQtyRejected(r), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-rose-700 font-mono">{safeData.reduce((s, r) => s + getSqmRejected(r), 0).toFixed(2)} Sqm</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-slate-600 uppercase font-mono">Scrapped</div>
          <div className="text-base font-black text-slate-900 font-mono mt-0.5">{safeData.reduce((s, r) => s + Number(r.totalScrapped || 0), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-slate-600 font-mono">{safeData.reduce((s, r) => s + Number(r.totalScrappedSqm || 0), 0).toFixed(2)} Sqm</div>
        </div>
        <div className="bg-white border border-indigo-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-indigo-700 uppercase font-mono">Reworked</div>
          <div className="text-base font-black text-indigo-950 font-mono mt-0.5">{safeData.reduce((s, r) => s + Number(r.totalReworked || 0), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-indigo-700 font-mono">{safeData.reduce((s, r) => s + Number(r.totalReworkedSqm || 0), 0).toFixed(2)} Sqm</div>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-amber-700 uppercase font-mono">Pending QC Review</div>
          <div className="text-base font-black text-amber-950 font-mono mt-0.5">{safeData.reduce((s, r) => s + Number(r.pendingReview || 0), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-amber-700 font-mono">{safeData.reduce((s, r) => s + Number(r.pendingReviewSqm || 0), 0).toFixed(2)} Sqm</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">Stage Code</th>
                <th className="py-3.5 px-4">Stage Name</th>
                <th className="py-3.5 px-4 text-right">Rejected (PCB / SQM)</th>
                <th className="py-3.5 px-4 text-right">Pending QC (PCB / SQM)</th>
                <th className="py-3.5 px-4">Defect Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin text-rose-500 mx-auto mb-2" />
                    <p className="font-medium text-xs">Loading rejection report data...</p>
                  </td>
                </tr>
              ) : safeData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <PieChart className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-medium text-sm">No rejection logs recorded.</p>
                  </td>
                </tr>
              ) : (
                safeData.map((row: any, i: number) => (
                  <tr key={row.stageName || i} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">{row.stageCode || 'QC'}</span>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{row.stageName}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-rose-700">
                      <div className="font-bold">{getQtyRejected(row).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-rose-600/80">{getSqmRejected(row).toFixed(2)} Sqm</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-amber-700">
                      <div className="font-bold">{Number(row.pendingReview || 0).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-amber-600/80">{Number(row.pendingReviewSqm || 0).toFixed(2)} Sqm</div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">{getReasonText(row)}</td>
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
