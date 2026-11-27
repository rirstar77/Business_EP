import React from 'react';
import { Search } from 'lucide-react';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  className?: string;
  render: (row: T, index: number) => React.ReactNode;
}

interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T, index: number) => string;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  toolbarLeft?: React.ReactNode;
  toolbarRight?: React.ReactNode;
  emptyTitle?: string;
  emptyMessage?: string;
  emptyDescription?: string;
  onRowClick?: (row: T) => void;
  footerSummary?: React.ReactNode;
}

export function DataTable<T>({
  rows,
  columns,
  getRowKey,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search records...',
  toolbarLeft,
  toolbarRight,
  emptyTitle,
  emptyMessage,
  emptyDescription = 'Adjust your filters or add a new record to get started.',
  onRowClick,
  footerSummary,
}: DataTableProps<T>) {
  const resolvedEmptyTitle = emptyTitle || emptyMessage || 'No matching records found';
  const showToolbar = Boolean(onSearchChange || toolbarLeft || toolbarRight);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 bg-slate-50/50">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
            {onSearchChange && (
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchValue || ''}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
                />
              </div>
            )}
            {toolbarLeft}
          </div>
          {toolbarRight && <div className="flex flex-wrap items-center gap-2">{toolbarRight}</div>}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                  } ${col.className || ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-6 py-10 text-center">
                  <div className="text-sm font-semibold text-slate-700">{resolvedEmptyTitle}</div>
                  <div className="mt-1 text-xs text-slate-500">{emptyDescription}</div>
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => (
                <tr
                  key={getRowKey(row, idx)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors hover:bg-slate-50/80 ${onRowClick ? 'cursor-pointer' : ''}`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 align-middle ${
                        col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                      } ${col.className || ''}`}
                    >
                      {col.render(row, idx)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {footerSummary && (
        <div className="border-t border-slate-200 bg-slate-50/60 px-4 py-2.5 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
          {footerSummary}
        </div>
      )}
    </div>
  );
}
