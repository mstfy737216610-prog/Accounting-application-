import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { matchesSmartQuery } from '../../utils/searchUtils';

export interface AutocompleteOption {
  id: string;
  label: string;
  sublabel?: string;
  rightText?: string;
  rightTone?: 'neutral' | 'success' | 'warning' | 'danger';
  keywords?: string;
}

interface AutocompleteSelectProps {
  id?: string;
  label?: string;
  placeholder?: string;
  options: AutocompleteOption[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
  required?: boolean;
}

export function AutocompleteSelect({
  id,
  label,
  placeholder = 'ابحث بالاسم أو الرمز...',
  options,
  value,
  onChange,
  disabled = false,
  emptyText = 'لا توجد نتائج مطابقة',
  className = '',
  required = false,
}: AutocompleteSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => options.find((o) => o.id === value) ?? null, [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return options;
    return options.filter((o) =>
      matchesSmartQuery([o.label, o.sublabel, o.keywords, o.rightText], q)
    );
  }, [options, query]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, open]);

  const selectOption = (opt: AutocompleteOption) => {
    onChange(opt.id);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (filtered[highlightIndex]) {
        selectOption(filtered[highlightIndex]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  const toneClass = (tone?: AutocompleteOption['rightTone']) => {
    switch (tone) {
      case 'success':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'warning':
        return 'text-amber-700 dark:text-amber-400';
      case 'danger':
        return 'text-red-700 dark:text-red-400';
      default:
        return 'text-slate-500 dark:text-slate-400';
    }
  };

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
        >
          {label}
          {required && <span className="text-red-600 mr-0.5">*</span>}
        </label>
      )}
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-[#3b6696] dark:text-slate-400 absolute right-2.5 pointer-events-none" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          disabled={disabled}
          value={open ? query : selected?.label ?? ''}
          placeholder={selected && open ? selected.label : placeholder}
          onFocus={() => {
            if (!disabled) setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full ${label ? 'h-9 text-xs' : 'h-8 text-xs'} pr-8 pl-12 bg-white dark:bg-slate-900 border border-[#7a9cc4] dark:border-slate-600 rounded-[2px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-[#fffde7] dark:focus:bg-slate-900 focus:border-[#1b59a3] disabled:opacity-50 transition-colors`}
        />
        <div className="absolute left-1 flex items-center gap-0.5">
          {value && !disabled && (
            <button
              type="button"
              aria-label="مسح الاختيار"
              onClick={() => {
                onChange('');
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-[2px]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="فتح القائمة"
            disabled={disabled}
            onClick={() => setOpen((o) => !o)}
            className="p-0.5 text-[#2d5380] dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 rounded-[2px] border-r border-[#c8daee] dark:border-slate-700 pr-1"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && !disabled && (
        <ul
          role="listbox"
          className="absolute z-40 mt-0.5 w-full max-h-64 overflow-y-auto bg-white dark:bg-slate-900 border border-[#6f93bd] dark:border-slate-600 rounded-[2px] shadow-lg py-0.5"
        >
          {query.trim() && filtered.length > 0 && (
            <li className="px-2.5 py-1 text-[10px] font-bold text-[#154682] dark:text-sky-300 bg-[#edf4fc] dark:bg-slate-800 border-b border-[#cddbeb] dark:border-slate-700">
              نتائج البحث: {filtered.length} من {options.length}
            </li>
          )}
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400 text-center">
              {emptyText}
            </li>
          ) : (
            filtered.map((opt, idx) => {
              const isSelected = opt.id === value;
              const isActive = idx === highlightIndex;
              return (
                <li key={opt.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectOption(opt);
                    }}
                    onMouseEnter={() => setHighlightIndex(idx)}
                    className={`w-full text-right px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs border-b border-slate-100 dark:border-slate-800 last:border-b-0 transition-colors ${
                      isActive
                        ? 'bg-[#1f70c7] text-white'
                        : 'text-slate-800 dark:text-slate-200'
                    } ${isSelected ? 'font-bold' : ''}`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className={`text-[11px] truncate mt-0.5 ${isActive ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {opt.rightText && (
                      <span className={`text-[11px] num whitespace-nowrap shrink-0 font-semibold ${isActive ? 'text-yellow-100' : toneClass(opt.rightTone)}`}>
                        {opt.rightText}
                      </span>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
