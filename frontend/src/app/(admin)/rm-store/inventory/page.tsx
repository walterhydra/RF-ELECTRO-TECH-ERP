'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { History, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { RmHierarchySelect } from '@/components/rm-store/RmHierarchySelect';
import { canRmEditIqc, formatCurrency, formatDate, formatDateTime, formatQty, RM_STATUS_BADGE } from '@/components/rm-store/rm-utils';

export default function RmInventoryPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [allItems, setAllItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subCategory1, setSubCategory1] = useState('');
  const [subCategory2, setSubCategory2] = useState('');
  const [bucket, setBucket] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [ledgerItem, setLedgerItem] = useState<any>(null);
  const [ledgerTx, setLedgerTx] = useState<any[]>([]);

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('bucket')) setBucket(sp.get('bucket')!.toUpperCase());
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (categoryId) qs.set('categoryId', categoryId);
      if (subCategory1) qs.set('subCategory1', subCategory1);
      if (subCategory2) qs.set('subCategory2', subCategory2);
      if (bucket !== 'ALL') qs.set('bucket', bucket);
      const [inv, cats, itemList] = await Promise.all([
        fetchApi(`/rm-store/inventory${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/categories'),
        fetchApi('/rm-store/items'),
      ]);
      setRows(Array.isArray(inv) ? inv : []);
      setCategories(Array.isArray(cats) ? cats : []);
      setAllItems(Array.isArray(itemList) ? itemList : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load inventory');
    } finally {
      setIsLoading(false);
    }
  }, [search, categoryId, subCategory1, subCategory2, bucket]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openLedger = async (item: any) => {
    setLedgerItem(item);
    try {
      const tx = await fetchApi(`/rm-store/transactions?itemId=${item.id}`);
      setLedgerTx(Array.isArray(tx) ? tx : []);
    } catch {
      setLedgerTx([]);
    }
  };

  const handleReleaseHold = async (batchId: string, decision: 'LIVE' | 'REJECTED') => {
    if (!confirm(`Move this Hold batch to ${decision}?`)) return;
    try {
      await fetchApi(`/rm-store/batches/${batchId}/release-hold`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to release hold batch');
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Inventory & Stock Buckets"
        subtitle="Separate tracking for Live, Hold, Rejected, Expired & Scrap stock with full transaction ledger"
        onRefresh={loadData}
        isLoading={isLoading}
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <input placeholder="Search item code / name..." value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg min-w-[200px]" />
        <RmHierarchySelect
          compact
          categories={categories}
          items={allItems}
          categoryId={categoryId}
          subCategory1={subCategory1}
          subCategory2={subCategory2}
          onCategoryChange={setCategoryId}
          onSubCat1Change={setSubCategory1}
          onSubCat2Change={setSubCategory2}
        />
        <div className="flex items-center gap-1 ml-auto flex-wrap">
          {['ALL', 'HOLD', 'REJECTED', 'EXPIRED', 'SCRAP'].map((b) => (
            <button key={b} type="button" onClick={() => setBucket(b)} className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${bucket === b ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>
              {b === 'ALL' ? 'All Buckets' : b}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">Live Qty</th>
                <th className="py-2.5 px-3 text-right">Hold</th>
                <th className="py-2.5 px-3 text-right">Rejected</th>
                <th className="py-2.5 px-3 text-right">Expired</th>
                <th className="py-2.5 px-3 text-right">Scrap</th>
                <th className="py-2.5 px-3 text-right">Avg Rate</th>
                <th className="py-2.5 px-3 text-right">Live Value</th>
                <th className="py-2.5 px-3 text-right">Ledger</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <React.Fragment key={r.id}>
                  <tr className="hover:bg-slate-50">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{r.itemName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{r.itemCode} • Loc: {r.storageLocation || '—'}</div>
                    </td>
                    <td className="py-3 px-3 text-[11px]">{r.category?.code} • {r.category?.name}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">{formatQty(r.liveQty, r.uom)}</td>
                    <td className="py-3 px-3 text-right font-mono text-amber-700">{r.holdQty || 0}</td>
                    <td className="py-3 px-3 text-right font-mono text-rose-600">{r.rejectedQty || 0}</td>
                    <td className="py-3 px-3 text-right font-mono text-rose-800">{r.expiredQty || 0}</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600">{r.scrapQty || 0}</td>
                    <td className="py-3 px-3 text-right font-mono">{formatCurrency(r.avgUnitCost)}</td>
                    <td className="py-3 px-3 text-right font-mono font-semibold">{formatCurrency(r.stockValue)}</td>
                    <td className="py-3 px-3 text-right">
                      <button type="button" onClick={() => openLedger(r)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[11px] font-semibold hover:bg-slate-100 cursor-pointer">
                        <History className="w-3 h-3" /> History
                      </button>
                    </td>
                  </tr>
                  {bucket === 'HOLD' && (r.batches || []).filter((bt: any) => bt.holdQty > 0).map((bt: any) => {
                    const isPurchaseHold = bt.gateEntryItem?.purchaseApprovalStatus === 'HOLD';
                    return (
                      <tr key={bt.id} className="bg-amber-50/40">
                        <td colSpan={7} className="py-2 px-6 text-[11px] text-amber-900">
                          {isPurchaseHold ? 'Purchase Hold' : 'IQC Hold'} Batch <strong>{bt.batchNo}</strong> • Hold Qty: {formatQty(bt.holdQty, r.uom)} • Exp: {formatDate(bt.expiryDate)}
                        </td>
                        <td colSpan={3} className="py-2 px-3 text-right space-x-2">
                          {isPurchaseHold ? (
                            <Link
                              href="/rm-store/gate-entry?purchaseApprovalStatus=HOLD"
                              className="inline-flex px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-semibold hover:bg-amber-700"
                            >
                              Decide in Gate Entry →
                            </Link>
                          ) : canRmEditIqc(role) ? (
                            <>
                              <button type="button" onClick={() => handleReleaseHold(bt.id, 'LIVE')} className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer">Approve → Live</button>
                              <button type="button" onClick={() => handleReleaseHold(bt.id, 'REJECTED')} className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer">Reject</button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
              {!isLoading && rows.length === 0 && (
                <tr><td colSpan={10} className="py-10 text-center text-slate-400">No inventory items found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {ledgerItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-4xl max-h-[85vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Transaction Ledger — {ledgerItem.itemCode} ({ledgerItem.itemName})</h3>
                <p className="text-[11px] text-slate-500">Complete inward, outward, return, hold, expiry & scrap history</p>
              </div>
              <button type="button" onClick={() => setLedgerItem(null)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-auto p-4">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-semibold">
                  <tr>
                    <th className="py-2 px-2">Date</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Bucket</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">Bal After</th>
                    <th className="py-2 px-2">Source</th>
                    <th className="py-2 px-2">User</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerTx.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2 px-2 whitespace-nowrap">{formatDateTime(tx.createdAt)}</td>
                      <td className="py-2 px-2 font-mono font-semibold">{tx.txType}</td>
                      <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${RM_STATUS_BADGE[tx.bucket] || ''}`}>{tx.bucket}</span></td>
                      <td className={`py-2 px-2 text-right font-mono font-bold ${tx.direction === 'IN' ? 'text-emerald-700' : 'text-rose-600'}`}>{tx.direction === 'IN' ? '+' : '-'}{tx.qty}</td>
                      <td className="py-2 px-2 text-right font-mono">{tx.balanceAfter}</td>
                      <td className="py-2 px-2">{tx.sourceRef || tx.sourceType}{tx.jobCard?.jobCardNo ? ` (${tx.jobCard.jobCardNo})` : ''}</td>
                      <td className="py-2 px-2 text-slate-500">{tx.createdBy?.name || '—'}</td>
                    </tr>
                  ))}
                  {ledgerTx.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-400">No transactions yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
