'use client';

import React from 'react';
import { 
  Percent, 
  Layers, 
  Truck, 
  Flame, 
  Clock, 
  AlertOctagon, 
  Wrench,
  ChevronRight,
  TrendingDown,
  TrendingUp,
  Target
} from 'lucide-react';
import { KpiMetrics } from '@/services/dashboardService';

interface KpiMetricsGridProps {
  kpis: KpiMetrics;
  onSelectHoldDetails?: () => void;
  onSelectBreakdownDetails?: () => void;
}

export const KpiMetricsGrid: React.FC<KpiMetricsGridProps> = ({
  kpis,
  onSelectHoldDetails,
  onSelectBreakdownDetails,
}) => {
  const isRejectionWithinTarget = kpis.monthRejectionPercent <= kpis.monthRejectionTarget;
  const monthProdPercent = kpis.monthProductionTarget > 0
    ? Math.round((kpis.monthProductionSqm / kpis.monthProductionTarget) * 100)
    : 0;
  const monthDispatchPercent = kpis.monthProductionSqm > 0
    ? Math.min(100, Math.round((kpis.monthDispatchedSqm / kpis.monthProductionSqm) * 100))
    : 0;
  const todaySpeedPercent = kpis.todayTargetMin > 0
    ? Math.round((kpis.todayProductionSqm / kpis.todayTargetMin) * 100)
    : 0;

  const cards = [
    {
      id: 'rejection',
      title: 'Month Rejection %',
      value: `${kpis.monthRejectionPercent.toFixed(2)}%`,
      subtitle: `${(kpis.monthRejectionPcb ?? 0).toLocaleString()} PCBs • ${(kpis.monthRejectionSqm ?? 0).toFixed(2)} Sqm`,
      badge: isRejectionWithinTarget ? 'Good' : 'High',
      badgeColor: isRejectionWithinTarget
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : 'bg-rose-50 text-rose-700 border-rose-200',
      icon: Percent,
      iconBg: 'bg-slate-100 text-slate-700',
      borderAccent: 'hover:border-slate-400',
    },
    {
      id: 'month_prod',
      title: 'Month Production',
      value: `${kpis.monthProductionSqm.toLocaleString()} Sqm`,
      subtitle: `${(kpis.monthProductionPcb ?? 0).toLocaleString()} PCBs • Target ${kpis.monthProductionTarget.toLocaleString()}`,
      badge: `${monthProdPercent}%`,
      badgeColor: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      icon: Layers,
      iconBg: 'bg-emerald-50 text-emerald-600',
      borderAccent: 'hover:border-emerald-300',
    },
    {
      id: 'month_dispatch',
      title: 'Dispatched (Month)',
      value: `${kpis.monthDispatchedSqm.toLocaleString()} Sqm`,
      subtitle: `${(kpis.monthDispatchedPcb ?? 0).toLocaleString()} PCBs • Pending ${kpis.monthPendingDispatchSqm.toLocaleString()} Sqm`,
      badge: `${monthDispatchPercent}% Done`,
      badgeColor: 'bg-blue-50 text-blue-700 border-blue-200',
      icon: Truck,
      iconBg: 'bg-blue-50 text-blue-600',
      borderAccent: 'hover:border-blue-300',
    },
    {
      id: 'avg_dispatch_time',
      title: 'Avg Job Dispatch Time',
      value: `${(kpis.avgJobDispatchDays ?? 0).toFixed(1)} Days`,
      subtitle: `${kpis.avgJobDispatchJobsCount ?? 0} Jobs • This Month`,
      badge: 'Launch→Disp',
      badgeColor: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      icon: Clock,
      iconBg: 'bg-indigo-50 text-indigo-600',
      borderAccent: 'hover:border-indigo-300',
    },
    {
      id: 'today_prod',
      title: "Today's Production",
      value: `${kpis.todayProductionSqm} Sqm`,
      subtitle: `${(kpis.todayProductionPcb ?? 0).toLocaleString()} PCBs • Target ${kpis.todayTargetMin}-${kpis.todayTargetMax}`,
      badge: `${todaySpeedPercent}% Speed`,
      badgeColor: 'bg-amber-50 text-amber-700 border-amber-200',
      icon: Flame,
      iconBg: 'bg-amber-50 text-amber-600',
      borderAccent: 'hover:border-amber-300',
    },
    {
      id: 'pending_wip',
      title: 'Total Pending WIP',
      value: `${kpis.totalPendingWipSqm} Sqm`,
      subtitle: `${(kpis.totalPendingWipPcb ?? 0).toLocaleString()} PCBs • ${kpis.totalPendingWipJobs} Lots`,
      badge: `${kpis.totalPendingWipJobs} Lots`,
      badgeColor: 'bg-purple-50 text-purple-700 border-purple-200',
      icon: Clock,
      iconBg: 'bg-purple-50 text-purple-600',
      borderAccent: 'hover:border-purple-300',
    },
    {
      id: 'jobs_hold',
      title: 'Jobs on Hold',
      value: `${kpis.jobsOnHoldCount}`,
      subtitle: 'Inspect',
      actionText: 'View Details',
      onClick: onSelectHoldDetails,
      badge: kpis.jobsOnHoldCount > 0 ? 'Action Req.' : 'Clear',
      badgeColor: kpis.jobsOnHoldCount > 0
        ? 'bg-rose-50 text-rose-700 border-rose-200 font-bold'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold',
      icon: AlertOctagon,
      iconBg: 'bg-rose-50 text-rose-600',
      borderAccent: 'border-rose-200 hover:border-rose-400 bg-rose-50/30',
      isAlert: true,
    },
    {
      id: 'breakdowns',
      title: 'Machine Breakdowns',
      value: `${kpis.machinesBreakdownCount}`,
      subtitle: 'Inspect',
      actionText: 'View Details',
      onClick: onSelectBreakdownDetails,
      badge: kpis.machinesBreakdownCount > 0 ? 'Under Repair' : 'Optimal',
      badgeColor: kpis.machinesBreakdownCount > 0
        ? 'bg-cyan-50 text-cyan-700 border-cyan-200 font-bold'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold',
      icon: Wrench,
      iconBg: 'bg-cyan-50 text-cyan-600',
      borderAccent: 'border-cyan-200 hover:border-cyan-400 bg-cyan-50/30',
      isAlert: true,
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 2xl:grid-cols-8 gap-2.5 sm:gap-3">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.id}
            onClick={card.onClick}
            className={`bg-white border border-slate-200 rounded-xl p-3 sm:p-3.5 shadow-2xs flex flex-col justify-between transition-all duration-150 min-w-0 ${
              card.onClick ? 'cursor-pointer hover:shadow-md' : ''
            } ${card.borderAccent}`}
          >
            {/* Top row: Icon & Status Badge */}
            <div className="flex items-center justify-between gap-1.5 mb-1.5 sm:mb-2">
              <div className={`p-1.5 sm:p-2 rounded-lg shrink-0 ${card.iconBg}`}>
                <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <span className={`px-1.5 sm:px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold border tracking-wide uppercase whitespace-nowrap shrink-0 ${card.badgeColor}`}>
                {card.badge}
              </span>
            </div>

            {/* Main Value & Label */}
            <div className="min-w-0">
              <div className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                {card.value}
              </div>
              <div className="text-[11px] sm:text-xs font-semibold text-slate-600 line-clamp-1 mt-0.5">
                {card.title}
              </div>
            </div>

            {/* Footer / Subtitle */}
            <div className="mt-2 pt-1.5 sm:mt-2.5 sm:pt-2 border-t border-slate-100 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500 font-medium">
              <span className="truncate">{card.subtitle}</span>
              {card.actionText && (
                <span className="font-bold text-blue-600 hover:text-blue-800 flex items-center gap-0.5 shrink-0 whitespace-nowrap">
                  {card.actionText} <ChevronRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
