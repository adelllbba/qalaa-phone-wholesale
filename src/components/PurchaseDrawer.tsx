import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { PackagePlus, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Product, type Supplier } from '../db/dexie';
import { createPurchase, createSupplier, errMsg, round2 } from '../db/ops';
import { formatDZD, formatNumber } from '../utils/format';
import { SensitiveAmount } from './SensitiveAmount';
import { ProductDrawer } from './ProductDrawer';
import { Field, SlideOver, useEscape, inputCls } from './ui';
import { cn } from '../utils/cn';

interface PurchaseDrawerProps {
  open: boolean;
  onClose: () => void;
  suppliers: Supplier[];
  /** مورد مُحدد مسبقًا (فتح من بطاقة المورد) */
  presetSupplierId?: string | null;
}

interface Line {
  key: number;
  product: Product;
  qty: string; // بالوحدة المختارة
  unit: 'piece' | 'carton';
  cost: string; // تكلفة القطعة
}

const num = (s: string): number => Number(s.replace(',', '.')) || 0;

/** فاتورة شراء — تزويد المخزون بمعاملة ذرية واحدة */
export function PurchaseDrawer({ open, onClose, suppliers, presetSupplierId }: PurchaseDrawerProps) {
  const [supplierId, setSupplierId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [paid, setPaid] = useState('0');
  const [busy, setBusy] = useState(false);
  const lineCounter = useRef(0);
  // المرونة: إنشاء منتج أو مورد جديد من داخل الدرج دون خروج
  const [productDrawerOpen, setProductDrawerOpen] = useState(false);
  const [quickSupplier, setQuickSupplier] = useState(false);
  const [qsName, setQsName] = useState('');
  const [qsPhone, setQsPhone] = useState('');

  const activeSuppliers = suppliers.filter((s) => s.sync_status !== 'deleted');
  const allProducts = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);
  const pickable = allProducts.filter((p) => p.sync_status !== 'deleted');

  useEscape(() => setPickerOpen(false), pickerOpen);

  const addQuickSupplier = async () => {
    setBusy(true);
    try {
      const s = await createSupplier({ name: qsName, phone: qsPhone, notes: '' });
      toast.success(`أُضيف المورد «${s.name}»`);
      setSupplierId(s.id);
      setQuickSupplier(false);
      setQsName('');
      setQsPhone('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setSupplierId(presetSupplierId ?? '');
    setLines([]);
    setPickerQuery('');
    setPickerOpen(false);
    setPaid('0');
  }, [open, presetSupplierId]);

  const q = pickerQuery.trim().toLowerCase();
  const pickerResults = q
    ? pickable
        .filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(q) && !lines.some((l) => l.product.id === p.id))
        .slice(0, 6)
    : [];

  const addLine = (p: Product) => {
    lineCounter.current += 1;
    setLines((ls) => [
      ...ls,
      {
        key: lineCounter.current,
        product: p,
        qty: '1',
        unit: p.units_per_carton > 1 ? 'carton' : 'piece',
        cost: String(p.cost_price > 0 ? p.cost_price : ''),
      },
    ]);
    setPickerQuery('');
    setPickerOpen(false);
  };

  const setLine = (key: number, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: number) => setLines((ls) => ls.filter((l) => l.key !== key));

  const linePieces = (l: Line): number => {
    const n = Math.trunc(num(l.qty));
    if (n <= 0) return 0;
    return l.unit === 'carton' ? n * Math.max(1, l.product.units_per_carton) : n;
  };

  const total = round2(lines.reduce((a, l) => a + linePieces(l) * num(l.cost), 0));
  const paidN = num(paid);
  const remaining = round2(Math.max(0, total - paidN));
  const overpay = paidN > total && total > 0;

  const save = async () => {
    if (!supplierId) {
      toast.error('اختر المورد أولًا');
      return;
    }
    if (lines.length === 0) {
      toast.error('أضف منتجًا واحدًا على الأقل');
      return;
    }
    setBusy(true);
    try {
      const result = await createPurchase({
        supplier_id: supplierId,
        lines: lines.map((l) => ({
          product_id: l.product.id,
          qty_pieces: linePieces(l),
          unit_cost: num(l.cost),
          qty_cartons: l.unit === 'carton' ? Math.trunc(num(l.qty)) : undefined,
        })),
        paid_amount: paidN,
      });
      toast.success(
        `سُجّلت فاتورة الشراء — ${formatNumber(result.piecesAdded)} قطعة، الباقي ${formatDZD(result.remaining)}`,
      );
      if (result.priceWarnings.length > 0) {
        toast.warning(
          `تكلفة الشراء الجديدة تجاوزت أقل سعر مسموح لـ: ${result.priceWarnings.join('، ')}`,
        );
      }
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SlideOver
        open={open}
        onClose={onClose}
        wide
        guardClose={() => productDrawerOpen}
        title="فاتورة شراء — تزويد المخزون"
        subtitle="تُحفظ ذريًا: الفاتورة + المخزون + التكلفة + رصيد المورد"
      >
      <div className="space-y-4">
        <Field label="المورد *">
          <div className="flex gap-2">
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className={cn(inputCls, 'appearance-none flex-1')}
            >
              <option value="">اختر المورد…</option>
              {activeSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setQuickSupplier((v) => !v)}
              title="إضافة مورد جديد سريعًا"
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-fg',
                quickSupplier && 'border-primary/60 text-primary',
              )}
            >
              <UserPlus className="h-4 w-4" />
            </button>
          </div>
          {quickSupplier && (
            <div className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-2 rounded-md border border-dashed border-primary/40 bg-bg p-2">
              <input
                value={qsName}
                onChange={(e) => setQsName(e.target.value)}
                placeholder="اسم المورد *"
                className={cn(inputCls, 'h-8')}
              />
              <input
                value={qsPhone}
                onChange={(e) => setQsPhone(e.target.value)}
                dir="ltr"
                placeholder="05xxxxxxxx"
                className={cn(inputCls, 'num h-8 text-end')}
              />
              <button
                type="button"
                onClick={() => void addQuickSupplier()}
                disabled={busy || !qsName.trim()}
                className="flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-[12px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <UserPlus className="h-3.5 w-3.5" /> إضافة
              </button>
            </div>
          )}
        </Field>

        {/* اختيار المنتجات — مع إنشاء منتج جديد من داخل الدرج */}
        <div className="relative">
          <div className="relative flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                value={pickerQuery}
                onChange={(e) => {
                  setPickerQuery(e.target.value);
                  setPickerOpen(true);
                }}
                onFocus={() => setPickerOpen(true)}
                placeholder="ابحث عن منتج لإضافته للفاتورة…"
                className="h-9 w-full rounded-md border border-line bg-bg ps-9 pe-3 text-sm outline-none transition-colors placeholder:text-muted focus:border-primary/60"
              />
            </div>
            <button
              type="button"
              onClick={() => setProductDrawerOpen(true)}
              title="إنشاء منتج جديد وربطه بالفاتورة"
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-dashed border-primary/40 bg-primary/5 px-2.5 text-[12px] font-bold text-primary transition-colors hover:bg-primary/10"
            >
              <PackagePlus className="h-4 w-4" /> منتج جديد
            </button>
          </div>
          {pickerOpen && pickerQuery.trim() && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setPickerOpen(false)} />
              <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-line bg-surface shadow-xl">
                {pickerResults.length === 0 ? (
                  <p className="px-3 py-3 text-center text-xs text-muted">لا منتجات مطابقة</p>
                ) : (
                  pickerResults.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addLine(p)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-[13px] transition-colors hover:bg-elevated"
                    >
                      <span className="min-w-0 truncate">
                        {p.name}
                        {p.sku && <span className="num ms-1.5 text-[11px] text-muted">{p.sku}</span>}
                      </span>
                      <Plus className="h-3.5 w-3.5 shrink-0 text-primary" />
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        {/* أسطر الفاتورة */}
        {lines.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line py-6 text-center text-xs text-muted">
            لا أسطر بعد — ابحث عن منتج فوق وأضفه
          </p>
        ) : (
          <div className="space-y-2">
            {lines.map((l) => {
              const pieces = linePieces(l);
              const lineTotal = round2(pieces * num(l.cost));
              return (
                <div key={l.key} className="rounded-lg border border-line bg-bg p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[13px] font-semibold">{l.product.name}</span>
                    <button
                      type="button"
                      onClick={() => removeLine(l.key)}
                      aria-label={`حذف ${l.product.name} من الفاتورة`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-debt"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 grid grid-cols-[auto_1fr_1fr_auto] items-end gap-2">
                    <div className="grid grid-cols-2 gap-0.5 rounded-md border border-line p-0.5">
                      {(
                        [
                          ['piece', 'قطعة'],
                          ['carton', 'كرطونة'],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setLine(l.key, { unit: k })}
                          className={cn(
                            'rounded px-1.5 py-1 text-[10px] font-medium transition-colors',
                            l.unit === k ? 'bg-primary/15 text-primary' : 'text-muted hover:text-fg',
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <Field label={l.unit === 'carton' ? `كرطونة (×${l.product.units_per_carton})` : 'كمية'}>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={l.qty}
                        onChange={(e) => setLine(l.key, { qty: e.target.value })}
                        className={cn(inputCls, 'num h-8')}
                        dir="ltr"
                      />
                    </Field>
                    <Field label="تكلفة القطعة">
                      <input
                        type="number"
                        min={0}
                        value={l.cost}
                        onChange={(e) => setLine(l.key, { cost: e.target.value })}
                        className={cn(inputCls, 'num h-8')}
                        dir="ltr"
                      />
                    </Field>
                    <div className="pb-0.5 text-end">
                      <span className="block text-[10px] text-muted">السطر</span>
                      <SensitiveAmount value={lineTotal} className="text-[12px] font-bold" />
                    </div>
                  </div>
                  {l.unit === 'carton' && (
                    <p className="num mt-1 text-[10px] text-muted">
                      = {formatNumber(pieces)} قطعة
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* الحساب */}
        {lines.length > 0 && (
          <div className="rounded-lg border border-line bg-bg p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted">إجمالي الفاتورة</span>
              <SensitiveAmount value={total} className="text-base font-bold" />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field label="المدفوع الآن">
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    value={paid}
                    onChange={(e) => setPaid(e.target.value)}
                    className={cn(inputCls, 'num')}
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => setPaid(String(total))}
                    className="absolute end-1 top-1/2 -translate-y-1/2 rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-primary transition-colors hover:bg-primary/10"
                  >
                    دفع كامل
                  </button>
                </div>
              </Field>
              <Field label="الباقي علىنا للمورد">
                <div className="flex h-9 items-center">
                  <SensitiveAmount
                    value={remaining}
                    className={cn('text-sm font-bold', remaining > 0 && 'text-debt')}
                  />
                </div>
              </Field>
            </div>
            {overpay && (
              <p className="mt-2 rounded-md bg-debt/10 px-2.5 py-1.5 text-[11px] font-medium text-debt">
                المدفوع يتجاوز الإجمالي — سجّل الفائض كدفعة مستقلة بعد الفاتورة
              </p>
            )}
          </div>
        )}

        <div className="relative z-40 flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy || lines.length === 0 || !supplierId || overpay}
            className="flex h-10 flex-1 items-center justify-center rounded-md bg-primary text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            حفظ الفاتورة وتزويد المخزون
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex h-10 items-center rounded-md border border-line px-4 text-sm text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            إلغاء
          </button>
        </div>
      </div>
      </SlideOver>

      {/* درج منتج متداخل — إنشاء منتج جديد وربطه بالفاتورة دون خروج */}
      <ProductDrawer
        open={productDrawerOpen}
        onClose={() => setProductDrawerOpen(false)}
        product={null}
        suppliers={suppliers}
        onCreated={(p) => addLine(p)}
      />
    </>
  );
}
