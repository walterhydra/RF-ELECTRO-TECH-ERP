'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { formatDate, formatQty } from '@/components/rm-store/rm-utils';

export default function RmShelfLifePage() {
  const [data, setData] = useState<{ nearExpiry: any[]; expired: any[]; healthy: any[] }>({ nearExpiry: [], expired: [], healthy: [] });
  const [tab, setTab] = useState<'expired' | 'near' | 'healthy'>('near');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    if (t === 'expired' || t === 'near' || t === 'healthy') setTab(t);
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetchApi('/rm-store/shelf-life');
      setData(res || { nearExpiry: [], expired: [], healthy: [] });
    } catch (err: any) {
      setError(err?.message || 'Failed to load shelf life data');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rows = tab === 'expired' ? data.expired : tab === 'near' ? data.nearExpiry : data.healthy;

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Shelf Life & Expiry Monitoring"
        subtitle="Batch-wise tracking — expired materials are automatically moved out of Live Stock & blocked from issue"
        onRefresh={loadData}
        isLoading={isLoading}
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={() => setTab('expired')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'expired' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-rose-700 border-rose-200'}`}>
          Expired — Blocked ({data.expired.length})
        </button>
        <button type="button" onClick={() => setTab('near')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'near' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-amber-700 border-amber-200'}`}>
          Near to Expiry ({data.nearExpiry.length})
        </button>
        <button type="button" onClick={() => setTab('healthy')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${tab === 'healthy' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-emerald-700 border-emerald-200'}`}>
          Healthy Batches ({data.healthy.length})
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Batch No</th>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-3">Mfg Date</th>
                <th className="py-2.5 px-3">Expiry Date</th>
                <th className="py-2.5 px-3 text-right">Total Shelf Life</th>
                <th className="py-2.5 px-3 text-right">Remaining</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3 font-mono font-bold">{b.batchNo}</td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{b.item?.itemName}</div>
                    <div className="text-[10px] font-mono text-slate-500">{b.item?.itemCode}</div>
                  </td>
                  <td className="py-3 px-3">{b.gateEntry?.supplier?.name || '—'}</td>
                  <td className="py-3 px-3">{formatDate(b.mfgDate)}</td>
                  <td className="py-3 px-3 font-semibold">{formatDate(b.expiryDate)}</td>
                  <td className="py-3 px-3 text-right font-mono">{b.totalShelfLifeDays ? `${b.totalShelfLifeDays} d` : '—'}</td>
                  <td className={`py-3 px-3 text-right font-mono font-bold ${b.daysRemaining < 0 ? 'text-rose-700' : b.daysRemaining <= (b.item?.nearExpiryDays || 30) ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {b.daysRemaining < 0 ? `Expired ${Math.abs(b.daysRemaining)}d ago` : `${b.daysRemaining} d`}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold">{formatQty(tab === 'expired' ? (b.expiredQty || b.availableQty) : b.availableQty, b.item?.uom)}</td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && (
                <tr><td colSpan={8} className="py-10 text-center text-slate-400">No batches in this category.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
