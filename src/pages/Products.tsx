import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Filter, Package, Pencil, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { db, type Category, type Product, type Supplier } from '../db/dexie';
import { softDeleteProduct } from '../db/ops';
import { formatNumber } from '../utils/format';
import { SensitiveAmount } from '../components/SensitiveAmount';
import { CategoryManager } from '../components/CategoryManager';
import { ConfirmModal } from '../components/ui';
import { ProductDrawer } from '../components/ProductDrawer';
import { QuickStock } from '../components/QuickStock';
import { useUIStore } from '../stores/ui';
import { cn } from '../utils/cn';

type DrawerState = { mode: 'add' } | { mode: 'edit'; product: Product } | null;

function SpecsPreview({ product }: { product: Product }) {
  const entries = Object.entries(product.specs ?? {}).slice(0, 2);
  if (entries.length === 0) return null;
  return (
    <p className="mt-0.5 truncate text-[11px] text-muted">
      {entries.map(([k, v]) => `${k}: ${v}`).join(' · ')}
    </p>
  );
}

function StockInfo({ product }: { product: Product }) {
  const upc = Math.max(1, product.units_per_carton);
  const low = product.min_stock_alert > 0 && product.stock_qty <= product.min_stock_alert;
  const out = product.stock_qty === 0;
  return (
    <div className="flex items-center gap-2">
      <div>
        <p className="num text-[13px] font-semibold">{formatNumber(product.stock_qty)} قطعة</p>
        {upc > 1 && (
          <p className="num text-[11px] text-muted">
            ≈ {formatNumber(Math.floor(product.stock_qty / upc))} كرطونة
            {product.stock_qty % upc > 0 ? ` + ${product.stock_qty % upc}` : ''}
          </p>
        )}
      </div>
      {low && (
        <span
          className={cn(
            'num shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold',
            out ? 'bg-debt/10 text-debt' : 'bg-warn/10 text-warn',
          )}
        >
          {out ? 'نافد' : 'منخفض'}
        </span>
      )}
    </div>
  );
}

export function ProductsPage() {
  const products = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);
  const categories = useLiveQuery(() => db.categories.toArray(), [], [] as Category[]);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], [] as Supplier[]);

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [catManager, setCatManager] = useState(false);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingAction = useUIStore((s) => s.pendingAction);
  const setPendingAction = useUIStore((s) => s.setPendingAction);

  // إجراء لوحة القيادة: فتح درج الإضافة مباشرة عند الوصول
  useEffect(() => {
    if (pendingAction === 'new-product') {
      setDrawer({ mode: 'add' });
      setPendingAction(null);
    }
  }, [pendingAction, setPendingAction]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const supMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const activeCategories = categories.filter((c) => c.sync_status !== 'deleted');

  const isLow = (p: Product) => p.min_stock_alert > 0 && p.stock_qty <= p.min_stock_alert;
  const lowCount = products.filter((p) => p.sync_status !== 'deleted' && isLow(p)).length;

  const filtered = useMemo(() => {
    const q = search.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '').trim().toLowerCase();
    return products
      .filter((p) => p.sync_status !== 'deleted')
      .filter((p) => (lowOnly ? isLow(p) : true))
      .filter((p) => (catFilter === 'all' ? true : p.category_id === catFilter))
      .filter((p) => {
        if (!q) return true;
        const hay = [p.name, p.sku, ...Object.values(p.specs ?? {})].join(' ').toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, search, catFilter, lowOnly]);

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await softDeleteProduct(deleting.id);
      // حذف ناعم — tombstone ينتظر المزامنة
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* الشريط العلوي */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الرمز أو المواصفات…"
            className="h-9 w-full rounded-md border border-line bg-surface ps-9 pe-3 text-sm outline-none transition-colors placeholder:text-muted focus:border-primary/60"
          />
        </div>
        <button
          type="button"
          onClick={() => setCatManager(true)}
          className="flex h-9 items-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
        >
          <Settings2 className="h-4 w-4" /> إدارة الأصناف
        </button>
        <button
          type="button"
          onClick={() => setDrawer({ mode: 'add' })}
          className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> إضافة منتج
        </button>
      </div>

      {/* فلاتر الأصناف + نواقص المخزون */}
      <div className="flex items-center gap-2">
        <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setCatFilter('all')}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
              catFilter === 'all'
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-line text-muted hover:bg-elevated hover:text-fg',
            )}
          >
            الكل
          </button>
          {activeCategories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCatFilter(c.id)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                catFilter === c.id
                  ? 'border-primary/50 bg-primary/10 text-primary'
                  : 'border-line text-muted hover:bg-elevated hover:text-fg',
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setLowOnly((v) => !v)}
          className={cn(
            'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
            lowOnly
              ? 'border-warn/50 bg-warn/10 text-warn'
              : 'border-line text-muted hover:bg-elevated hover:text-fg',
          )}
        >
          <Filter className="h-3.5 w-3.5" />
          نواقص المخزون فقط
          {lowCount > 0 && (
            <span className="num rounded-full bg-warn/15 px-1.5 text-[10px] font-bold">{lowCount}</span>
          )}
        </button>
      </div>

      {/* المحتوى */}
      {products.filter((p) => p.sync_status !== 'deleted').length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-elevated">
            <Package className="h-6 w-6 text-muted" strokeWidth={1.5} />
          </div>
          <h2 className="text-lg font-semibold">لا منتجات بعد</h2>
          <p className="max-w-sm text-sm text-muted">
            ابدأ بإضافة أول منتج إلى الكتالوج — الصنف يُنشأ أثناء الكتابة، والأسعار بالدينار.
          </p>
          <button
            type="button"
            onClick={() => setDrawer({ mode: 'add' })}
            className="mt-1 flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> إضافة منتج
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-surface/50 py-12 text-center text-sm text-muted">
          لا نتائج مطابقة للبحث والفلاتر الحالية.
        </p>
      ) : (
        <>
          {/* جدول سطح المكتب */}
          <div className="hidden overflow-hidden rounded-lg border border-line bg-surface md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-start text-[11px] font-semibold text-muted">
                  <th className="px-4 py-2.5 text-start font-semibold">المنتج</th>
                  <th className="px-3 py-2.5 text-start font-semibold">المخزون</th>
                  <th className="px-3 py-2.5 text-start font-semibold">سعر الشراء</th>
                  <th className="px-3 py-2.5 text-start font-semibold">سعر الجملة</th>
                  <th className="px-3 py-2.5 text-start font-semibold">أقل سعر</th>
                  <th className="px-3 py-2.5 text-start font-semibold">المورد</th>
                  <th className="px-3 py-2.5 text-start font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-elevated/40">
                    <td className="max-w-64 px-4 py-2.5">
                      <p className="truncate font-medium">{p.name}</p>
                      <SpecsPreview product={p} />
                      {p.category_id && catMap.has(p.category_id) && (
                        <span className="mt-1 inline-block rounded border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-muted">
                          {catMap.get(p.category_id)?.name}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <StockInfo product={p} />
                    </td>
                    <td className="px-3 py-2.5">
                      <SensitiveAmount value={p.cost_price} className="text-[13px]" />
                    </td>
                    <td className="px-3 py-2.5">
                      <SensitiveAmount value={p.wholesale_price} className="text-[13px] font-semibold" />
                    </td>
                    <td className="px-3 py-2.5">
                      <SensitiveAmount
                        value={p.min_price}
                        className={cn(
                          'text-[13px]',
                          p.min_price > 0 && p.min_price < p.cost_price && 'text-debt',
                        )}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-[13px] text-muted">
                      {p.supplier_id ? (supMap.get(p.supplier_id)?.name ?? '—') : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDrawer({ mode: 'edit', product: p })}
                          title="تعديل"
                          aria-label={`تعديل ${p.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-fg"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <QuickStock product={p} />
                        <button
                          type="button"
                          onClick={() => setDeleting(p)}
                          title="حذف ناعم"
                          aria-label={`حذف ${p.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-debt"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* كروت الهاتف */}
          <div className="space-y-2 md:hidden">
            {filtered.map((p) => (
              <div key={p.id} className="rounded-lg border border-line bg-surface p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold">{p.name}</p>
                    <SpecsPreview product={p} />
                  </div>
                  {p.category_id && catMap.has(p.category_id) && (
                    <span className="shrink-0 rounded border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-muted">
                      {catMap.get(p.category_id)?.name}
                    </span>
                  )}
                </div>

                <div className="mt-2 flex items-end justify-between gap-2">
                  <StockInfo product={p} />
                  <div className="text-end">
                    <SensitiveAmount value={p.wholesale_price} className="text-[13px] font-bold" />
                    <p className="text-[10px] text-muted">
                      شراء <SensitiveAmount value={p.cost_price} className="text-[10px]" />
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-1.5 border-t border-line pt-2">
                  <button
                    type="button"
                    onClick={() => setDrawer({ mode: 'edit', product: p })}
                    className="flex h-8 flex-1 items-center justify-center gap-1 rounded-md border border-line text-[12px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
                  >
                    <Pencil className="h-3.5 w-3.5" /> تعديل
                  </button>
                  <QuickStock product={p} />
                  <button
                    type="button"
                    onClick={() => setDeleting(p)}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-debt"
                    aria-label={`حذف ${p.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* الطبقات */}
      <ProductDrawer
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        product={drawer?.mode === 'edit' ? drawer.product : null}
        suppliers={suppliers}
      />
      <CategoryManager open={catManager} onClose={() => setCatManager(false)} />
      <ConfirmModal
        open={deleting !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void doDelete()}
        busy={busy}
        title="حذف منتج"
        body={`سيُحذف «${deleting?.name ?? ''}» حذفًا ناعمًا (tombstone) وينتظر المزامنة — لا مسح فعلي. متابعة؟`}
      />
    </div>
  );
}
