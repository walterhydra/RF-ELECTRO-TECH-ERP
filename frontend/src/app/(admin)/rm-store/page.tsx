'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  Package,
  AlertTriangle,
  TrendingDown,
  TrendingUp,
  ClipboardCheck,
  ShoppingBag,
  Clock,
  XCircle,
  IndianRupee,
  Ban,
  Boxes,
  ArrowRight,
  Warehouse,
} from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { formatCurrency, formatQty } from '@/components/rm-store/rm-utils';

export default function RmStoreDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = categoryId ? `?categoryId=${encodeURIComponent(categoryId)}` : '';
      const [dash, cats] = await Promise.all([
        fetchApi(`/rm-store/dashboard${qs}`),
        fetchApi('/rm-store/categories'),
      ]);
      setData(dash);
      setCategories(Array.isArray(cats) ? cats : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load RM Store dashboard');
    } finally {
      setIsLoading(false);
    }
  }, [categoryId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const m = data?.metrics || {};
  const categorySummary: any[] = data?.categorySummary || [];

  const cards = [
    {
      label: 'All Items (Live Qty & Value)',
      value: `${m.allItemsCount || 0} items`,
      sub: `${formatQty(m.totalQty)} qty • ${formatCurrency(m.totalStockValue)}`,
      href: '/rm-store/reports?type=current-inventory',
      icon: Boxes,
      tone: 'bg-slate-50 border-slate-200 text-slate-900',
      iconTone: 'text-slate-600 bg-slate-200/70',
    },
    {
      label: 'Total Available Stock Value',
      value: formatCurrency(m.totalStockValue),
      sub: 'Weighted avg live inventory valuation',
      href: '/rm-store/reports?type=stock-valuation',
      icon: IndianRupee,
      tone: 'bg-emerald-50/60 border-emerald-200 text-emerald-950',
      iconTone: 'text-emerald-700 bg-emerald-100',
    },
    {
      label: 'Out of Stock Items',
      value: m.outOfStockCount || 0,
      sub: 'Zero available live quantity',
      href: '/rm-store/items?stockStatus=OUT',
      icon: Ban,
      tone: (m.outOfStockCount || 0) > 0 ? 'bg-rose-50/70 border-rose-200 text-rose-950' : 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-rose-700 bg-rose-100',
    },
    {
      label: 'Below Minimum Stock',
      value: m.belowMinCount || 0,
      sub: 'Triggers purchase request alert',
      href: '/rm-store/items?stockStatus=BELOW_MIN',
      icon: AlertTriangle,
      tone: (m.belowMinCount || 0) > 0 ? 'bg-amber-50/70 border-amber-200 text-amber-950' : 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-amber-700 bg-amber-100',
    },
    {
      label: 'Below Average Stock',
      value: m.belowAvgCount || 0,
      sub: 'Monitor reorder planning',
      href: '/rm-store/items?stockStatus=BELOW_AVG',
      icon: TrendingDown,
      tone: 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-orange-700 bg-orange-100',
    },
    {
      label: 'Above Maximum Stock',
      value: m.aboveMaxCount || 0,
      sub: 'Exceeds configured max level',
      href: '/rm-store/items?stockStatus=ABOVE_MAX',
      icon: TrendingUp,
      tone: (m.aboveMaxCount || 0) > 0 ? 'bg-indigo-50/70 border-indigo-200 text-indigo-950' : 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-indigo-700 bg-indigo-100',
    },
    {
      label: 'Pending for IQC',
      value: m.pendingIqcCount || 0,
      sub: 'Verified at store, awaiting inspection',
      href: '/rm-store/iqc?status=PENDING',
      icon: ClipboardCheck,
      tone: 'bg-blue-50/60 border-blue-200 text-blue-950',
      iconTone: 'text-blue-700 bg-blue-100',
    },
    {
      label: 'Pending for Purchase',
      value: m.pendingPurchaseCount || 0,
      sub: 'Open PRs & POs in progress',
      href: '/rm-store/reports?type=purchase-pending',
      icon: ShoppingBag,
      tone: 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-indigo-700 bg-indigo-100',
    },
    {
      label: 'Near to Expiry Material',
      value: `${m.nearExpiryCount || 0} batches`,
      sub: `${formatQty(m.nearExpiryQty)} qty approaching expiry`,
      href: '/rm-store/shelf-life?tab=near',
      icon: Clock,
      tone: (m.nearExpiryCount || 0) > 0 ? 'bg-amber-50/70 border-amber-200 text-amber-950' : 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-amber-700 bg-amber-100',
    },
    {
      label: 'Expired Material (Curr / All)',
      value: `${m.expiredCurrentMonthCount || 0} / ${m.expiredAllCount || 0}`,
      sub: `${formatQty(m.expiredCurrentMonthQty)} this mo • ${formatQty(m.expiredAllQty)} all`,
      href: '/rm-store/reports?type=expiry',
      icon: XCircle,
      tone: (m.expiredAllCount || 0) > 0 ? 'bg-rose-50/70 border-rose-200 text-rose-950' : 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-rose-700 bg-rose-100',
    },
    {
      label: 'Rejected Material (Curr / All)',
      value: `${formatQty(m.rejectedCurrentMonthQty)} / ${formatQty(m.rejectedAllQty)}`,
      sub: `${m.rejectedCurrentMonthCount || 0} this mo • ${m.rejectedAllCount || 0} all logs`,
      href: '/rm-store/reports?type=iqc-status&status=REJECTED',
      icon: Package,
      tone: 'bg-white border-slate-200 text-slate-900',
      iconTone: 'text-rose-700 bg-rose-100',
    },
  ];

  return (
    <div className="p-4 lg:p-6 space-y-5 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="RM Store Dashboard"
        subtitle="Real-time inventory, stock availability, quality status & purchase overview (click any card for detailed report)"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700"
          >
            <option value="">All Categories (RFMS1–RFMS10)</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>
        }
      />

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-semibold">
          {error}
        </div>
      )}

      {/* 10 Clickable Primary KPI Cards (+ Category Summary below completes all 11 spec metrics) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              href={card.href}
              className={`group rounded-xl border p-4 transition-all hover:shadow-sm hover:-translate-y-0.5 flex flex-col justify-between gap-3 ${card.tone}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 leading-snug">{card.label}</span>
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${card.iconTone}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <div>
                <div className="text-xl font-bold tracking-tight">{isLoading ? '—' : card.value}</div>
                <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-500">
                  <span className="truncate">{card.sub}</span>
                  <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Workflow & Stock Bucket Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Pending Store Verify', qty: m.pendingVerificationCount || 0, href: '/rm-store/gate-entry?status=PENDING_VERIFICATION', cls: 'border-sky-200 bg-sky-50/50 text-sky-900' },
          { label: 'Purchase Approvals', qty: m.pendingPurchaseApprovalCount || 0, href: '/rm-store/gate-entry?purchaseApprovalStatus=PENDING', cls: 'border-orange-200 bg-orange-50/60 text-orange-900' },
          { label: 'Hold Stock', qty: m.holdBucketQty, href: '/rm-store/inventory?bucket=HOLD', cls: 'border-amber-200 bg-amber-50/40 text-amber-900' },
          { label: 'Rejected Stock', qty: m.rejectedBucketQty, href: '/rm-store/inventory?bucket=REJECTED', cls: 'border-rose-200 bg-rose-50/40 text-rose-900' },
          { label: 'Expired Stock', qty: m.expiredBucketQty, href: '/rm-store/inventory?bucket=EXPIRED', cls: 'border-rose-300 bg-rose-50/60 text-rose-950' },
          { label: 'Scrap Stock', qty: m.scrapBucketQty, href: '/rm-store/inventory?bucket=SCRAP', cls: 'border-slate-300 bg-slate-100/70 text-slate-800' },
        ].map((b) => (
          <Link key={b.label} href={b.href} className={`rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-2 hover:shadow-xs transition-shadow ${b.cls}`}>
            <span className="text-[11px] font-semibold leading-tight">{b.label}</span>
            <span className="text-sm font-bold font-mono shrink-0">{formatQty(b.qty)}</span>
          </Link>
        ))}
      </div>

      {/* Metric 2: Main Category-Wise Summary (RFMS1–RFMS10) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Warehouse className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-bold text-slate-900">Main Category-Wise Summary (RFMS1–RFMS10)</h2>
          </div>
          <Link href="/rm-store/items" className="text-xs font-semibold text-blue-600 hover:underline">
            Manage Item Master →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Code</th>
                <th className="py-2.5 px-4">Main Category</th>
                <th className="py-2.5 px-4 text-right">Items</th>
                <th className="py-2.5 px-4 text-right">Total Live Qty</th>
                <th className="py-2.5 px-4 text-right">Stock Value</th>
                <th className="py-2.5 px-4 text-right">Out of Stock</th>
                <th className="py-2.5 px-4 text-right">Below Min</th>
                <th className="py-2.5 px-4 text-right">Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {categorySummary.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono font-bold text-slate-700">{c.code}</td>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{c.name}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{c.itemCount}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatQty(c.totalQty)}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-700">{formatCurrency(c.totalValue)}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{c.outOfStockCount > 0 ? <span className="text-rose-600 font-bold">{c.outOfStockCount}</span> : 0}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{c.belowMinCount > 0 ? <span className="text-amber-600 font-bold">{c.belowMinCount}</span> : 0}</td>
                  <td className="py-2.5 px-4 text-right">
                    <Link href={`/rm-store/reports?type=current-inventory&categoryId=${c.id}`} className="text-blue-600 font-semibold hover:underline">
                      View
                    </Link>
                  </td>
                </tr>
              ))}
              {!isLoading && categorySummary.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No category data found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
