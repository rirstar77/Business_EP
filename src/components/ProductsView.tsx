import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Barcode, Building2, Edit3, Grid3X3, Package, Plus, Search } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { filterCategoriesByType, filterProductsForBranchScope } from '../shared/commissionEngine';
import type { Product } from '../shared/types';
import { VariantMatrixTable, type VariantMatrixRow } from './ui/VariantMatrixTable';

interface ProductsViewProps {
  data: ErpBootstrapPayload;
  panelScope: 'all_branches' | 'branch';
  activeBranchId: string;
  initialMode?: 'list' | 'form' | 'details';
  onRefresh: () => Promise<void>;
}

type ProductPageMode = 'list' | 'form' | 'details';

export function ProductsView({
  data,
  panelScope,
  activeBranchId,
  initialMode = 'list',
  onRefresh,
}: ProductsViewProps) {
  const [pageMode, setPageMode] = useState<ProductPageMode>(initialMode);
  useEffect(() => {
    setPageMode(initialMode);
  }, [initialMode]);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  // Add / Edit Product form state
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('Power & Charging');
  const [unit, setUnit] = useState('pcs');
  const [defaultSize, setDefaultSize] = useState('');
  const [defaultColor, setDefaultColor] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [active, setActive] = useState(true);
  const [assignedBranchIds, setAssignedBranchIds] = useState<string[]>([
    activeBranchId || data.branches[0]?.id || '',
  ]);
  const [branchStocks, setBranchStocks] = useState<Record<string, string>>({});
  const [variantRows, setVariantRows] = useState<VariantMatrixRow[]>([]);

  // Inline quick add for Brand / Unit
  const [showQuickBrand, setShowQuickBrand] = useState(false);
  const [quickBrandName, setQuickBrandName] = useState('');
  const [showQuickUnit, setShowQuickUnit] = useState(false);
  const [quickUnitName, setQuickUnitName] = useState('');

  // Stock Adjustment state in Product Details
  const [adjType, setAdjType] = useState<'damage' | 'wastage' | 'adjustment'>('damage');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNote, setAdjNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const branchById = useMemo(() => new Map(data.branches.map((b) => [b.id, b])), [data.branches]);

  const scopedProducts = useMemo(
    () => filterProductsForBranchScope(data.products, panelScope, activeBranchId),
    [data.products, panelScope, activeBranchId]
  );

  const productCategoryOptions = useMemo(
    () => filterCategoriesByType(data.productCategories, 'PRODUCT', true),
    [data.productCategories]
  );

  const activeBrands = useMemo(
    () => (data.brands || []).filter((b) => b.active !== false),
    [data.brands]
  );

  const activeUnits = useMemo(
    () => (data.units || []).filter((u) => u.active !== false),
    [data.units]
  );

  const activeSizes = useMemo(
    () => (data.productSizes || []).filter((s) => s.active !== false),
    [data.productSizes]
  );

  const activeColors = useMemo(
    () => (data.productColors || []).filter((c) => c.active !== false),
    [data.productColors]
  );

  const categories = useMemo(
    () => Array.from(new Set(scopedProducts.map((p) => p.category))).sort(),
    [scopedProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedProducts.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q)
      );
    });
  }, [scopedProducts, search, categoryFilter]);

  const selectedProduct = useMemo(
    () => data.products.find((p) => p.id === selectedProductId) || null,
    [data.products, selectedProductId]
  );

  const selectedProductVariants = useMemo(
    () =>
      selectedProduct
        ? (data.productVariants || []).filter((v) => v.productId === selectedProduct.id)
        : [],
    [data.productVariants, selectedProduct]
  );

  const productMovements = useMemo(
    () =>
      selectedProduct
        ? data.stockMovements.filter((m) => m.productId === selectedProduct.id)
        : [],
    [data.stockMovements, selectedProduct]
  );

  function openCreateForm() {
    setEditingProduct(null);
    setName('');
    setSku('');
    setBarcode('');
    setBrand(activeBrands[0]?.name || '');
    setCategory(productCategoryOptions[0]?.name || 'Power & Charging');
    setUnit(activeUnits[0]?.shortCode || activeUnits[0]?.name || 'pcs');
    setDefaultSize('');
    setDefaultColor('');
    setCostPrice('');
    setSellingPrice('');
    setReorderLevel('5');
    setActive(true);
    const defaultBr = activeBranchId || data.branches[0]?.id || '';
    setAssignedBranchIds(defaultBr ? [defaultBr] : []);
    setBranchStocks(defaultBr ? { [defaultBr]: '10' } : {});
    setVariantRows([]);
    setError(null);
    setNotice(null);
    setPageMode('form');
  }

  function openEditForm(prod: Product) {
    setEditingProduct(prod);
    setName(prod.name);
    setSku(prod.sku);
    setBarcode(prod.barcode);
    setBrand(prod.brand || '');
    setCategory(prod.category);
    setUnit(prod.unit);
    setDefaultSize(prod.size || '');
    setDefaultColor(prod.color || '');
    setCostPrice(String(prod.costPrice));
    setSellingPrice(String(prod.sellingPrice));
    setReorderLevel(String(prod.reorderLevel));
    setActive(prod.active);
    const brIds =
      prod.assignedBranchIds && prod.assignedBranchIds.length > 0
        ? prod.assignedBranchIds
        : [prod.branchId];
    setAssignedBranchIds(brIds);
    const stockMap: Record<string, string> = {};
    for (const id of brIds) {
      stockMap[id] = String(prod.branchStocks?.[id] ?? (id === prod.branchId ? prod.stockQty : 0));
    }
    setBranchStocks(stockMap);

    const existingVariants = (data.productVariants || []).filter((v) => v.productId === prod.id);
    setVariantRows(
      existingVariants.map((v) => ({
        id: v.id,
        sizeName: v.sizeName || 'Standard',
        colorName: v.colorName || 'Default',
        colorHex: v.colorHex,
        sku: v.sku,
        barcode: v.barcode,
        costPrice: v.costPrice,
        retailPrice: v.retailPrice,
        wholesalePrice: v.wholesalePrice ?? v.retailPrice,
        stockQty: v.stockQty,
        lowStockAlertQty: prod.reorderLevel || 2,
        active: v.active !== false,
      }))
    );

    setError(null);
    setNotice(null);
    setPageMode('form');
  }

  function openDetails(prod: Product) {
    setSelectedProductId(prod.id);
    setError(null);
    setNotice(null);
    setPageMode('details');
  }

  function toggleBranchAssignment(branchId: string) {
    setAssignedBranchIds((prev) => {
      if (prev.includes(branchId)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== branchId);
      }
      return [...prev, branchId];
    });
    setBranchStocks((prev) => ({ ...prev, [branchId]: prev[branchId] ?? '0' }));
  }

  async function handleQuickAddBrand() {
    if (!quickBrandName.trim()) return;
    setBusy(true);
    try {
      await apiRequest('/api/erp/brands', {
        method: 'POST',
        body: { name: quickBrandName.trim() },
      });
      setBrand(quickBrandName.trim());
      setQuickBrandName('');
      setShowQuickBrand(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add brand.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickAddUnit() {
    if (!quickUnitName.trim()) return;
    setBusy(true);
    try {
      await apiRequest('/api/erp/units', {
        method: 'POST',
        body: { name: quickUnitName.trim(), shortName: quickUnitName.trim().toLowerCase() },
      });
      setUnit(quickUnitName.trim().toLowerCase());
      setQuickUnitName('');
      setShowQuickUnit(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add unit.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickAddSize(sizeName: string) {
    await apiRequest('/api/erp/sizes', { method: 'POST', body: { name: sizeName } });
    await onRefresh();
  }

  async function handleQuickAddColor(colorName: string, hexCode: string) {
    await apiRequest('/api/erp/colors', {
      method: 'POST',
      body: { name: colorName, hexCode },
    });
    await onRefresh();
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const numericStocks: Record<string, number> = {};
      let totalStock = 0;
      for (const brId of assignedBranchIds) {
        const qty = Math.max(0, Number(branchStocks[brId] || 0));
        numericStocks[brId] = qty;
        totalStock += qty;
      }

      let savedProductId = editingProduct?.id || '';

      if (editingProduct) {
        await apiRequest(`/api/erp/products/${editingProduct.id}`, {
          method: 'PUT',
          body: {
            name,
            sku,
            barcode,
            brand: brand || undefined,
            category,
            unit,
            size: defaultSize || undefined,
            color: defaultColor || undefined,
            costPrice: Number(costPrice) || 0,
            sellingPrice: Number(sellingPrice) || 0,
            reorderLevel: Number(reorderLevel) || 5,
            active,
            assignedBranchIds,
            branchStocks: numericStocks,
          },
        });
        savedProductId = editingProduct.id;
      } else {
        const created = await apiRequest<{ product: Product }>('/api/erp/products', {
          method: 'POST',
          body: {
            name,
            sku,
            barcode,
            brand: brand || undefined,
            category,
            unit,
            size: defaultSize || undefined,
            color: defaultColor || undefined,
            costPrice: Number(costPrice) || 0,
            sellingPrice: Number(sellingPrice) || 0,
            stockQty: totalStock,
            reorderLevel: Number(reorderLevel) || 5,
          },
        });
        savedProductId = created.product.id;
        await apiRequest(`/api/erp/products/${savedProductId}`, {
          method: 'PUT',
          body: {
            brand: brand || undefined,
            size: defaultSize || undefined,
            color: defaultColor || undefined,
            assignedBranchIds,
            branchStocks: numericStocks,
            active,
          },
        });
      }

      if (variantRows.length > 0 && savedProductId) {
        await apiRequest(`/api/v1/products/${savedProductId}/variants/batch`, {
          method: 'POST',
          branchId: activeBranchId,
          body: {
            replaceExisting: Boolean(editingProduct),
            syncProductStock: true,
            variants: variantRows.map((row) => ({
              sizeName: row.sizeName,
              colorName: row.colorName,
              colorHex: row.colorHex,
              sku: row.sku,
              barcode: row.barcode,
              costPrice: row.costPrice,
              retailPrice: row.retailPrice,
              wholesalePrice: row.wholesalePrice,
              stockQty: row.stockQty,
            })),
          },
        });
      }

      setNotice(
        editingProduct
          ? `Updated product "${name}"${variantRows.length > 0 ? ` with ${variantRows.length} variants` : ''}.`
          : `Added "${name}"${variantRows.length > 0 ? ` with ${variantRows.length} Size × Color variants` : ''}.`
      );
      setSelectedProductId(savedProductId);
      setPageMode('details');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStockAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProduct) return;
    setBusy(true);
    setError(null);
    try {
      const qty = Math.max(1, Number(adjQty) || 1);
      await apiRequest('/api/erp/stock/adjust', {
        method: 'POST',
        body: {
          productId: selectedProduct.id,
          type: adjType,
          qtyDelta: adjType === 'adjustment' ? qty : -qty,
          note: adjNote || `Stock ${adjType} from Product Details`,
        },
      });
      setAdjNote('');
      setNotice('Stock adjustment posted to inventory & accounting ledger.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stock adjustment failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {pageMode === 'list'
              ? 'Products Catalog'
              : pageMode === 'form'
              ? editingProduct
                ? `Edit Product — ${editingProduct.name}`
                : 'Add New Product'
              : selectedProduct?.name || 'Product Details'}
          </h1>
          <p className="text-xs text-slate-600">
            {panelScope === 'branch'
              ? `Branch Panel: Showing products assigned to ${branchById.get(activeBranchId)?.name || 'this branch'}.`
              : 'Manage products, dynamic brands, categories, units, Size × Color variant matrix, and branch stock.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {pageMode !== 'list' && (
            <button
              type="button"
              onClick={() => setPageMode('list')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Product List
            </button>
          )}
          {pageMode === 'list' && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Product
            </button>
          )}
          {pageMode === 'details' && selectedProduct && (
            <button
              type="button"
              onClick={() => openEditForm(selectedProduct)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Product
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* PAGE 1: PRODUCT LIST */}
      {pageMode === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3 text-xs">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                aria-label="Search products"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by product name, brand, SKU, or barcode..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2"
              />
            </div>
            <select
              aria-label="Filter products by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-3 font-medium">Product / SKU</th>
                    <th className="px-4 py-3 font-medium">Category &amp; Brand</th>
                    <th className="px-4 py-3 font-medium">Variants</th>
                    <th className="px-4 py-3 font-medium">Assigned Branches</th>
                    <th className="px-4 py-3 font-medium text-right">Cost Price</th>
                    <th className="px-4 py-3 font-medium text-right">Selling Price</th>
                    <th className="px-4 py-3 font-medium text-right">Stock</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const brIds =
                      p.assignedBranchIds && p.assignedBranchIds.length > 0
                        ? p.assignedBranchIds
                        : [p.branchId];
                    const branchStockDisplay =
                      panelScope === 'branch' && p.branchStocks?.[activeBranchId] !== undefined
                        ? p.branchStocks[activeBranchId]
                        : p.stockQty;
                    const variantCount = (data.productVariants || []).filter(
                      (v) => v.productId === p.id
                    ).length;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openDetails(p)}
                            className="font-semibold text-slate-900 hover:text-teal-700 text-left cursor-pointer"
                          >
                            {p.name}
                          </button>
                          <div className="font-mono text-[11px] text-slate-500">
                            {p.sku} · {p.barcode}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <div>{p.category}</div>
                          {p.brand && <div className="text-[11px] text-slate-500">{p.brand}</div>}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {variantCount > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 border border-teal-200">
                              <Grid3X3 className="w-3 h-3" />
                              {variantCount} variants
                            </span>
                          ) : (
                            <span className="text-slate-400">Single item</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {brIds.map((id) => branchById.get(id)?.code || id).join(', ')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatBDT(p.costPrice)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatBDT(p.sellingPrice)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                          <span
                            className={
                              branchStockDisplay <= p.reorderLevel ? 'text-amber-700' : 'text-slate-900'
                            }
                          >
                            {branchStockDisplay} {p.unit}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => openDetails(p)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PAGE 2: ADD / EDIT PRODUCT */}
      {pageMode === 'form' && (
        <form
          onSubmit={handleSaveProduct}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="prod-name" className="block font-medium text-slate-700">
                Product Name <span className="text-red-500">*</span>
              </label>
              <input
                id="prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Anker 65W GaN Fast Charger"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div>
              <label htmlFor="prod-cat" className="block font-medium text-slate-700">
                Product Category <span className="text-red-500">*</span>
              </label>
              <select
                id="prod-cat"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {category && !productCategoryOptions.some((c) => c.name === category) && (
                  <option value={category}>{category}</option>
                )}
                {productCategoryOptions.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Dynamic Brand Dropdown + inline + Add New */}
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="prod-brand" className="block font-medium text-slate-700">
                  Brand
                </label>
                <button
                  type="button"
                  onClick={() => setShowQuickBrand((v) => !v)}
                  className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  + Add New
                </button>
              </div>
              <select
                id="prod-brand"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">No Brand / Generic</option>
                {brand && !activeBrands.some((b) => b.name === brand) && (
                  <option value={brand}>{brand}</option>
                )}
                {activeBrands.map((b) => (
                  <option key={b.id} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
              {showQuickBrand && (
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    type="text"
                    value={quickBrandName}
                    onChange={(e) => setQuickBrandName(e.target.value)}
                    placeholder="New brand name..."
                    className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleQuickAddBrand}
                    disabled={busy}
                    className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>

            {/* Dynamic Unit Dropdown + inline + Add New */}
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="prod-unit" className="block font-medium text-slate-700">
                  Unit <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowQuickUnit((v) => !v)}
                  className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  + Add New
                </button>
              </div>
              <select
                id="prod-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {unit &&
                  !activeUnits.some(
                    (u) => u.shortCode === unit || u.name === unit
                  ) && <option value={unit}>{unit}</option>}
                {activeUnits.map((u) => (
                  <option key={u.id} value={u.shortCode || u.name}>
                    {u.name} ({u.shortCode})
                  </option>
                ))}
              </select>
              {showQuickUnit && (
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    type="text"
                    value={quickUnitName}
                    onChange={(e) => setQuickUnitName(e.target.value)}
                    placeholder="e.g. Box, Pair, Set"
                    className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleQuickAddUnit}
                    disabled={busy}
                    className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="prod-sku" className="block font-medium text-slate-700">
                Base SKU Code
              </label>
              <input
                id="prod-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Auto if blank"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>

            <div>
              <label htmlFor="prod-bar" className="block font-medium text-slate-700">
                Barcode
              </label>
              <input
                id="prod-bar"
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Auto if blank"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>

            {/* Default Size Dropdown */}
            <div>
              <label htmlFor="prod-size" className="block font-medium text-slate-700">
                Default Size (Single Item)
              </label>
              <select
                id="prod-size"
                value={defaultSize}
                onChange={(e) => setDefaultSize(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">None / Multi-Size Below</option>
                {activeSizes.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Default Color Dropdown */}
            <div>
              <label htmlFor="prod-color" className="block font-medium text-slate-700">
                Default Color (Single Item)
              </label>
              <select
                id="prod-color"
                value={defaultColor}
                onChange={(e) => setDefaultColor(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">None / Multi-Color Below</option>
                {activeColors.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="prod-cost" className="block font-medium text-slate-700">
                Cost Price (BDT) <span className="text-red-500">*</span>
              </label>
              <input
                id="prod-cost"
                type="number"
                min="0"
                step="0.01"
                required
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>

            <div>
              <label htmlFor="prod-sell" className="block font-medium text-slate-700">
                Selling Price (BDT) <span className="text-red-500">*</span>
              </label>
              <input
                id="prod-sell"
                type="number"
                min="0"
                step="0.01"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>

            <div>
              <label htmlFor="prod-reorder" className="block font-medium text-slate-700">
                Low-Stock Alert Level
              </label>
              <input
                id="prod-reorder"
                type="number"
                min="0"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
          </div>

          {/* Interactive Size x Color Variant Matrix Table */}
          <VariantMatrixTable
            baseSku={sku || name.slice(0, 6)}
            baseCostPrice={Number(costPrice) || 0}
            baseRetailPrice={Number(sellingPrice) || 0}
            sizes={data.productSizes || []}
            colors={data.productColors || []}
            rows={variantRows}
            onChange={setVariantRows}
            onQuickAddSize={handleQuickAddSize}
            onQuickAddColor={handleQuickAddColor}
          />

          {/* Branch Assignment & Per-Branch Stock Breakdown */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Building2 className="h-4 w-4 text-teal-700" />
              Branch Assignments &amp; Branch Stock Quantities
            </div>
            <p className="text-[11px] text-slate-500">
              Select which branches carry this product. If variants are added above, total product stock syncs automatically with your variant matrix.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.branches.map((br) => {
                const checked = assignedBranchIds.includes(br.id);
                return (
                  <div
                    key={br.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
                  >
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBranchAssignment(br.id)}
                        className="rounded border-slate-300"
                      />
                      <span className="font-medium text-slate-800">
                        {br.name} ({br.code})
                      </span>
                    </label>
                    {checked && (
                      <input
                        type="number"
                        min="0"
                        aria-label={`Stock quantity for ${br.name}`}
                        value={branchStocks[br.id] ?? '0'}
                        onChange={(e) =>
                          setBranchStocks((prev) => ({ ...prev, [br.id]: e.target.value }))
                        }
                        className="w-20 rounded border border-slate-300 px-2 py-1 font-mono text-right"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              <span className="font-medium text-slate-700">Active for sale in POS</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPageMode('list')}
                className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                {editingProduct ? 'Save Product Changes' : 'Create Product'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* PAGE 3: PRODUCT DETAILS */}
      {pageMode === 'details' && selectedProduct && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">Total Stock</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {selectedProduct.stockQty} {selectedProduct.unit}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Cost Price</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatBDT(selectedProduct.costPrice)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Selling Price</div>
              <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">
                {formatBDT(selectedProduct.sellingPrice)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Unit Profit Margin</div>
              <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">
                {formatBDT(selectedProduct.sellingPrice - selectedProduct.costPrice)}
              </div>
            </div>
          </div>

          {selectedProductVariants.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Grid3X3 className="w-4 h-4 text-teal-700" />
                  Size &times; Color Variants ({selectedProductVariants.length})
                </div>
                <button
                  type="button"
                  onClick={() => openEditForm(selectedProduct)}
                  className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  Edit Variant Matrix
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-4 py-2.5 font-medium">Variant</th>
                      <th className="px-4 py-2.5 font-medium">SKU / Barcode</th>
                      <th className="px-4 py-2.5 font-medium text-right">Cost</th>
                      <th className="px-4 py-2.5 font-medium text-right">Retail</th>
                      <th className="px-4 py-2.5 font-medium text-right">Wholesale</th>
                      <th className="px-4 py-2.5 font-medium text-right">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedProductVariants.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                            {v.colorHex && (
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-slate-300"
                                style={{ backgroundColor: v.colorHex }}
                              />
                            )}
                            {v.attributeSummary || `${v.sizeName || 'Std'} / ${v.colorName || 'Default'}`}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {v.sku} · {v.barcode}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatBDT(v.costPrice)}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-teal-800">
                          {formatBDT(v.retailPrice)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                          {formatBDT(v.wholesalePrice ?? v.retailPrice)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900">
                          {v.stockQty}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                  <Package className="h-4 w-4 text-teal-700" />
                  Branch Stock &amp; Attributes
                </div>
                <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                  <span>Category: <strong className="text-slate-900">{selectedProduct.category}</strong></span>
                  {selectedProduct.brand && (
                    <span>· Brand: <strong className="text-slate-900">{selectedProduct.brand}</strong></span>
                  )}
                  {selectedProduct.size && (
                    <span>· Size: <strong className="text-slate-900">{selectedProduct.size}</strong></span>
                  )}
                  {selectedProduct.color && (
                    <span>· Color: <strong className="text-slate-900">{selectedProduct.color}</strong></span>
                  )}
                </div>
                <div className="divide-y divide-slate-100">
                  {(selectedProduct.assignedBranchIds && selectedProduct.assignedBranchIds.length > 0
                    ? selectedProduct.assignedBranchIds
                    : [selectedProduct.branchId]
                  ).map((brId) => (
                    <div key={brId} className="py-2.5 flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-slate-800">
                          {branchById.get(brId)?.name || brId}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {branchById.get(brId)?.code}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {selectedProduct.branchStocks?.[brId] ??
                          (brId === selectedProduct.branchId ? selectedProduct.stockQty : 0)}{' '}
                        {selectedProduct.unit}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                  <Barcode className="h-4 w-4 text-slate-700" />
                  Product Label &amp; Quick Stock Adjustment
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">{selectedProduct.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      SKU: {selectedProduct.sku} · Barcode: {selectedProduct.barcode}
                    </div>
                  </div>
                  <div className="font-mono font-bold text-sm text-slate-900">
                    {formatBDT(selectedProduct.sellingPrice)}
                  </div>
                </div>

                <form onSubmit={handleStockAdjustment} className="space-y-2.5 pt-2">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Stock adjustment type"
                      value={adjType}
                      onChange={(e) =>
                        setAdjType(e.target.value as 'damage' | 'wastage' | 'adjustment')
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="damage">Damage (-)</option>
                      <option value="wastage">Wastage (-)</option>
                      <option value="adjustment">Restock (+)</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      aria-label="Adjustment quantity"
                      value={adjQty}
                      onChange={(e) => setAdjQty(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </div>
                  <input
                    type="text"
                    aria-label="Adjustment reason"
                    value={adjNote}
                    onChange={(e) => setAdjNote(e.target.value)}
                    placeholder="Reason for stock change..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white cursor-pointer"
                  >
                    Post Stock Adjustment
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
                Stock Movement History ({productMovements.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-4 py-2.5 font-medium">Date / Ref</th>
                      <th className="px-4 py-2.5 font-medium">Type</th>
                      <th className="px-4 py-2.5 font-medium">Note</th>
                      <th className="px-4 py-2.5 font-medium text-right">Qty Change</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {productMovements.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                          No stock movements logged yet for this product.
                        </td>
                      </tr>
                    ) : (
                      productMovements.map((m) => (
                        <tr key={m.id}>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                            {m.createdAt.slice(0, 10)} · {m.referenceNo}
                          </td>
                          <td className="px-4 py-2.5 capitalize text-slate-800">
                            {m.type.replace('_', ' ')}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{m.note}</td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${
                              m.qtyDelta >= 0 ? 'text-teal-800' : 'text-red-700'
                            }`}
                          >
                            {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
