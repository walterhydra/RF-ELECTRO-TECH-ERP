'use client';

import React from 'react';
import { RefreshCw } from 'lucide-react';

export const RmStoreHeader: React.FC<{
  title: string;
  subtitle?: string;
  onRefresh?: () => void;
  isLoading?: boolean;
  actions?: React.ReactNode;
}> = ({ title, subtitle, onRefresh, isLoading, actions }) => {
  return (
    <div className="print:hidden pb-3.5 border-b border-slate-300/80">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#0f172a] text-slate-100 border border-slate-700/80 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              RM STORE
            </span>
            <h1 className="text-[20px] font-extrabold text-slate-900 tracking-tight leading-tight">{title}</h1>
          </div>
          {subtitle && <p className="text-xs text-slate-500 mt-1">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {actions}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 hover:border-slate-400 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-600' : 'text-slate-600'}`} />
              Refresh
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
