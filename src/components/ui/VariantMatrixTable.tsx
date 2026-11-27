import React, { useMemo, useState } from 'react';
import { Copy, Grid3X3, Plus, Trash2, Wand2 } from 'lucide-react';
import type { ProductColor, ProductSize } from '../../shared/types';
import { formatBDT } from '../../lib/api';

export interface VariantMatrixRow {
  id: string;
  sizeId?: string;
  sizeName: string;
  colorId?: string;
  colorName: string;
  colorHex?: string;
  sku: string;
  barcode: string;
  costPrice: number;
  retailPrice: number;
  wholesalePrice: number;
  stockQty: number;
  lowStockAlertQty: number;
  active: boolean;
}

interface VariantMatrixTableProps {
  baseSku: string;
  baseCostPrice: number;
  baseRetailPrice: number;
  sizes: ProductSize[];
  colors: ProductColor[];
  rows: VariantMatrixRow[];
  onChange: (rows: VariantMatrixRow[]) => void;
  onQuickAddSize?: (name: string) => Promise<void>;
  onQuickAddColor?: (name: string, hexCode: string) => Promise<void>;
}

function slugToken(value: string): string {
  return (
    value
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, 4) || 'STD'
  );
}

export function VariantMatrixTable({
  baseSku,
  baseCostPrice,
  baseRetailPrice,
  sizes,
  colors,
  rows,
  onChange,
  onQuickAddSize,
  onQuickAddColor,
}: VariantMatrixTableProps) {
  const [selectedSizeIds, setSelectedSizeIds] = useState<string[]>([]);
  const [selectedColorIds, setSelectedColorIds] = useState<string[]>([]);
  const [newSizeName, setNewSizeName] = useState('');
  const [newColorName, setNewColorName] = useState('');
  const [newColorHex, setNewColorHex] = useState('#0f766e');
  const [addingAttr, setAddingAttr] = useState(false);

  const activeSizes = useMemo(() => sizes.filter((s) => s.active !== false), [sizes]);
  const activeColors = useMemo(() => colors.filter((c) => c.active !== false), [colors]);

  const toggleSize = (id: string) => {
    setSelectedSizeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleColor = (id: string) => {
    setSelectedColorIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleGenerateMatrix = () => {
    const pickedSizes = activeSizes.filter((s) => selectedSizeIds.includes(s.id));
    const pickedColors = activeColors.filter((c) => selectedColorIds.includes(c.id));
    if (pickedSizes.length === 0 && pickedColors.length === 0) return;

    const sizeEntries =
      pickedSizes.length > 0
        ? pickedSizes.map((s) => ({ id: s.id, name: s.name }))
        : [{ id: undefined, name: 'Standard' }];
    const colorEntries =
      pickedColors.length > 0
        ? pickedColors.map((c) => ({ id: c.id, name: c.name, hexCode: c.hexCode }))
        : [{ id: undefined, name: 'Default', hexCode: undefined }];

    const prefix = (baseSku || 'PRD').trim().toUpperCase().replace(/\s+/g, '-');
    const existingKeys = new Set(
      rows.map((r) => `${r.sizeName.toLowerCase()}__${r.colorName.toLowerCase()}`)
    );

    const nextRows: VariantMatrixRow[] = [...rows];
    let counter = nextRows.length + 1;
    const defaultWholesale =
      baseRetailPrice > baseCostPrice
        ? Math.round((baseCostPrice + (baseRetailPrice - baseCostPrice) * 0.7) * 100) / 100
        : baseRetailPrice;

    for (const s of sizeEntries) {
      for (const c of colorEntries) {
        const key = `${s.name.toLowerCase()}__${c.name.toLowerCase()}`;
        if (existingKeys.has(key)) continue;
        const sku = `${prefix}-${slugToken(s.name)}-${slugToken(c.name)}`;
        const barcode = `880${String(Date.now()).slice(-6)}${String(counter).padStart(3, '0')}`;
        nextRows.push({
          id: `var_${s.id ?? 'std'}_${c.id ?? 'def'}_${counter}`,
          sizeId: s.id,
          sizeName: s.name,
          colorId: c.id,
          colorName: c.name,
          colorHex: c.hexCode,
          sku,
          barcode,
          costPrice: baseCostPrice || 0,
          retailPrice: baseRetailPrice || 0,
          wholesalePrice: defaultWholesale || 0,
          stockQty: 5,
          lowStockAlertQty: 2,
          active: true,
        });
        existingKeys.add(key);
        counter += 1;
      }
    }

    onChange(nextRows);
  };

  const handleCopyFirstRowToAll = () => {
    if (rows.length < 2) return;
    const first = rows[0];
    onChange(
      rows.map((r, idx) =>
        idx === 0
          ? r
          : {
              ...r,
              costPrice: first.costPrice,
              retailPrice: first.retailPrice,
              wholesalePrice: first.wholesalePrice,
              stockQty: first.stockQty,
              lowStockAlertQty: first.lowStockAlertQty,
            }
      )
    );
  };

  const handleAddManualRow = () => {
    const idx = rows.length + 1;
    const prefix = (baseSku || 'PRD').trim().toUpperCase().replace(/\s+/g, '-');
    onChange([
      ...rows,
      {
        id: `var_custom_${Date.now()}_${idx}`,
        sizeName: activeSizes[0]?.name ?? 'Standard',
        sizeId: activeSizes[0]?.id,
        colorName: activeColors[0]?.name ?? 'Default',
        colorId: activeColors[0]?.id,
        colorHex: activeColors[0]?.hexCode,
        sku: `${prefix}-V${idx}`,
        barcode: `880${String(Date.now()).slice(-6)}${String(idx).padStart(3, '0')}`,
        costPrice: baseCostPrice || 0,
        retailPrice: baseRetailPrice || 0,
        wholesalePrice: baseRetailPrice || 0,
        stockQty: 1,
        lowStockAlertQty: 2,
        active: true,
      },
    ]);
  };

  const handleUpdateRow = <K extends keyof VariantMatrixRow>(
    id: string,
    field: K,
    value: VariantMatrixRow[K]
  ) => {
    onChange(rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const handleRemoveRow = (id: string) => {
    onChange(rows.filter((r) => r.id !== id));
  };

  async function handleQuickCreateSize() {
    if (!onQuickAddSize || !newSizeName.trim()) return;
    setAddingAttr(true);
    try {
      await onQuickAddSize(newSizeName.trim());
      setNewSizeName('');
    } finally {
      setAddingAttr(false);
    }
  }

  async function handleQuickCreateColor() {
    if (!onQuickAddColor || !newColorName.trim()) return;
    setAddingAttr(true);
    try {
      await onQuickAddColor(newColorName.trim(), newColorHex);
      setNewColorName('');
    } finally {
      setAddingAttr(false);
    }
  }

  const totalVariantStock = rows.reduce((sum, r) => sum + (Number(r.stockQty) || 0), 0);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Grid3X3 className="w-4 h-4 text-teal-700" />
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Interactive Size &times; Color Variant Matrix
            </h4>
            <p className="text-xs text-slate-500">
              Select sizes and colors (e.g. Size 34 &times; Black, Navy, White) to auto-generate editable SKU, barcode, pricing, and stock rows.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rows.length >= 2 && (
            <button
              type="button"
              onClick={handleCopyFirstRowToAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy First Row Prices/Stock to All
            </button>
          )}
          <button
            type="button"
            onClick={handleAddManualRow}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Row
          </button>
          <button
            type="button"
            onClick={handleGenerateMatrix}
            disabled={selectedSizeIds.length === 0 && selectedColorIds.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            Generate Matrix
          </button>
        </div>
      </div>

      {/* Multi-Select Sizes & Colors with Swatches + Inline Quick Add */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Multi-Select Sizes ({selectedSizeIds.length} selected)
            </span>
          </div>
          {activeSizes.length === 0 ? (
            <p className="text-xs text-slate-400">No sizes yet. Add one below.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {activeSizes.map((size) => {
                const picked = selectedSizeIds.includes(size.id);
                return (
                  <button
                    key={size.id}
                    type="button"
                    onClick={() => toggleSize(size.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                      picked
                        ? 'border-teal-700 bg-teal-50 text-teal-800 ring-1 ring-teal-600/30'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {size.name}
                  </button>
                );
              })}
            </div>
          )}
          {onQuickAddSize && (
            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
              <input
                type="text"
                value={newSizeName}
                onChange={(e) => setNewSizeName(e.target.value)}
                placeholder="Quick add size (e.g. 34, 36, XL)"
                className="flex-1 rounded-md border border-slate-200 px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={addingAttr || !newSizeName.trim()}
                onClick={handleQuickCreateSize}
                className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-40 cursor-pointer"
              >
                + Size
              </button>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Multi-Select Colors with Swatches ({selectedColorIds.length} selected)
            </span>
          </div>
          {activeColors.length === 0 ? (
            <p className="text-xs text-slate-400">No colors yet. Add one below.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {activeColors.map((color) => {
                const picked = selectedColorIds.includes(color.id);
                return (
                  <button
                    key={color.id}
                    type="button"
                    onClick={() => toggleColor(color.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                      picked
                        ? 'border-teal-700 bg-teal-50 text-teal-800 ring-1 ring-teal-600/30'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                      style={{ backgroundColor: color.hexCode || '#94a3b8' }}
                    />
                    {color.name}
                  </button>
                );
              })}
            </div>
          )}
          {onQuickAddColor && (
            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
              <input
                type="color"
                aria-label="New color swatch"
                value={newColorHex}
                onChange={(e) => setNewColorHex(e.target.value)}
                className="h-6 w-7 rounded border border-slate-200 cursor-pointer"
              />
              <input
                type="text"
                value={newColorName}
                onChange={(e) => setNewColorName(e.target.value)}
                placeholder="Quick add color (e.g. Navy)"
                className="flex-1 rounded-md border border-slate-200 px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={addingAttr || !newColorName.trim()}
                onClick={handleQuickCreateColor}
                className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-40 cursor-pointer"
              >
                + Color
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Editable Matrix Table */}
      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-2.5 py-2 font-semibold">Variant Combination</th>
                <th className="px-2 py-2 font-semibold">SKU</th>
                <th className="px-2 py-2 font-semibold">Barcode</th>
                <th className="px-2 py-2 font-semibold text-right">Cost (৳)</th>
                <th className="px-2 py-2 font-semibold text-right">Retail (৳)</th>
                <th className="px-2 py-2 font-semibold text-right">Wholesale (৳)</th>
                <th className="px-2 py-2 font-semibold text-right">Stock Qty</th>
                <th className="px-2 py-2 font-semibold text-right">Alert Qty</th>
                <th className="px-2 py-2 font-semibold text-center">Active</th>
                <th className="px-2 py-2 text-center w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="px-2.5 py-1.5 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-800">
                      <span>{row.sizeName}</span>
                      <span className="text-slate-400">&ndash;</span>
                      {row.colorHex && (
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                          style={{ backgroundColor: row.colorHex }}
                        />
                      )}
                      <span>{row.colorName}</span>
                    </div>
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="text"
                      value={row.sku}
                      onChange={(e) => handleUpdateRow(row.id, 'sku', e.target.value)}
                      className="w-28 rounded border border-slate-200 px-1.5 py-1 font-mono text-[11px]"
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="text"
                      value={row.barcode}
                      onChange={(e) => handleUpdateRow(row.id, 'barcode', e.target.value)}
                      className="w-24 rounded border border-slate-200 px-1.5 py-1 font-mono text-[11px]"
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.costPrice}
                      onChange={(e) => handleUpdateRow(row.id, 'costPrice', Math.max(0, Number(e.target.value) || 0))}
                      className="w-18 rounded border border-slate-200 px-1.5 py-1 text-right text-xs tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.retailPrice}
                      onChange={(e) => handleUpdateRow(row.id, 'retailPrice', Math.max(0, Number(e.target.value) || 0))}
                      className="w-18 rounded border border-slate-200 px-1.5 py-1 text-right text-xs tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.wholesalePrice}
                      onChange={(e) =>
                        handleUpdateRow(row.id, 'wholesalePrice', Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-18 rounded border border-slate-200 px-1.5 py-1 text-right text-xs tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={row.stockQty}
                      onChange={(e) => handleUpdateRow(row.id, 'stockQty', Math.max(0, Number(e.target.value) || 0))}
                      className="w-14 rounded border border-slate-200 px-1.5 py-1 text-right text-xs tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={row.lowStockAlertQty}
                      onChange={(e) =>
                        handleUpdateRow(row.id, 'lowStockAlertQty', Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-12 rounded border border-slate-200 px-1.5 py-1 text-right text-xs tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={row.active}
                      onChange={(e) => handleUpdateRow(row.id, 'active', e.target.checked)}
                      className="rounded border-slate-300"
                    />
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(row.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title="Remove variant"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span>
              <strong>{rows.length}</strong> variant combinations ready
            </span>
            <span>
              Combined Variant Stock: <strong className="text-slate-900">{totalVariantStock}</strong> units &middot; Est. Retail Value:{' '}
              <strong className="text-teal-800">
                {formatBDT(rows.reduce((sum, r) => sum + r.retailPrice * r.stockQty, 0))}
              </strong>
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white/80 px-4 py-3 text-center text-xs text-slate-500">
          Pick one or more Sizes and Colors above, then click <strong>Generate Matrix</strong> to create editable Size &times; Color rows.
        </div>
      )}
    </div>
  );
}
