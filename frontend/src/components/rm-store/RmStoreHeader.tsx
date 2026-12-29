'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

const TABS = [
  { label: 'Dashboard', href: '/rm-store' },
  { label: 'Gate Entry', href: '/rm-store/gate-entry' },
  { label: 'IQC', href: '/rm-store/iqc' },
  { label: 'Inventory', href: '/rm-store/inventory' },
  { label: 'Issue / Return', href: '/rm-store/issue-return' },
  { label: 'Shelf Life', href: '/rm-store/shelf-life' },
  { label: 'Scrap', href: '/rm-store/scrap' },
  { label: 'Items', href: '/rm-store/items' },
  { label: 'Suppliers', href: '/rm-store/suppliers' },
  { label: 'SOP / Docs', href: '/rm-store/documents' },
  { label: 'Consumption', href: '/rm-store/consumption' },
  { label: 'Purchase Req', href: '/rm-store/purchase-requests' },
  { label: 'Reports (12)', href: '/rm-store/reports' },
];

export const RmStoreHeader: React.FC<{
  title: string;
  subtitle?: string;
  onRefresh?: () => void;
  isLoading?: boolean;
  actions?: React.ReactNode;
}> = ({ title, subtitle, onRefresh, isLoading, actions }) => {
  const pathname = usePathname();
  return (
    <div className="space-y-3 print:hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-50 text-amber-700 border border-amber-200">
              RM STORE
            </span>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">{title}</h1>
          </div>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {actions}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200">
        {TABS.map((t) => {
          const active = t.href === '/rm-store' ? pathname === '/rm-store' : pathname?.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              className={`px-3 py-1.5 rounded-t-lg text-xs font-semibold whitespace-nowrap transition-colors border-b-2 ${
                active
                  ? 'border-amber-600 text-amber-700 bg-amber-50/70'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
};
