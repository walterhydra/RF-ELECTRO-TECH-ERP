'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  Boxes,
  IndianRupee,
  PackageX,
  AlertTriangle,
  TrendingDown,
  TrendingUp,
  ClipboardCheck,
  ShoppingCart,
  CalendarClock,
  CalendarX2,
  PackageMinus,
  Hand,
  Recycle,
  Layers,
  RefreshCw,
  PieChart as PieChartIcon,
  BarChart3,
  Eye,
  ArrowRight,
  Cog,
  FlaskConical,
  Wrench,
  Sparkles,
  Cpu,
  Microscope,
  PenTool,
  Box,
  ShieldAlert,
  ClipboardList,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LabelList,
  AreaChart,
  Area,
} from 'recharts';
import { rmFetchJson as fetchApi, formatCurrency, formatQty } from '@/components/rm-store/rm-utils';

const DONUT_COLORS = ['#2563eb', '#06b6d4', '#8b5cf6', '#f59e0b', '#ec4899'];
const BAR_COLORS = ['#2563eb', '#10b981', '#7c3aed', '#f59e0b', '#14b8a6'];

function formatCompactInr(val: number): string {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return '₹0';
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(n >= 10000 ? 1 : 2)}K`;
  return `₹${Math.round(n)}`;
}

function formatAxisInr(val: number): string {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 10000000) return `${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`;
  return `${Math.round(n)}`;
}

function formatWholeInr(val: number): string {
  const n = Math.round(Number(val || 0));
  return `₹${n.toLocaleString('en-IN')}`;
}

function getCategoryMeta(code: string) {
  switch (code) {
    case 'RFMS1':
      return { icon: Boxes, color: 'text-amber-600 bg-amber-50 ring-amber-200/70' };
    case 'RFMS2':
      return { icon: Cog, color: 'text-slate-600 bg-slate-100 ring-slate-200/80' };
    case 'RFMS3':
      return { icon: FlaskConical, color: 'text-violet-600 bg-violet-50 ring-violet-200/70' };
    case 'RFMS4':
      return { icon: Wrench, color: 'text-teal-600 bg-teal-50 ring-teal-200/70' };
    case 'RFMS5':
      return { icon: Sparkles, color: 'text-rose-500 bg-rose-50 ring-rose-200/70' };
    case 'RFMS6':
      return { icon: Cpu, color: 'text-emerald-600 bg-emerald-50 ring-emerald-200/70' };
    case 'RFMS7':
      return { icon: Microscope, color: 'text-green-600 bg-green-50 ring-green-200/70' };
    case 'RFMS8':
      return { icon: Layers, color: 'text-orange-600 bg-orange-50 ring-orange-200/70' };
    case 'RFMS9':
      return { icon: PenTool, color: 'text-pink-600 bg-pink-50 ring-pink-200/70' };
    default:
      return { icon: Box, color: 'text-sky-600 bg-sky-50 ring-sky-200/70' };
  }
}

function buildFallbackTrend(currentValue: number): Array<{ month: string; value: number }> {
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const now = new Date();
  const res: Array<{ month: string; value: number }> = [];
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    res.push({
      month: `${monthNames[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`,
      value: offset === 0 ? Math.max(0, Number(currentValue || 0)) : 0,
    });
  }
  return res;
}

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

  // Donut chart: top 4 categories by stock value + OTHER (N) — 100% real DB values
  const donutData = useMemo(() => {
    const withVal = [...categorySummary]
      .filter((c) => Number(c.totalValue || 0) > 0)
      .sort((a, b) => Number(b.totalValue || 0) - Number(a.totalValue || 0));

    if (withVal.length === 0) return [];

    const total = withVal.reduce((acc, c) => acc + Number(c.totalValue || 0), 0);
    const top4 = withVal.slice(0, 4).map((c) => ({
      name: c.name,
      code: c.code,
      value: Number(c.totalValue || 0),
      pct: total > 0 ? ((Number(c.totalValue || 0) / total) * 100).toFixed(1) : '0.0',
    }));
    const rest = withVal.slice(4);
    if (rest.length > 0) {
      const restVal = rest.reduce((acc, c) => acc + Number(c.totalValue || 0), 0);
      top4.push({
        name: `OTHER (${rest.length})`,
        code: 'OTHER',
        value: restVal,
        pct: total > 0 ? ((restVal / total) * 100).toFixed(1) : '0.0',
      });
    }
    return top4;
  }, [categorySummary]);

  const totalDonutValue = useMemo(
    () => donutData.reduce((acc, d) => acc + Number(d.value || 0), 0),
    [donutData],
  );

  // Top 5 bar chart: sorted by real stock value (then item count so empty store still shows top 5 categories cleanly)
  const top5BarData = useMemo(() => {
    return [...categorySummary]
      .sort((a, b) => {
        const dv = Number(b.totalValue || 0) - Number(a.totalValue || 0);
        if (dv !== 0) return dv;
        return Number(b.itemCount || 0) - Number(a.itemCount || 0);
      })
      .slice(0, 5)
      .map((c) => ({
        name: c.name.length > 14 ? c.name.replace(' MATERIAL', '') : c.name,
        fullName: c.name,
        code: c.code,
        value: Number(c.totalValue || 0),
        itemCount: Number(c.itemCount || 0),
        qty: Number(c.totalQty || 0),
        label: formatCompactInr(Number(c.totalValue || 0)),
      }));
  }, [categorySummary]);

  // 6-month trend: uses real backend ledger trend when available, graceful fallback with current real live valuation
  const trendData = useMemo(() => {
    if (Array.isArray(data?.stockValueTrend) && data.stockValueTrend.length > 0) {
      return data.stockValueTrend.map((pt: any) => ({
        month: String(pt.month || ''),
        value: Math.max(0, Number(pt.value || 0)),
      }));
    }
    return buildFallbackTrend(Number(m.totalStockValue || 0));
  }, [data, m.totalStockValue]);

  const hasHistoricalValue = trendData.some((pt: any, i: number) => i < trendData.length - 1 && pt.value > 0);
  const trendMax = Math.max(...trendData.map((pt: any) => pt.value), 100);

  const row1Cards = [
    {
      label: 'All Items (Live Qty & Value)',
      value: `${m.allItemsCount || 0} Items`,
      sub: `${formatQty(m.totalQty)} Qty • ${formatCurrency(m.totalStockValue)}`,
      href: '/rm-store/reports?type=current-inventory',
      icon: Boxes,
      cardCls:
        'bg-gradient-to-br from-sky-100/95 via-sky-50 to-blue-100/75 border-sky-200/90 hover:border-sky-300',
      iconCls: 'bg-sky-200/70 text-sky-700',
      valCls: 'text-slate-900',
    },
    {
      label: 'Total Available Stock Value',
      value: formatCurrency(m.totalStockValue),
      sub: 'Weighted avg live inventory valuation',
      href: '/rm-store/reports?type=stock-valuation',
      icon: IndianRupee,
      cardCls:
        'bg-gradient-to-br from-emerald-100/95 via-emerald-50 to-green-100/75 border-emerald-200/90 hover:border-emerald-300',
      iconCls: 'bg-emerald-200/70 text-emerald-700',
      valCls: 'text-emerald-800',
    },
    {
      label: 'Out of Stock Items',
      value: `${m.outOfStockCount || 0}`,
      sub: 'Zero available live quantity',
      href: '/rm-store/items?stockStatus=OUT',
      icon: PackageX,
      cardCls:
        'bg-gradient-to-br from-rose-100/95 via-rose-50 to-red-100/75 border-rose-200/90 hover:border-rose-300',
      iconCls: 'bg-rose-200/70 text-rose-700',
      valCls: 'text-rose-800',
    },
    {
      label: 'Below Minimum Stock',
      value: `${m.belowMinCount || 0}`,
      sub: 'Triggers purchase request alert',
      href: '/rm-store/items?stockStatus=BELOW_MIN',
      icon: AlertTriangle,
      cardCls:
        'bg-gradient-to-br from-amber-100/95 via-yellow-50 to-amber-100/70 border-amber-200/90 hover:border-amber-300',
      iconCls: 'bg-amber-200/75 text-amber-700',
      valCls: 'text-amber-900',
    },
    {
      label: 'Below Average Stock',
      value: `${m.belowAvgCount || 0}`,
      sub: 'Monitor reorder planning',
      href: '/rm-store/items?stockStatus=BELOW_AVG',
      icon: TrendingDown,
      cardCls:
        'bg-gradient-to-br from-violet-100/95 via-purple-50 to-indigo-100/75 border-violet-200/90 hover:border-violet-300',
      iconCls: 'bg-violet-200/70 text-violet-700',
      valCls: 'text-violet-950',
    },
  ];

  const row2Cards = [
    {
      label: 'Pending for IQC',
      value: `${m.pendingIqcCount || 0}`,
      sub: 'Verified at store, awaiting inspection',
      href: '/rm-store/iqc?status=PENDING',
      icon: ClipboardCheck,
      cardCls: 'bg-gradient-to-br from-blue-50/85 via-white to-sky-50/60 border-blue-200/70 hover:border-blue-300',
      iconCls: 'bg-blue-100/90 text-blue-600',
      valCls: 'text-slate-900',
    },
    {
      label: 'Pending for Purchase',
      value: `${m.pendingPurchaseCount || 0}`,
      sub: 'Open PRs & POs in progress',
      href: '/rm-store/reports?type=purchase-pending',
      icon: ShoppingCart,
      cardCls:
        'bg-gradient-to-br from-indigo-50/85 via-white to-violet-50/55 border-indigo-200/70 hover:border-indigo-300',
      iconCls: 'bg-indigo-100/90 text-indigo-600',
      valCls: 'text-slate-900',
    },
    {
      label: 'Near to Expiry Material',
      value: `${m.nearExpiryCount || 0} batches`,
      sub: `${formatQty(m.nearExpiryQty)} qty approaching expiry`,
      href: '/rm-store/shelf-life?tab=near',
      icon: CalendarClock,
      cardCls:
        'bg-gradient-to-br from-amber-50/90 via-white to-yellow-50/60 border-amber-200/80 hover:border-amber-300',
      iconCls: 'bg-amber-100/90 text-amber-600',
      valCls: 'text-slate-900',
    },
    {
      label: 'Expired Material (Curr / All)',
      value: `${m.expiredCurrentMonthCount || 0} / ${m.expiredAllCount || 0}`,
      sub: `${formatQty(m.expiredCurrentMonthQty)} this mo • ${formatQty(m.expiredAllQty)} all`,
      href: '/rm-store/reports?type=expiry',
      icon: CalendarX2,
      cardCls: 'bg-gradient-to-br from-rose-50/85 via-white to-red-50/50 border-rose-200/80 hover:border-rose-300',
      iconCls: 'bg-rose-100/90 text-rose-600',
      valCls: 'text-slate-900',
    },
    {
      label: 'Rejected Material (Curr / All)',
      value: `${formatQty(m.rejectedCurrentMonthQty)} / ${formatQty(m.rejectedAllQty)}`,
      sub: `${m.rejectedCurrentMonthCount || 0} this mo • ${m.rejectedAllCount || 0} all logs`,
      href: '/rm-store/reports?type=iqc-status&status=REJECTED',
      icon: PackageMinus,
      cardCls: 'bg-gradient-to-br from-red-50/85 via-white to-rose-50/55 border-rose-200/80 hover:border-rose-300',
      iconCls: 'bg-rose-100/90 text-rose-600',
      valCls: 'text-slate-900',
    },
  ];

  const bucketPills = [
    {
      label: 'Hold Stock',
      qty: m.holdBucketQty || 0,
      href: '/rm-store/inventory?bucket=HOLD',
      icon: Hand,
      cls: 'bg-gradient-to-r from-amber-100/90 via-amber-50/80 to-yellow-50/60 border-amber-200/90 text-amber-900 hover:border-amber-300',
      iconCls: 'text-amber-600',
      numCls: 'text-amber-700',
    },
    {
      label: 'Rejected Stock',
      qty: m.rejectedBucketQty || 0,
      href: '/rm-store/inventory?bucket=REJECTED',
      icon: Layers,
      cls: 'bg-gradient-to-r from-rose-100/90 via-rose-50/80 to-pink-50/60 border-rose-200/90 text-rose-900 hover:border-rose-300',
      iconCls: 'text-rose-600',
      numCls: 'text-rose-700',
    },
    {
      label: 'Expired Stock',
      qty: m.expiredBucketQty || 0,
      href: '/rm-store/inventory?bucket=EXPIRED',
      icon: CalendarX2,
      cls: 'bg-gradient-to-r from-red-100/90 via-rose-50/80 to-red-50/60 border-red-200/90 text-red-950 hover:border-red-300',
      iconCls: 'text-red-600',
      numCls: 'text-red-700',
    },
    {
      label: 'Scrap Stock',
      qty: m.scrapBucketQty || 0,
      href: '/rm-store/inventory?bucket=SCRAP',
      icon: Recycle,
      cls: 'bg-gradient-to-r from-emerald-100/90 via-emerald-50/80 to-green-50/60 border-emerald-200/90 text-emerald-950 hover:border-emerald-300',
      iconCls: 'text-emerald-600',
      numCls: 'text-emerald-700',
    },
  ];

  const secondaryAlerts = [
    {
      label: 'Above Maximum Stock',
      count: m.aboveMaxCount || 0,
      href: '/rm-store/items?stockStatus=ABOVE_MAX',
      icon: TrendingUp,
      cls: 'text-indigo-700 bg-indigo-50/80 border-indigo-200/80 hover:bg-indigo-100/70',
    },
    {
      label: 'Pending Store Verify',
      count: m.pendingVerificationCount || 0,
      href: '/rm-store/gate-entry?status=PENDING_VERIFICATION',
      icon: ClipboardList,
      cls: 'text-sky-700 bg-sky-50/80 border-sky-200/80 hover:bg-sky-100/70',
    },
    {
      label: 'Purchase Approvals',
      count: m.pendingPurchaseApprovalCount || 0,
      href: '/rm-store/gate-entry?purchaseApprovalStatus=PENDING',
      icon: ShieldAlert,
      cls: 'text-orange-700 bg-orange-50/80 border-orange-200/80 hover:bg-orange-100/70',
    },
  ];

  return (
    <div className="min-h-full bg-gradient-to-b from-[#eef3f9] via-[#f4f7fb] to-[#eef2f7]">
      <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
        {/* Hero Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0f172a] to-[#1e293b] shadow-md shadow-slate-900/20 flex items-center justify-center shrink-0 ring-2 ring-white">
              <Layers className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] font-extrabold text-slate-900 tracking-tight leading-tight">
                  RM Store Dashboard
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm whitespace-nowrap">
                  Real-time Inventory &amp; Material Control
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Real-time inventory, stock availability, quality status &amp; purchase overview (click any card for detailed report).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200/90 text-xs font-semibold text-slate-700 shadow-sm hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
            >
              <option value="">All Categories (RFMS1–RFMS10)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200/90 text-slate-700 text-xs font-bold shadow-sm hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-600' : 'text-slate-600'}`} />
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-sm">
            {error}
          </div>
        )}

        {/* Row 1: 5 Pastel Gradient Primary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {row1Cards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.label}
                href={card.href}
                className={`group rounded-2xl border p-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-all duration-200 hover:shadow-[0_8px_20px_rgba(15,23,42,0.08)] hover:-translate-y-0.5 flex items-center gap-3.5 min-w-0 ${card.cardCls}`}
              >
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 shadow-inner ${card.iconCls}`}>
                  <Icon className="w-6 h-6" strokeWidth={2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-slate-700 leading-tight truncate">{card.label}</div>
                  <div className={`text-[21px] font-extrabold tracking-tight leading-tight mt-0.5 truncate ${card.valCls}`}>
                    {isLoading ? '—' : card.value}
                  </div>
                  <div className="text-[10.5px] font-medium text-slate-600/90 mt-0.5 flex items-center justify-between gap-1">
                    <span className="truncate">{card.sub}</span>
                    <ArrowRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Row 2: 5 Clean White/Tinted Secondary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {row2Cards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.label}
                href={card.href}
                className={`group rounded-2xl border p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.03)] transition-all duration-200 hover:shadow-[0_8px_18px_rgba(15,23,42,0.07)] hover:-translate-y-0.5 flex items-center gap-3.5 min-w-0 ${card.cardCls}`}
              >
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${card.iconCls}`}>
                  <Icon className="w-5 h-5" strokeWidth={2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-slate-600 leading-tight truncate">{card.label}</div>
                  <div className={`text-[20px] font-extrabold tracking-tight leading-tight mt-0.5 truncate ${card.valCls}`}>
                    {isLoading ? '—' : card.value}
                  </div>
                  <div className="text-[10.5px] font-medium text-slate-500 mt-0.5 flex items-center justify-between gap-1">
                    <span className="truncate">{card.sub}</span>
                    <ArrowRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Row 3: 4 Full-Width Stock Bucket Horizontal Pill Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {bucketPills.map((b) => {
            const Icon = b.icon;
            return (
              <Link
                key={b.label}
                href={b.href}
                className={`rounded-2xl border px-4 py-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.03)] flex items-center justify-between gap-3 transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 ${b.cls}`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className={`w-7 h-7 rounded-lg bg-white/75 flex items-center justify-center shrink-0 shadow-xs ${b.iconCls}`}>
                    <Icon className="w-4 h-4" strokeWidth={2.2} />
                  </span>
                  <span className="text-[13px] font-bold truncate">{b.label}</span>
                </span>
                <span className={`text-[18px] font-extrabold font-mono shrink-0 ${b.numCls}`}>
                  {isLoading ? '—' : formatQty(b.qty)}
                </span>
              </Link>
            );
          })}
        </div>

        {/* Slim secondary clickable monitoring pills (preserves Module 7 Above Max + Gate Entry alerts) */}
        <div className="flex flex-wrap items-center gap-2 -mt-1">
          {secondaryAlerts.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${item.cls}`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}:</span>
                <span className="font-mono font-extrabold">{isLoading ? '—' : item.count}</span>
              </Link>
            );
          })}
        </div>

        {/* Row 4: 3 Real-Data Analytics Chart Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Chart 1: Stock Value by Category (Donut) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-4 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <PieChartIcon className="w-4 h-4 text-blue-600" />
                <h2 className="text-[13.5px] font-extrabold text-slate-800">Stock Value by Category</h2>
              </div>
              <span className="text-xs font-bold text-slate-400">(₹)</span>
            </div>

            <div className="flex-1 flex flex-col sm:flex-row items-center gap-4 min-h-[190px]">
              <div className="relative w-[170px] h-[170px] shrink-0">
                {donutData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={76}
                        paddingAngle={2}
                        strokeWidth={0}
                      >
                        {donutData.map((entry, idx) => (
                          <Cell key={entry.code} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: any) => [formatCurrency(Number(val || 0)), 'Stock Value']}
                        contentStyle={{
                          borderRadius: 12,
                          border: '1px solid #e2e8f0',
                          fontSize: 12,
                          boxShadow: '0 8px 20px rgba(15,23,42,0.08)',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <svg viewBox="0 0 170 170" className="w-full h-full">
                    <circle cx="85" cy="85" r="64" fill="none" stroke="#e2e8f0" strokeWidth="22" />
                  </svg>
                )}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[15px] font-extrabold text-slate-900 leading-tight">
                    {isLoading ? '—' : formatWholeInr(totalDonutValue)}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 mt-0.5">Total Value</span>
                </div>
              </div>

              <div className="flex-1 w-full min-w-0 space-y-2">
                {donutData.length > 0 ? (
                  donutData.map((entry, idx) => (
                    <div
                      key={entry.code}
                      className="flex items-center justify-between gap-2 text-[11px] bg-slate-50/80 border border-slate-100 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                        />
                        <span className="font-bold text-slate-700 truncate">{entry.name}</span>
                      </span>
                      <span className="font-mono font-bold text-slate-600 shrink-0">{entry.pct}%</span>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-4 text-center">
                    No category stock valuation yet.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Chart 2: Top 5 Categories by Stock Value (Vertical Bar) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-4 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-indigo-600" />
                <h2 className="text-[13.5px] font-extrabold text-slate-800">Top 5 Categories by Stock Value</h2>
              </div>
            </div>

            <div className="flex-1 min-h-[190px] w-full">
              {top5BarData.length > 0 ? (
                <ResponsiveContainer width="100%" height={195}>
                  <BarChart data={top5BarData} margin={{ top: 24, right: 10, left: -10, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 9.5, fontWeight: 700, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      interval={0}
                      tickFormatter={(v: string) => (v.length > 10 ? `${v.slice(0, 9)}…` : v)}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fontWeight: 600, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={formatAxisInr}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                      formatter={(val: any, _n: any, props: any) => [
                        `${formatCurrency(Number(val || 0))} (${props?.payload?.itemCount || 0} items)`,
                        props?.payload?.fullName || 'Category',
                      ]}
                      contentStyle={{
                        borderRadius: 12,
                        border: '1px solid #e2e8f0',
                        fontSize: 12,
                        boxShadow: '0 8px 20px rgba(15,23,42,0.08)',
                      }}
                    />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={42}>
                      {top5BarData.map((entry, idx) => (
                        <Cell key={entry.code} fill={BAR_COLORS[idx % BAR_COLORS.length]} />
                      ))}
                      <LabelList
                        dataKey="label"
                        position="top"
                        style={{ fontSize: 10, fontWeight: 800, fill: '#1e293b' }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[195px] flex items-center justify-center text-xs text-slate-400">
                  No category data available.
                </div>
              )}
            </div>
          </div>

          {/* Chart 3: Stock Value Trend (Last 6 Months) — 100% Real Ledger History */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-4 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <TrendingUp className="w-4 h-4 text-violet-600 shrink-0" />
                <h2 className="text-[13.5px] font-extrabold text-slate-800 truncate">Stock Value Trend (Last 6 Months)</h2>
              </div>
              {!hasHistoricalValue && !isLoading && (
                <span className="text-[10px] font-semibold text-slate-400 whitespace-nowrap shrink-0">
                  Live ledger
                </span>
              )}
            </div>

            <div className="flex-1 min-h-[190px] w-full">
              <ResponsiveContainer width="100%" height={195}>
                <AreaChart data={trendData} margin={{ top: 32, right: 34, left: -2, bottom: 8 }}>
                  <defs>
                    <linearGradient id="rmTrendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.34} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 10, fontWeight: 700, fill: '#475569' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, Math.ceil(trendMax * 1.25)]}
                    tick={{ fontSize: 10, fontWeight: 600, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatAxisInr}
                  />
                  <Tooltip
                    formatter={(val: any) => [formatCurrency(Number(val || 0)), 'Live Stock Value']}
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid #e2e8f0',
                      fontSize: 12,
                      boxShadow: '0 8px 20px rgba(15,23,42,0.08)',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#5b21b6"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#rmTrendFill)"
                    dot={(dotProps: any) => {
                      const { cx, cy, index, value } = dotProps;
                      if (cx == null || cy == null) return <g key={`dot-${index}`} />;
                      const isLast = index === trendData.length - 1;
                      const lbl = formatCompactInr(Number(value || 0));
                      return (
                        <g key={`dot-${index}`}>
                          <circle
                            cx={cx}
                            cy={cy}
                            r={isLast ? 5 : 3.5}
                            fill={isLast ? '#2563eb' : '#ffffff'}
                            stroke={isLast ? '#1e3a8a' : '#5b21b6'}
                            strokeWidth={2}
                          />
                          {isLast ? (
                            <g transform={`translate(${cx}, ${cy - 22})`}>
                              <rect
                                x={-28}
                                y={-10}
                                width={56}
                                height={19}
                                rx={6}
                                fill="#1d4ed8"
                              />
                              <text
                                x={0}
                                y={3}
                                textAnchor="middle"
                                fill="#ffffff"
                                fontSize={10}
                                fontWeight={800}
                              >
                                {lbl}
                              </text>
                            </g>
                          ) : (
                            <text
                              x={cx}
                              y={cy - 10}
                              textAnchor="middle"
                              fill="#334155"
                              fontSize={9.5}
                              fontWeight={700}
                            >
                              {lbl}
                            </text>
                          )}
                        </g>
                      );
                    }}
                    activeDot={{ r: 6, fill: '#4f46e5', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Row 5: Main Category-Wise Summary Table (RFMS1–RFMS10) */}
        <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
          <div className="px-5 py-3.5 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-gradient-to-r from-slate-50/90 via-white to-blue-50/40">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <h2 className="text-[14.5px] font-extrabold text-slate-900">
                Main Category-Wise Summary (RFMS1–RFMS10)
              </h2>
            </div>
            <Link
              href="/rm-store/items"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold shadow-sm transition-all w-fit"
            >
              Manage Item Master
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/90 text-slate-500 uppercase tracking-wider font-bold text-[10.5px] border-b border-slate-200/80">
                <tr>
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Main Category</th>
                  <th className="py-2.5 px-4 text-right">Items</th>
                  <th className="py-2.5 px-4 text-right">Total Live Qty</th>
                  <th className="py-2.5 px-4 text-right">Stock Value</th>
                  <th className="py-2.5 px-4 text-right">Out of Stock</th>
                  <th className="py-2.5 px-4 text-right">Below Min</th>
                  <th className="py-2.5 px-4 min-w-[180px]">Stock Status</th>
                  <th className="py-2.5 px-4 text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categorySummary.map((c) => {
                  const meta = getCategoryMeta(c.code);
                  const CatIcon = meta.icon;
                  const itemCount = Number(c.itemCount || 0);
                  const outCount = Number(c.outOfStockCount || 0);
                  const inStockCount = Math.max(0, itemCount - outCount);
                  const inStockPct = itemCount > 0 ? Math.round((inStockCount / itemCount) * 100) : 0;
                  const barColor =
                    inStockPct >= 70
                      ? 'bg-gradient-to-r from-emerald-500 to-green-500'
                      : inStockPct >= 30
                        ? 'bg-gradient-to-r from-amber-500 to-yellow-500'
                        : inStockPct > 0
                          ? 'bg-gradient-to-r from-blue-500 to-cyan-500'
                          : 'bg-slate-300';

                  return (
                    <tr key={c.id} className="hover:bg-blue-50/35 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-extrabold text-slate-700">{c.code}</td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <span className={`w-7 h-7 rounded-lg ring-1 flex items-center justify-center shrink-0 ${meta.color}`}>
                            <CatIcon className="w-3.5 h-3.5" />
                          </span>
                          <span className="font-bold text-slate-900">{c.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-700">{itemCount}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-800">{formatQty(c.totalQty)}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">
                        {formatCurrency(c.totalValue)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">
                        {outCount > 0 ? (
                          <span className="text-rose-600 font-extrabold">{outCount}</span>
                        ) : (
                          <span className="text-slate-400 font-semibold">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">
                        {c.belowMinCount > 0 ? (
                          <span className="text-amber-600 font-extrabold">{c.belowMinCount}</span>
                        ) : (
                          <span className="text-slate-400 font-semibold">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <div
                          className="flex items-center gap-2.5"
                          title={itemCount > 0 ? `${inStockCount} of ${itemCount} items in stock` : 'No items in category'}
                        >
                          <div className="flex-1 h-2.5 bg-slate-200/80 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                              style={{ width: `${inStockPct}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold text-[11px] text-slate-600 w-9 text-right">
                            {inStockPct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <Link
                          href={`/rm-store/reports?type=current-inventory&categoryId=${c.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-blue-600 hover:text-blue-800 hover:bg-blue-50 font-bold transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {!isLoading && categorySummary.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400 font-medium">
                      No category data found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
