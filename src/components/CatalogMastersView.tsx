import React, { useMemo, useState } from 'react';
import {
  Barcode,
  Boxes,
  Edit3,
  Layers,
  Palette,
  Plus,
  Printer,
  Ruler,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Wrench,
} from 'lucide-react';
import { apiRequest, type ErpBootstrapPayload } from '../lib/api';
import { filterCategoriesByType, generateVariantMatrix } from '../shared/commissionEngine';
import type { CategoryType, ProductCategory } from '../shared/types';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';

interface CatalogMastersViewProps {
  data: ErpBootstrapPayload;
  activePath: string;
  activeBranchId: string;
  onNavigate: (path: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const fmt = (n: number) =>
  `৳${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const CATALOG_TABS = [
  { path: '/admin/categories', label: 'Categories', icon: Boxes },
  { path: '/admin/variants', label: 'Variants', icon: Layers },
  { path: '/admin/sizes', label: 'Sizes', icon: Ruler },
  { path: '/admin/colors', label: 'Colors', icon: Palette },
  { path: '/admin/attributes', label: 'Attributes', icon: SlidersHorizontal },
  { path: '/admin/brands', label: 'Brands', icon: Tag },
  { path: '/admin/units', label: 'Units', icon: Tag },
  { path: '/admin/serial-warranty', label: 'Serial & Warranty', icon: ShieldCheck },
  { path: '/admin/barcode-print', label: 'Barcode Print', icon: Barcode },
  { path: '/admin/stock-adjustments', label: 'Stock Adjustments', icon: Wrench },
];

export const CatalogMastersView: React.FC<CatalogMastersViewProps> = ({
  data,
  activePath,
  activeBranchId,
  onNavigate,
  onRefresh,
  onToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  // Dual-type Categories filter & modal state
  const [catTypeFilter, setCatTypeFilter] = useState<'ALL' | CategoryType>('ALL');
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<ProductCategory | null>(null);
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('PRODUCT');
  const [catParentId, setCatParentId] = useState('');
  const [catDescription, setCatDescription] = useState('');
  const [catActive, setCatActive] = useState(true);

  // Quick-add modals for Brands, Units, Sizes, Colors, Attributes
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [brandName, setBrandName] = useState('');
  const [brandOrigin, setBrandOrigin] = useState('');

  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [unitName, setUnitName] = useState('');
  const [unitShort, setUnitShort] = useState('');
  const [unitDecimal, setUnitDecimal] = useState(false);

  const [sizeModalOpen, setSizeModalOpen] = useState(false);
  const [sizeName, setSizeName] = useState('');
  const [sizeCode, setSizeCode] = useState('');

  const [colorModalOpen, setColorModalOpen] = useState(false);
  const [colorName, setColorName] = useState('');
  const [colorHex, setColorHex] = useState('#0f766e');

  const [attrModalOpen, setAttrModalOpen] = useState(false);
  const [attrName, setAttrName] = useState('');
  const [attrValues, setAttrValues] = useState('');

  // Variant Matrix state
  const [varProductId, setVarProductId] = useState(data.products[0]?.id || '');
  const [selectedSizes, setSelectedSizes] = useState<string[]>(() =>
    data.productSizes.slice(0, 2).map((s) => s.name)
  );
  const [selectedColors, setSelectedColors] = useState<string[]>(() =>
    data.productColors.slice(0, 2).map((c) => c.name)
  );
  const [varStockPerCombo, setVarStockPerCombo] = useState('5');

  // Serial/IMEI state
  const [serialProdId, setSerialProdId] = useState(data.products[0]?.id || '');
  const [serialCode, setSerialCode] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState('12');

  // Barcode Print state
  const [barcodeProductId, setBarcodeProductId] = useState(data.products[0]?.id || '');
  const [barcodeCopies, setBarcodeCopies] = useState('6');

  // Stock Adjustment state
  const [adjProductId, setAdjProductId] = useState(data.products[0]?.id || '');
  const [adjType, setAdjType] = useState<'damage' | 'wastage' | 'adjustment'>('damage');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNote, setAdjNote] = useState('');

  const q = search.trim().toLowerCase();

  const filteredCategories = useMemo(() => {
    const byType = filterCategoriesByType(data.productCategories, catTypeFilter, false);
    if (!q) return byType;
    return byType.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.slug || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
    );
  }, [data.productCategories, catTypeFilter, q]);

  const productCatCount = useMemo(
    () => filterCategoriesByType(data.productCategories, 'PRODUCT', false).length,
    [data.productCategories]
  );
  const serviceCatCount = useMemo(
    () => filterCategoriesByType(data.productCategories, 'SERVICE', false).length,
    [data.productCategories]
  );

  const eligibleParentCategories = useMemo(
    () =>
      data.productCategories.filter(
        (c) => (c.type || 'PRODUCT') === catType && c.id !== editingCat?.id
      ),
    [data.productCategories, catType, editingCat]
  );

  const filteredVariants = useMemo(
    () =>
      data.productVariants.filter(
        (v) => !q || v.sku.toLowerCase().includes(q) || v.productName.toLowerCase().includes(q)
      ),
    [data.productVariants, q]
  );
  const filteredBrands = useMemo(
    () => data.brands.filter((b) => !q || b.name.toLowerCase().includes(q)),
    [data.brands, q]
  );
  const filteredUnits = useMemo(
    () =>
      data.units.filter(
        (u) => !q || u.name.toLowerCase().includes(q) || u.shortCode.toLowerCase().includes(q)
      ),
    [data.units, q]
  );
  const filteredSizes = useMemo(
    () =>
      data.productSizes.filter(
        (s) => !q || s.name.toLowerCase().includes(q) || s.shortCode.toLowerCase().includes(q)
      ),
    [data.productSizes, q]
  );
  const filteredColors = useMemo(
    () => data.productColors.filter((c) => !q || c.name.toLowerCase().includes(q)),
    [data.productColors, q]
  );
  const filteredAttrs = useMemo(
    () =>
      data.productAttributes.filter(
        (a) => !q || a.name.toLowerCase().includes(q) || a.values.join(' ').toLowerCase().includes(q)
      ),
    [data.productAttributes, q]
  );
  const filteredSerials = useMemo(
    () =>
      data.productSerialImeis.filter(
        (s) => !q || s.serialOrImei.toLowerCase().includes(q) || s.productName.toLowerCase().includes(q)
      ),
    [data.productSerialImeis, q]
  );
  const filteredMovements = useMemo(
    () =>
      data.stockMovements
        .filter(
          (m) => !q || m.referenceNo.toLowerCase().includes(q) || m.productName.toLowerCase().includes(q)
        )
        .slice(0, 20),
    [data.stockMovements, q]
  );

  const openAddCategoryModal = () => {
    setEditingCat(null);
    setCatName('');
    setCatType(catTypeFilter === 'SERVICE' ? 'SERVICE' : 'PRODUCT');
    setCatParentId('');
    setCatDescription('');
    setCatActive(true);
    setCatModalOpen(true);
  };

  const openEditCategoryModal = (cat: ProductCategory) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatType(cat.type || 'PRODUCT');
    setCatParentId(cat.parentId || '');
    setCatDescription(cat.description || '');
    setCatActive(cat.isActive !== false);
    setCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setBusy(true);
    try {
      if (editingCat) {
        await apiRequest(`/api/v1/categories/${editingCat.id}`, {
          method: 'PATCH',
          branchId: activeBranchId,
          body: {
            name: catName.trim(),
            type: catType,
            parentId: catParentId || null,
            description: catDescription.trim(),
            isActive: catActive,
          },
        });
        onToast(`Category "${catName.trim()}" updated.`);
      } else {
        await apiRequest('/api/v1/categories', {
          method: 'POST',
          branchId: activeBranchId,
          body: {
            name: catName.trim(),
            type: catType,
            parentId: catParentId || undefined,
            description: catDescription.trim(),
            isActive: catActive,
          },
        });
        onToast(`${catType === 'SERVICE' ? 'Service' : 'Product'} category "${catName.trim()}" created.`);
      }
      setCatModalOpen(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save category.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectedVarProduct = data.products.find((p) => p.id === varProductId);
  const matrixPreview = useMemo(() => {
    if (!selectedVarProduct) return [];
    const sizeObjs = selectedSizes.map((name) => {
      const found = data.productSizes.find((s) => s.name === name);
      return { name, shortCode: found?.shortCode || name.slice(0, 4).toUpperCase() };
    });
    const colorObjs = selectedColors.map((name) => {
      const found = data.productColors.find((c) => c.name === name);
      return {
        name,
        shortCode: found?.shortCode || name.slice(0, 3).toUpperCase(),
        hexCode: found?.hexCode || '#0f766e',
      };
    });
    return generateVariantMatrix({
      productSku: selectedVarProduct.sku,
      baseCost: selectedVarProduct.costPrice,
      baseRetail: selectedVarProduct.sellingPrice,
      baseWholesale: Math.round(selectedVarProduct.sellingPrice * 0.92),
      sizes: sizeObjs,
      colors: colorObjs,
    });
  }, [selectedVarProduct, selectedSizes, selectedColors, data.productSizes, data.productColors]);

  const toggleItem = (list: string[], val: string, setter: (next: string[]) => void) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const submitGeneric = async (
    url: string,
    body: Record<string, unknown>,
    successMsg: string,
    onDone?: () => void
  ) => {
    setBusy(true);
    try {
      await apiRequest(url, { method: 'POST', branchId: activeBranchId, body });
      await onRefresh();
      onDone?.();
      onToast(successMsg);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Operation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const categoryColumns: DataTableColumn<ProductCategory>[] = [
    {
      key: 'name',
      header: 'Category Name',
      render: (c) => (
        <div>
          <div className="font-semibold text-slate-900">{c.name}</div>
          <div className="font-mono text-[11px] text-slate-400">/{c.slug}</div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (c) => {
        const isService = c.type === 'SERVICE';
        return (
          <span
            className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
              isService
                ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                : 'bg-teal-50 text-teal-800 border border-teal-200'
            }`}
          >
            {isService ? 'Service' : 'Product'}
          </span>
        );
      },
    },
    {
      key: 'parent',
      header: 'Parent Category',
      render: (c) => (
        <span className="text-slate-600">
          {c.parentId
            ? data.productCategories.find((p) => p.id === c.parentId)?.name || 'Top-Level'
            : 'Top-Level'}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (c) => <span className="text-slate-500 text-xs">{c.description || '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (c) => (
        <span
          className={`text-xs font-semibold ${
            c.isActive !== false ? 'text-emerald-700' : 'text-slate-400'
          }`}
        >
          {c.isActive !== false ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <button
          type="button"
          onClick={() => openEditCategoryModal(c)}
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Edit3 className="h-3 w-3" />
          Edit
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h1 className="text-xl font-bold text-slate-900">Catalog Masters, Variants &amp; Inventory Tools</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Manage Product &amp; Service categories, brands, units, sizes, colors, attributes, auto-generated variant matrices, serial/IMEI warranty records, barcodes, and stock adjustments.
        </p>
        <div className="flex flex-wrap gap-1.5 mt-4 pt-3 border-t border-slate-100">
          {CATALOG_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activePath === tab.path;
            return (
              <button
                key={tab.path}
                type="button"
                onClick={() => {
                  setSearch('');
                  onNavigate(tab.path);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  active ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. DUAL-TYPE CATEGORIES (PRODUCT vs SERVICE) */}
      {activePath === '/admin/categories' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Filter categories by type"
              className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs"
            >
              {(
                [
                  { id: 'ALL', label: `All (${data.productCategories.length})` },
                  { id: 'PRODUCT', label: `Product Categories (${productCatCount})` },
                  { id: 'SERVICE', label: `Service Categories (${serviceCatCount})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={catTypeFilter === t.id}
                  onClick={() => setCatTypeFilter(t.id)}
                  className={`rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                    catTypeFilter === t.id
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={openAddCategoryModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Category
            </button>
          </div>

          <DataTable
            rows={filteredCategories}
            columns={categoryColumns}
            getRowKey={(c) => c.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search categories by name, slug, or description..."
            emptyTitle="No categories found"
            emptyDescription="Switch type filter or click Add Category to create one."
            footerSummary={
              <span>
                Showing <strong>{filteredCategories.length}</strong> of {data.productCategories.length} categories · Product dropdowns load Product categories; Service forms load Service categories.
              </span>
            }
          />

          <FormModal
            open={catModalOpen}
            title={editingCat ? `Edit Category — ${editingCat.name}` : 'Add Category'}
            subtitle="Choose whether this category belongs to Physical Products or Services. Parent categories are automatically filtered by the selected type."
            onClose={() => setCatModalOpen(false)}
            onSubmit={handleSaveCategory}
            submitLabel={editingCat ? 'Save Changes' : 'Create Category'}
            submitting={busy}
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Category Type <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['PRODUCT', 'SERVICE'] as const).map((typeOpt) => (
                    <button
                      key={typeOpt}
                      type="button"
                      onClick={() => {
                        setCatType(typeOpt);
                        if (catParentId) {
                          const parentObj = data.productCategories.find((p) => p.id === catParentId);
                          if (parentObj && (parentObj.type || 'PRODUCT') !== typeOpt) {
                            setCatParentId('');
                          }
                        }
                      }}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        catType === typeOpt
                          ? typeOpt === 'SERVICE'
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                            : 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {typeOpt === 'PRODUCT' ? 'Product Category' : 'Service Category'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="modal-cat-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Category Name <span className="text-red-500">*</span>
                </label>
                <input
                  id="modal-cat-name"
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder={catType === 'SERVICE' ? 'e.g. Display Replacement' : 'e.g. Fast Chargers'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="modal-cat-parent" className="block text-xs font-semibold text-slate-700 mb-1">
                  Parent Category ({catType === 'SERVICE' ? 'Service' : 'Product'} only)
                </label>
                <select
                  id="modal-cat-parent"
                  value={catParentId}
                  onChange={(e) => setCatParentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">No Parent (Top-Level Category)</option>
                  {eligibleParentCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="modal-cat-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                  Description (Optional)
                </label>
                <textarea
                  id="modal-cat-desc"
                  rows={2}
                  value={catDescription}
                  onChange={(e) => setCatDescription(e.target.value)}
                  placeholder="Short note describing items in this category..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catActive}
                  onChange={(e) => setCatActive(e.target.checked)}
                />
                Category is Active (visible in dropdowns)
              </label>
            </div>
          </FormModal>
        </div>
      )}

      {/* 2. VARIANTS MATRIX GENERATOR */}
      {activePath === '/admin/variants' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Product Variant Matrix Generator</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Parent Product</label>
                <select
                  value={varProductId}
                  onChange={(e) => setVarProductId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Opening Stock per Variant</label>
                <input
                  type="number"
                  value={varStockPerCombo}
                  onChange={(e) => setVarStockPerCombo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={busy || matrixPreview.length === 0}
                  onClick={() =>
                    submitGeneric(
                      '/api/erp/catalog/variants/generate',
                      {
                        productId: varProductId,
                        sizeNames: selectedSizes,
                        colorNames: selectedColors,
                        stockPerVariant: Number(varStockPerCombo) || 0,
                      },
                      `Generated ${matrixPreview.length} product variant combination(s).`
                    )
                  }
                  className="w-full px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  Generate &amp; Save {matrixPreview.length} Variant(s)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs font-bold text-slate-700 mb-2">Select Sizes</div>
                <div className="flex flex-wrap gap-2">
                  {data.productSizes.map((s) => (
                    <label
                      key={s.id}
                      className="inline-flex items-center gap-1.5 text-xs bg-white border border-slate-300 px-2.5 py-1.5 rounded-lg cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedSizes.includes(s.name)}
                        onChange={() => toggleItem(selectedSizes, s.name, setSelectedSizes)}
                      />
                      {s.name} ({s.shortCode})
                    </label>
                  ))}
                </div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-xs font-bold text-slate-700 mb-2">Select Colors</div>
                <div className="flex flex-wrap gap-2">
                  {data.productColors.map((c) => (
                    <label
                      key={c.id}
                      className="inline-flex items-center gap-1.5 text-xs bg-white border border-slate-300 px-2.5 py-1.5 rounded-lg cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedColors.includes(c.name)}
                        onChange={() => toggleItem(selectedColors, c.name, setSelectedColors)}
                      />
                      <span
                        className="w-3 h-3 rounded-full border border-slate-300"
                        style={{ backgroundColor: c.hexCode }}
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {matrixPreview.length > 0 && (
              <div className="text-xs text-slate-600 bg-teal-50 border border-teal-200 rounded-lg p-3">
                <span className="font-bold text-teal-900">Matrix Preview ({matrixPreview.length} SKUs): </span>
                {matrixPreview.map((m) => m.sku).join(' · ')}
              </div>
            )}
          </div>

          <DataTable
            rows={filteredVariants}
            getRowKey={(v) => v.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search variant SKU or product..."
            toolbarLeft={<span className="text-xs font-bold text-slate-700">Saved Product Variants ({data.productVariants.length})</span>}
            columns={[
              {
                key: 'sku',
                header: 'Variant SKU',
                render: (v) => <span className="font-mono text-xs font-semibold text-slate-800">{v.sku}</span>,
              },
              { key: 'product', header: 'Product', render: (v) => <span className="text-slate-800">{v.productName}</span> },
              {
                key: 'combo',
                header: 'Size / Color',
                render: (v) => (
                  <span className="text-xs text-slate-600">
                    {[v.sizeName, v.colorName].filter(Boolean).join(' / ') || 'Standard'}
                  </span>
                ),
              },
              {
                key: 'price',
                header: 'Sell Price',
                align: 'right',
                render: (v) => <span className="font-mono font-semibold">{fmt(v.retailPrice)}</span>,
              },
              {
                key: 'stock',
                header: 'Stock',
                align: 'right',
                render: (v) => <span className="font-mono font-bold text-teal-700">{v.stockQty}</span>,
              },
            ]}
          />
        </div>
      )}

      {/* 3. BRANDS */}
      {activePath === '/admin/brands' && (
        <>
          <DataTable
            rows={filteredBrands}
            getRowKey={(b) => b.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search brands..."
            toolbarRight={
              <button
                type="button"
                onClick={() => {
                  setBrandName('');
                  setBrandOrigin('');
                  setBrandModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Brand
              </button>
            }
            columns={[
              { key: 'name', header: 'Brand Name', render: (b) => <span className="font-semibold text-slate-900">{b.name}</span> },
              { key: 'status', header: 'Status', render: () => <span className="text-xs font-semibold text-emerald-700">Active</span> },
            ]}
          />
          <FormModal
            open={brandModalOpen}
            title="Add Brand"
            onClose={() => setBrandModalOpen(false)}
            onSubmit={(e) => {
              e.preventDefault();
              submitGeneric(
                '/api/erp/catalog/brands',
                { name: brandName, originCountry: brandOrigin },
                `Brand "${brandName}" added.`,
                () => setBrandModalOpen(false)
              );
            }}
            submitLabel="Save Brand"
            submitting={busy}
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Brand Name *</label>
                <input type="text" required value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="e.g. Samsung" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Origin Country (Optional)</label>
                <input type="text" value={brandOrigin} onChange={(e) => setBrandOrigin(e.target.value)} placeholder="e.g. South Korea" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
            </div>
          </FormModal>
        </>
      )}

      {/* 4. UNITS */}
      {activePath === '/admin/units' && (
        <>
          <DataTable
            rows={filteredUnits}
            getRowKey={(u) => u.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search units..."
            toolbarRight={
              <button
                type="button"
                onClick={() => {
                  setUnitName('');
                  setUnitShort('');
                  setUnitDecimal(false);
                  setUnitModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Unit
              </button>
            }
            columns={[
              { key: 'name', header: 'Unit Name', render: (u) => <span className="font-semibold text-slate-900">{u.name}</span> },
              { key: 'code', header: 'Short Code', render: (u) => <span className="font-mono text-xs text-slate-600">{u.shortCode}</span> },
              { key: 'status', header: 'Status', render: () => <span className="text-xs font-semibold text-emerald-700">Active</span> },
            ]}
          />
          <FormModal
            open={unitModalOpen}
            title="Add Measurement Unit"
            onClose={() => setUnitModalOpen(false)}
            onSubmit={(e) => {
              e.preventDefault();
              submitGeneric(
                '/api/erp/catalog/units',
                { name: unitName, shortName: unitShort, allowDecimal: unitDecimal },
                `Unit "${unitName}" added.`,
                () => setUnitModalOpen(false)
              );
            }}
            submitLabel="Save Unit"
            submitting={busy}
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Name *</label>
                <input type="text" required value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder="e.g. Carton" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Short Code *</label>
                <input type="text" required value={unitShort} onChange={(e) => setUnitShort(e.target.value)} placeholder="e.g. ctn" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={unitDecimal} onChange={(e) => setUnitDecimal(e.target.checked)} />
                Allow decimal quantities (e.g. 1.5 kg)
              </label>
            </div>
          </FormModal>
        </>
      )}

      {/* 5. SIZES */}
      {activePath === '/admin/sizes' && (
        <>
          <DataTable
            rows={filteredSizes}
            getRowKey={(s) => s.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search sizes..."
            toolbarRight={
              <button
                type="button"
                onClick={() => {
                  setSizeName('');
                  setSizeCode('');
                  setSizeModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Size
              </button>
            }
            columns={[
              { key: 'name', header: 'Size Name', render: (s) => <span className="font-semibold text-slate-900">{s.name}</span> },
              { key: 'code', header: 'Short Code', render: (s) => <span className="font-mono text-xs text-slate-600">{s.shortCode}</span> },
            ]}
          />
          <FormModal
            open={sizeModalOpen}
            title="Add Size"
            onClose={() => setSizeModalOpen(false)}
            onSubmit={(e) => {
              e.preventDefault();
              submitGeneric('/api/erp/catalog/sizes', { name: sizeName, code: sizeCode }, `Size "${sizeName}" added.`, () => setSizeModalOpen(false));
            }}
            submitLabel="Save Size"
            submitting={busy}
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Size Name *</label>
                <input type="text" required value={sizeName} onChange={(e) => setSizeName(e.target.value)} placeholder="e.g. 512 GB or XL" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Short Code *</label>
                <input type="text" required value={sizeCode} onChange={(e) => setSizeCode(e.target.value)} placeholder="e.g. 512G" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
          </FormModal>
        </>
      )}

      {/* 6. COLORS */}
      {activePath === '/admin/colors' && (
        <>
          <DataTable
            rows={filteredColors}
            getRowKey={(c) => c.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search colors..."
            toolbarRight={
              <button
                type="button"
                onClick={() => {
                  setColorName('');
                  setColorHex('#0f766e');
                  setColorModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Color
              </button>
            }
            columns={[
              {
                key: 'swatch',
                header: 'Color',
                render: (c) => (
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 h-5 rounded border border-slate-300 shrink-0" style={{ backgroundColor: c.hexCode }} />
                    <span className="font-semibold text-slate-900">{c.name}</span>
                  </div>
                ),
              },
              { key: 'hex', header: 'Hex Code', render: (c) => <span className="font-mono text-xs text-slate-600">{c.hexCode}</span> },
            ]}
          />
          <FormModal
            open={colorModalOpen}
            title="Add Color"
            onClose={() => setColorModalOpen(false)}
            onSubmit={(e) => {
              e.preventDefault();
              submitGeneric('/api/erp/catalog/colors', { name: colorName, hexCode: colorHex }, `Color "${colorName}" added.`, () => setColorModalOpen(false));
            }}
            submitLabel="Save Color"
            submitting={busy}
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Color Name *</label>
                <input type="text" required value={colorName} onChange={(e) => setColorName(e.target.value)} placeholder="e.g. Ocean Blue" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Swatch Hex</label>
                <div className="flex items-center gap-3">
                  <input type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} className="w-12 h-9 border border-slate-300 rounded" />
                  <input type="text" value={colorHex} onChange={(e) => setColorHex(e.target.value)} className="flex-1 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
                </div>
              </div>
            </div>
          </FormModal>
        </>
      )}

      {/* 7. ATTRIBUTES */}
      {activePath === '/admin/attributes' && (
        <>
          <DataTable
            rows={filteredAttrs}
            getRowKey={(a) => a.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search attributes..."
            toolbarRight={
              <button
                type="button"
                onClick={() => {
                  setAttrName('');
                  setAttrValues('');
                  setAttrModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Attribute
              </button>
            }
            columns={[
              { key: 'name', header: 'Attribute Name', render: (a) => <span className="font-semibold text-slate-900">{a.name}</span> },
              { key: 'values', header: 'Values', render: (a) => <span className="text-xs text-slate-600">{a.values.join(' · ')}</span> },
            ]}
          />
          <FormModal
            open={attrModalOpen}
            title="Add Product Attribute"
            onClose={() => setAttrModalOpen(false)}
            onSubmit={(e) => {
              e.preventDefault();
              submitGeneric('/api/erp/catalog/attributes', { name: attrName, values: attrValues }, `Attribute "${attrName}" added.`, () => setAttrModalOpen(false));
            }}
            submitLabel="Save Attribute"
            submitting={busy}
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Attribute Name *</label>
                <input type="text" required value={attrName} onChange={(e) => setAttrName(e.target.value)} placeholder="e.g. Connector" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Comma-Separated Values *</label>
                <input type="text" required value={attrValues} onChange={(e) => setAttrValues(e.target.value)} placeholder="USB-C, Lightning, Micro-USB" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
            </div>
          </FormModal>
        </>
      )}

      {/* 8. SERIAL / IMEI & WARRANTY */}
      {activePath === '/admin/serial-warranty' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitGeneric(
                '/api/erp/catalog/serials',
                { productId: serialProdId, serialOrImei: serialCode, warrantyMonths: Number(warrantyMonths) || 12 },
                `Serial/IMEI "${serialCode}" registered.`,
                () => setSerialCode('')
              );
            }}
            className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Product</label>
              <select value={serialProdId} onChange={(e) => setSerialProdId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Serial / IMEI Number</label>
              <input type="text" value={serialCode} onChange={(e) => setSerialCode(e.target.value)} placeholder="e.g. IMEI-864209112233" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Warranty (Months)</label>
              <input type="number" value={warrantyMonths} onChange={(e) => setWarrantyMonths(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
            </div>
            <button type="submit" disabled={busy} className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> Register Serial
            </button>
          </form>

          <DataTable
            rows={filteredSerials}
            getRowKey={(s) => s.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search Serial / IMEI or product..."
            toolbarLeft={<span className="text-xs font-bold text-slate-700">Registered Serial / IMEI &amp; Warranty Tracker</span>}
            columns={[
              { key: 'serial', header: 'Serial / IMEI', render: (s) => <span className="font-mono text-xs font-semibold text-slate-900">{s.serialOrImei}</span> },
              { key: 'product', header: 'Product', render: (s) => <span className="text-slate-800">{s.productName}</span> },
              { key: 'warranty', header: 'Warranty', render: (s) => <span className="text-xs text-slate-600">{s.warrantyMonths} months</span> },
              {
                key: 'customer',
                header: 'Customer / Expiry',
                render: (s) => (
                  <span className="text-xs text-slate-600">
                    {s.customerName || 'In Warehouse'} {s.warrantyExpiryDate ? `· Exp: ${s.warrantyExpiryDate}` : ''}
                  </span>
                ),
              },
              { key: 'status', header: 'Status', render: (s) => <span className="text-xs font-semibold uppercase text-teal-700">{s.status.replace('_', ' ')}</span> },
              {
                key: 'update',
                header: 'Update',
                align: 'right',
                render: (s) => (
                  <div className="space-x-2">
                    {s.status === 'in_stock' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/erp/catalog/serials/${s.id}`, {
                            method: 'PATCH',
                            body: { status: 'sold', customerName: 'Counter Buyer' },
                          });
                          await onRefresh();
                          onToast(`Marked ${s.serialOrImei} as Sold with active warranty.`);
                        }}
                        className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        Mark Sold
                      </button>
                    )}
                    {s.status === 'sold' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/erp/catalog/serials/${s.id}`, {
                            method: 'PATCH',
                            body: { status: 'warranty_claim' },
                          });
                          await onRefresh();
                          onToast(`Logged warranty claim for ${s.serialOrImei}.`);
                        }}
                        className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
                      >
                        Warranty Claim
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* 9. BARCODE PRINT */}
      {activePath === '/admin/barcode-print' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Select Product</label>
                <select value={barcodeProductId} onChange={(e) => setBarcodeProductId(e.target.value)} className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white min-w-64">
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.barcode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Label Copies</label>
                <input type="number" min={1} max={24} value={barcodeCopies} onChange={(e) => setBarcodeCopies(e.target.value)} className="w-24 px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg cursor-pointer">
              <Printer className="w-4 h-4" /> Print Barcode Sheet
            </button>
          </div>

          {(() => {
            const prod = data.products.find((p) => p.id === barcodeProductId);
            if (!prod) return null;
            const count = Math.min(24, Math.max(1, Number(barcodeCopies) || 6));
            return (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
                {Array.from({ length: count }).map((_, idx) => (
                  <div key={idx} className="border border-dashed border-slate-300 rounded-lg p-3 text-center bg-white">
                    <div className="text-[11px] font-bold text-slate-900 truncate">{prod.name}</div>
                    <div className="my-2 flex justify-center gap-[2px] h-10 items-stretch">
                      {prod.barcode.split('').map((ch, i) => (
                        <div key={i} className="bg-slate-900" style={{ width: (Number(ch) % 2 === 0 ? 2 : 1) + 'px' }} />
                      ))}
                    </div>
                    <div className="text-[10px] font-mono text-slate-600">
                      {prod.barcode} · {prod.sku}
                    </div>
                    <div className="text-xs font-bold font-mono text-slate-900 mt-0.5">{fmt(prod.sellingPrice)}</div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* 10. STOCK ADJUSTMENTS */}
      {activePath === '/admin/stock-adjustments' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitGeneric(
                '/api/erp/products/adjustment',
                { productId: adjProductId, type: adjType, qtyDelta: Number(adjQty), note: adjNote || `Stock ${adjType}` },
                'Stock adjustment posted with accounting journal.',
                () => {
                  setAdjQty('1');
                  setAdjNote('');
                }
              );
            }}
            className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Product</label>
              <select value={adjProductId} onChange={(e) => setAdjProductId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Qty: {p.stockQty})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Adjustment Type</label>
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'damage' | 'wastage' | 'adjustment')} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                <option value="damage">Damage (-)</option>
                <option value="wastage">Wastage (-)</option>
                <option value="adjustment">Count Adjustment (+/-)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Quantity</label>
              <input type="number" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Reason / Note</label>
              <input type="text" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder="Damaged packaging" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <button type="submit" disabled={busy} className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold rounded-lg cursor-pointer">
              Post Adjustment
            </button>
          </form>

          <DataTable
            rows={filteredMovements}
            getRowKey={(m) => m.id}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search movements by reference or product..."
            toolbarLeft={<span className="text-xs font-bold text-slate-700">Recent Stock Movements</span>}
            columns={[
              { key: 'ref', header: 'Reference', render: (m) => <span className="font-mono text-xs text-slate-600">{m.referenceNo}</span> },
              { key: 'prod', header: 'Product', render: (m) => <span className="font-medium text-slate-900">{m.productName}</span> },
              { key: 'type', header: 'Type', render: (m) => <span className="text-xs uppercase text-slate-600">{m.type}</span> },
              {
                key: 'qty',
                header: 'Qty Change',
                align: 'right',
                render: (m) => (
                  <span className={`font-mono font-bold ${m.qtyDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {m.qtyDelta >= 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                  </span>
                ),
              },
              { key: 'note', header: 'Note', render: (m) => <span className="text-xs text-slate-500">{m.note}</span> },
            ]}
          />
        </div>
      )}
    </div>
  );
};
