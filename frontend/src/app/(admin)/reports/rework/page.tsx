'use client';

import React, { useEffect, useState } from 'react';
import { Activity, Download, RefreshCw, ArrowLeft } from 'lucide-react';
import { getApiBaseUrl, fetchApi } from '@/lib/utils';

export default function ReworkReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/reports/rework');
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

  const getStageLabel = (r: any) =>
    typeof r?.currentStage === 'string'
      ? r.currentStage
      : r?.currentStage?.name || '—';

  const getParentLot = (r: any) =>
    r?.parentJobCardNo ||
    r?.parentSubJobCard?.subJobCardNo ||
    r?.jobCard?.jobCardNo ||
    '—';

  const exportCsv = () => {
    if (!Array.isArray(data) || data.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Sub Job Card', 'Parent Lot', 'Rework Qty (PCS)', 'Rework Area (SQM)', 'Current Stage', 'Status'];
    const csvContent = [
      headers.join(','),
      ...data.map((r) => [
        esc(r.subJobCardNo || ''),
        esc(getParentLot(r)),
        Number(r.totalPcbQty ?? r.qty ?? 0),
        Number(r.areaSqm ?? r.custPnlAreaSqm ?? r.prodPnlAreaSqm ?? 0).toFixed(3),
        esc(getStageLabel(r)),
        esc(r.status || ''),
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rework_report_${new Date().toISOString().split('T')[0]}.csv`;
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
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Rework Lot Traceability Report</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-indigo-50 text-indigo-700 font-semibold border border-indigo-200">
                Recovery Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Active rework lots, parent lot traceability & stage recovery success rates.</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button onClick={fetchReport} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 shadow-2xs">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button onClick={exportCsv} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm">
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
        <div className="bg-white border border-indigo-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-indigo-700 uppercase font-mono">Total Rework PCBs</div>
          <div className="text-lg font-black text-indigo-950 font-mono mt-0.5">
            {safeData.reduce((s, r) => s + Number(r.totalPcbQty ?? r.qty ?? 0), 0).toLocaleString()} PCBs
          </div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-emerald-700 uppercase font-mono">Total Rework Area (SQM)</div>
          <div className="text-lg font-black text-emerald-950 font-mono mt-0.5">
            {safeData.reduce((s, r) => s + Number(r.areaSqm ?? r.custPnlAreaSqm ?? r.prodPnlAreaSqm ?? 0), 0).toFixed(2)} Sqm
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">Sub-Job Card</th>
                <th className="py-3.5 px-4">Parent Lot</th>
                <th className="py-3.5 px-4 text-right">Rework (PCB / SQM)</th>
                <th className="py-3.5 px-4">Current Stage</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin text-indigo-500 mx-auto mb-2" />
                    <p className="font-medium text-xs">Loading rework report data...</p>
                  </td>
                </tr>
              ) : safeData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-medium text-sm">No active rework lots in queue.</p>
                  </td>
                </tr>
              ) : (
                safeData.map((row: any, i: number) => (
                  <tr key={row.id || i} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">{row.subJobCardNo}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">{getParentLot(row)}</td>
                    <td className="py-3.5 px-4 text-right font-mono">
                      <div className="font-bold text-indigo-700">{Number(row.totalPcbQty ?? row.qty ?? 0).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-emerald-700 font-semibold">{Number(row.areaSqm ?? row.custPnlAreaSqm ?? row.prodPnlAreaSqm ?? 0).toFixed(2)} Sqm</div>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{getStageLabel(row)}</td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        {row.status || 'REWORK'}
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
