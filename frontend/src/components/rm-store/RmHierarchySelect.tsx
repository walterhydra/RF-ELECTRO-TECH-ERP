'use client';

import React, { useMemo } from 'react';

export interface RmHierarchySelectProps {
  categories: any[];
  items: any[];
  categoryId: string;
  subCategory1: string;
  subCategory2: string;
  itemId?: string;
  onCategoryChange: (categoryId: string) => void;
  onSubCat1Change: (sc1: string) => void;
  onSubCat2Change: (sc2: string) => void;
  onItemChange?: (itemId: string) => void;
  showItemSelect?: boolean;
  itemRequired?: boolean;
  compact?: boolean;
  itemFilter?: (it: any) => boolean;
}

export function RmHierarchySelect({
  categories,
  items,
  categoryId,
  subCategory1,
  subCategory2,
  itemId = '',
  onCategoryChange,
  onSubCat1Change,
  onSubCat2Change,
  onItemChange,
  showItemSelect = false,
  itemRequired = false,
  compact = false,
  itemFilter,
}: RmHierarchySelectProps) {
  const sc1Options = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (categoryId && it.categoryId !== categoryId) continue;
      if (it.subCategory1 && String(it.subCategory1).trim()) set.add(String(it.subCategory1).trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items, categoryId]);

  const sc2Options = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (categoryId && it.categoryId !== categoryId) continue;
      if (subCategory1 && String(it.subCategory1 || '').trim() !== subCategory1) continue;
      if (it.subCategory2 && String(it.subCategory2).trim()) set.add(String(it.subCategory2).trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items, categoryId, subCategory1]);

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (categoryId && it.categoryId !== categoryId) return false;
      if (subCategory1 && String(it.subCategory1 || '').trim() !== subCategory1) return false;
      if (subCategory2 && String(it.subCategory2 || '').trim() !== subCategory2) return false;
      if (itemFilter && !itemFilter(it)) return false;
      return true;
    });
  }, [items, categoryId, subCategory1, subCategory2, itemFilter]);

  const cls = compact
    ? 'px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-800'
    : 'w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-900';

  const wrap = compact ? 'flex flex-wrap items-center gap-2' : 'grid grid-cols-1 md:grid-cols-3 gap-3';

  return (
    <div className={wrap}>
      <div>
        {!compact && <label className="block text-[11px] font-semibold text-slate-600 mb-1">1. Main Category</label>}
        <select
          value={categoryId}
          onChange={(e) => {
            onCategoryChange(e.target.value);
            onSubCat1Change('');
            onSubCat2Change('');
            if (onItemChange) onItemChange('');
          }}
          className={cls}
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        {!compact && <label className="block text-[11px] font-semibold text-slate-600 mb-1">2. Subcategory 1</label>}
        <select
          value={subCategory1}
          disabled={!categoryId && sc1Options.length === 0}
          onChange={(e) => {
            onSubCat1Change(e.target.value);
            onSubCat2Change('');
            if (onItemChange) onItemChange('');
          }}
          className={`${cls} disabled:opacity-50`}
        >
          <option value="">All Subcat 1</option>
          {sc1Options.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div>
        {!compact && <label className="block text-[11px] font-semibold text-slate-600 mb-1">3. Subcategory 2</label>}
        <select
          value={subCategory2}
          disabled={!subCategory1 && sc2Options.length === 0}
          onChange={(e) => {
            onSubCat2Change(e.target.value);
            if (onItemChange) onItemChange('');
          }}
          className={`${cls} disabled:opacity-50`}
        >
          <option value="">All Subcat 2</option>
          {sc2Options.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {showItemSelect && onItemChange && (
        <div className={compact ? '' : 'md:col-span-3'}>
          {!compact && (
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              4. Material Item {itemRequired ? '*' : ''} ({filteredItems.length})
            </label>
          )}
          <select
            required={itemRequired}
            value={itemId}
            onChange={(e) => onItemChange(e.target.value)}
            className={cls}
          >
            <option value="">Select Material...</option>
            {filteredItems.map((it) => (
              <option key={it.id} value={it.id}>
                {it.itemCode} — {it.itemName} ({it.uom})
                {it.stockBucket ? ` • Live: ${it.stockBucket.liveQty}` : ''}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
