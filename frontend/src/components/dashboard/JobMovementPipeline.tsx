'use client';

import React from 'react';
import { 
  ArrowRight, 
  Layers, 
  Truck,
  PackageCheck
} from 'lucide-react';
import { PipelineStageItem } from '@/services/dashboardService';

interface JobMovementPipelineProps {
  stages: PipelineStageItem[];
  todayDispatchedSqm: number;
  scopeBadge?: string;
  subtitle?: string;
}

// Fixed standard stage color map matching user's design
const stageColorPalette: Record<string, string> = {
  'SHEARING': '#2563EB', // Blue
  'IL SHEARING': '#6D28D9', // Deep Purple
  'TOOLING HOLE DRILL': '#4338CA', // Indigo
  'IL PIT': '#7E22CE', // Purple
  'IL ETCHING': '#A21CAF', // Fuchsia
  'IL AOI': '#0F766E', // Deep Teal
  'IL BROWN OXIDE': '#9A3412', // Oxide Brown
  'MULTILAYER PRESS': '#4F46E5', // Indigo Dark
  'DESMEAR': '#0369A1', // Deep Sky
  'PREMASK-QC': '#0D9488', // Teal
  'PREMASK QC': '#0D9488', // Teal
  'CIRCUIT PRINT': '#0891B2', // Cyan
  'CCD': '#7C3AED', // Violet
  'AVI / QC': '#0D9488', // Teal
  'CIRCUIT PRINT & ETCH': '#C026D3', // Fuchsia
  'QC': '#0F766E', // Deep Teal
  'MASKING PRINT': '#D97706', // Amber
  'LEGEND PRINT': '#0284C7', // Sky Blue
  'TOOL / ROUTING': '#475569', // Slate
  'V-CUT': '#9333EA', // Purple
  'OSP / LACQUER': '#E11D48', // Rose
  'OSP / LACQUER / HAL': '#E11D48', // Rose
  'FQC (AI)': '#0EA5E9', // Sky
  'FINAL QC': '#0EA5E9', // Sky
  'PDI-AQL': '#4F46E5', // Indigo
  'PDI INSPECTION': '#4F46E5', // Indigo
  'PACKING': '#059669', // Emerald
  'DRILLING': '#16A34A', // Forest Green
  'DML': '#EA580C',      // Orange
  'PIT': '#6366F1',      // Indigo/Purple
  'EPL': '#E11D48',      // Rose/Red
  'SES': '#0D9488',      // Teal/Cyan
  'PISM': '#D97706',     // Amber/Gold
  'LP': '#0284C7',       // Sky Blue
  'HASL': '#7C3AED',     // Violet
  'RT': '#475569',       // Slate Gray
  'BBT': '#78350F',      // Rust Brown
  'DISPATCH': '#15803D', // Dark Green
};

export const JobMovementPipeline: React.FC<JobMovementPipelineProps> = ({
  stages,
  todayDispatchedSqm,
  scopeBadge,
  subtitle,
}) => {
  // Filter out the dispatch node from stages array if backend included it
  const processStages = stages.filter(s => !s.isDispatch);
  const dispatchStage = stages.find(s => s.isDispatch);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm lg:text-base font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>Job Movement – Live Status</span>
              {scopeBadge && (
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border uppercase tracking-wide ${
                  scopeBadge.toUpperCase().startsWith('D ')
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : scopeBadge.toUpperCase().startsWith('M ')
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}>
                  {scopeBadge}
                </span>
              )}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            )}
          </div>
        </div>
        <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 border border-slate-200 px-2.5 py-0.5 rounded-md">
          {processStages.length + 1} Stages
        </span>
      </div>

      {/* Horizontal Flow Container */}
      <div className="overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-slate-300">
        <div className="flex items-center gap-2 min-w-max">
          {processStages.map((stage, index) => {
            const displayLabel = (stage.name || stage.shortCode || '').toUpperCase().replace(/^\d+\.\s*/, '');
            const shortCode = (stage.shortCode || stage.name || '').toUpperCase().replace(/^\d+\.\s*/, '');
            const bannerColor = stageColorPalette[displayLabel] || stageColorPalette[shortCode] || stage.color || '#3B82F6';

            return (
              <React.Fragment key={stage.name || index}>
                {/* Stage Card */}
                <div className="w-32 lg:w-36 rounded-xl overflow-hidden shadow-xs border border-slate-200/90 bg-white flex flex-col shrink-0">
                  {/* Top Colored Header Banner */}
                  <div
                    className="py-1.5 px-2 text-center text-white text-[10.5px] font-black tracking-wide uppercase truncate flex items-center justify-center gap-1"
                    style={{ backgroundColor: bannerColor }}
                    title={stage.isLegacyStage ? `${displayLabel} (Old Flow)` : displayLabel}
                  >
                    <span className="truncate">{displayLabel}</span>
                    {stage.isLegacyStage && (
                      <span className="px-1 py-0 rounded bg-white/25 text-[8px] font-bold shrink-0">
                        OLD
                      </span>
                    )}
                  </div>

                  {/* Card Body */}
                  <div className="p-2.5 flex flex-col items-center justify-center text-center">
                    {/* Sqm Output */}
                    <div className="text-sm lg:text-base font-extrabold text-slate-900 font-mono">
                      {stage.todaySqm || 0} <span className="text-[11px] font-bold text-slate-600">Sqm</span>
                    </div>
                    {Boolean(stage.outJobsCount && stage.outJobsCount > 0) && (
                      <div className="text-[10px] font-bold text-emerald-600 font-mono">
                        {stage.outJobsCount} out today
                      </div>
                    )}

                    {/* Stats */}
                    <div className="mt-1.5 space-y-0.5 text-[11px] font-medium text-slate-600">
                      <div>Running: <span className="font-semibold text-slate-800">{stage.running || 0}</span></div>
                      <div>Waiting: <span className="font-semibold text-slate-800">{stage.waiting || 0}</span></div>
                      <div className={stage.hold > 0 ? 'text-rose-600 font-bold' : 'text-slate-500'}>
                        Hold: <span>{stage.hold || 0}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Arrow Connector */}
                <div className="text-slate-600 px-0.5 shrink-0">
                  <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                </div>
              </React.Fragment>
            );
          })}

          {/* Final Node: DISPATCH */}
          <div className="w-28 lg:w-32 rounded-xl overflow-hidden shadow-xs border border-green-300 bg-white flex flex-col shrink-0">
            {/* Dispatch Header Banner */}
            <div className="py-1.5 px-2 text-center text-white text-xs font-black tracking-wider uppercase flex items-center justify-center gap-1.5 bg-green-700">
              <PackageCheck className="w-3.5 h-3.5" />
              <span>DISPATCH</span>
            </div>

            {/* Dispatch Card Body */}
            <div className="p-2.5 flex flex-col items-center justify-center text-center">
              <Truck className="w-5 h-5 text-green-600 my-0.5" />
              <div className="text-[10px] font-semibold text-slate-500">
                Dispatched Today
              </div>
              <div className="text-sm lg:text-base font-black text-slate-900 font-mono mt-0.5">
                {todayDispatchedSqm || 0} <span className="text-[11px] font-bold text-slate-600">Sqm</span>
              </div>
              {dispatchStage && (dispatchStage.running > 0 || dispatchStage.waiting > 0 || dispatchStage.hold > 0) && (
                <div className="mt-1 space-y-0.5 text-[10.5px] font-medium text-slate-600">
                  <div>At Stage: <span className="font-semibold text-slate-800">{(dispatchStage.running || 0) + (dispatchStage.waiting || 0)}</span></div>
                  {dispatchStage.hold > 0 && (
                    <div className="text-rose-600 font-bold">Hold: <span>{dispatchStage.hold}</span></div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
