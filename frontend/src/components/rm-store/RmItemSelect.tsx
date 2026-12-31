'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export interface RmItemOption {
  id: string;
  itemCode: string;
  itemName: string;
  uom?: string;
  categoryId?: string;
  category?: { id?: string; code?: string; name?: string } | null;
  subCategory1?: string | null;
  subCategory2?: string | null;
  storageLocation?: string | null;
  hasExpiryCondition?: boolean;
  leadTimeDays?: number | null;
  stockBucket?: { liveQty?: number } | null;
  liveQty?: number;
}

interface RmItemSelectProps {
  items: RmItemOption[];
  value: string;
  onChange: (itemId: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  required?: boolean;
  showStock?: boolean;
  className?: string;
  disabled?: boolean;
}

export const RmItemSelect: React.FC<RmItemSelectProps> = ({
  items,
  value,
  onChange,
  placeholder = 'Search code, name, or location...',
  emptyLabel = 'Select Item',
  required = false,
  showStock = false,
  className = '',
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => items.find((i) => i.id === value) || null, [items, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? items
      : items.filter((it) => {
          const hay = `${it.itemCode} ${it.itemName} ${it.subCategory1 || ''} ${it.subCategory2 || ''} ${it.storageLocation || ''}`.toLowerCase();
          return hay.includes(q);
        });
    return list.slice(0, 60);
  }, [items, query]);

  const totalMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.length;
    return items.filter((it) => {
      const hay = `${it.itemCode} ${it.itemName} ${it.subCategory1 || ''} ${it.subCategory2 || ''} ${it.storageLocation || ''}`.toLowerCase();
      return hay.includes(q);
    }).length;
  }, [items, query]);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setQuery('');
    }
  }, [open]);

  const getLive = (it: RmItemOption) => Number(it.stockBucket?.liveQty ?? it.liveQty ?? 0);

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      {/* Keeps native HTML5 required validation intact */}
      {required && (
        <input
          tabIndex={-1}
          required
          value={value}
          onChange={() => {}}
          className="sr-only pointer-events-none"
          aria-hidden="true"
        />
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-left text-xs flex items-center justify-between gap-2 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900/10 disabled:bg-slate-50 disabled:text-slate-400 cursor-pointer"
      >
        <span className={`truncate ${selected ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
          {selected ? (
            <>
              <span className="font-mono font-bold">{selected.itemCode}</span> — {selected.itemName}
              {showStock ? ` (Live: ${getLive(selected)} ${selected.uom || ''})` : selected.uom ? ` (${selected.uom})` : ''}
            </>
          ) : (
            emptyLabel
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear item"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange('');
                }
              }}
              className="p-0.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        </span>
      </button>

      {open && (
        <div className="absolute z-[60] left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden min-w-[260px]">
          <div className="p-2 border-b border-slate-100 flex items-center gap-2 bg-slate-50">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 focus:outline-none"
            />
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-50">
            {!required && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-xs hover:bg-slate-50 cursor-pointer ${!value ? 'bg-slate-100 font-semibold text-slate-900' : 'text-slate-500'}`}
              >
                {emptyLabel}
              </button>
            )}
            {filtered.map((it) => {
              const isSelected = it.id === value;
              const live = getLive(it);
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => {
                    onChange(it.id);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer ${isSelected ? 'bg-blue-50 text-blue-900' : 'text-slate-800'}`}
                >
                  <div className="min-w-0">
                    <div className="truncate">
                      <span className="font-mono font-bold">{it.itemCode}</span> — {it.itemName}
                    </div>
                    {(it.subCategory1 || it.storageLocation) && (
                      <div className="text-[10px] text-slate-500 truncate">
                        {[it.subCategory1, it.subCategory2].filter(Boolean).join(' / ')}
                        {it.storageLocation ? ` • Loc: ${it.storageLocation}` : ''}
                      </div>
                    )}
                  </div>
                  {showStock ? (
                    <span className={`font-mono text-[10px] font-semibold shrink-0 px-1.5 py-0.5 rounded ${live > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>
                      {live} {it.uom || ''}
                    </span>
                  ) : it.uom ? (
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">{it.uom}</span>
                  ) : null}
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="px-3 py-4 text-center text-xs text-slate-400">No items match &ldquo;{query}&rdquo;</div>
            )}
            {totalMatches > filtered.length && (
              <div className="px-3 py-1.5 text-center text-[10px] text-slate-500 bg-slate-50">
                Showing top {filtered.length} of {totalMatches} — type more to narrow down
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
