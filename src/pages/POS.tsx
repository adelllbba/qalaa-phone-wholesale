import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Banknote, Minus, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Client, type Product, type Sale } from '../db/dexie';
import { createSale, errMsg, round2, type SaleLineInput } from '../db/ops';
import { formatDZD, formatNumber } from '../utils/format';
import { SensitiveAmount } from '../components/SensitiveAmount';
import { ClientDrawer } from '../components/ClientDrawer';
import { SaleSuccessModal } from '../components/SaleSuccessModal';
import { useAuthStore } from '../stores/auth';
import { cn } from '../utils/cn';

interface CartLine {
  key: number;
  /** منتج من الكتالوج — غائب = سطر يدوي (صنف حرة بلا مخزون) */
  product?: Product;
  adhocName?: string;
  qty: string; // بالوحدة المختارة
  unit: 'piece' | 'carton';
  price: string; // سعر القطعة المتفاوض عليه
}

const num = (s: string): number => Number(s.replace(',', '.')) || 0;

/**
 * نقطة بيع الجملة الذكية — لوحان على سطح المكتب، تبويبات على الهاتف.
 * بحث فوري، تفاوض سعر لحظي مع مؤشر الربح، سقف دين للعميل، وCtrl+Enter للحفظ.
 */
export function POSPage() {
  const products = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);
  const clients = useLiveQuery(() => db.clients.toArray(), [], [] as Client[]);

  const role = useAuthStore((s) => s.role);
  const user = useAuthStore((s) => s.user);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [clientId, setClientId] = useState<string>('');
  const [discount, setDiscount] = useState('0');
  const [paid, setPaid] = useState('0');
  const [allowOverLimit, setAllowOverLimit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [addClientOpen, setAddClientOpen] = useState(false);
  const [success, setSuccess] = useState<{ sale: Sale; client: Client | null; newDebt: number; warnings: string[] } | null>(null);
  const lineCounter = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const activeProducts = products.filter((p) => p.sync_status !== 'deleted');
  const activeClients = clients.filter((c) => c.sync_status !== 'deleted');
  const selectedClient = activeClients.find((c) => c.id === clientId) ?? null;

  const q = search.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return activeProducts.slice(0, 24);
    return activeProducts
      .filter((p) => `${p.name} ${p.sku} ${Object.values(p.specs ?? {}).join(' ')}`.toLowerCase().includes(q))
      .slice(0, 24);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, activeProducts]);

  const cartLines = cart.map((l) => {
    const n = Math.trunc(num(l.qty));
    const upc = Math.max(1, l.product?.units_per_carton ?? 1);
    const pieces = l.unit === 'carton' ? n * upc : n;
    const price = num(l.price);
    return { line: l, pieces, price, lineTotal: round2(pieces * price) };
  });

  const subtotal = round2(cartLines.reduce((a, l) => a + l.lineTotal, 0));
  const discountN = Math.min(Math.max(0, num(discount)), subtotal);
  const total = round2(subtotal - discountN);
  const paidN = num(paid);
  const remaining = round2(Math.max(0, total - paidN));
  // صافي ربح الفاتورة — الأسطر اليدوية مستثناة (تكلفتها مجهولة، قرار المستشار)
  // والخصم يُخصم من الربح المعروض بمطابقة معادلة الحفظ في ops.ts (تدقيق مستقل)
  const totalProfit = round2(
    cartLines.reduce(
      (a, l) =>
        l.line.product ? a + (l.price - l.line.product.cost_price) * l.pieces : a,
      0,
    ) - discountN,
  );
  const projectedDebt = selectedClient ? round2(selectedClient.total_debt + remaining) : 0;
  const overLimit = Boolean(
    selectedClient &&
      remaining > 0 &&
      selectedClient.credit_limit > 0 &&
      projectedDebt > selectedClient.credit_limit,
  );
  const creditBlocked = overLimit && (role !== 'admin' || !allowOverLimit);
  const canSave = cart.length > 0 && total > 0 && paidN >= 0 && paidN <= total && !creditBlocked;

  const addToCart = (p: Product) => {
    lineCounter.current += 1;
    const existing = cart.find((l) => l.product?.id === p.id);
    if (existing) {
      setCart((ls) =>
        ls.map((l) => (l.product?.id === p.id ? { ...l, qty: String(Math.trunc(num(l.qty)) + 1) } : l)),
      );
      return;
    }
    setCart((ls) => [
      ...ls,
      {
        key: lineCounter.current++,
        product: p,
        qty: '1',
        unit: p.units_per_carton > 1 ? 'carton' : 'piece',
        price: String(p.wholesale_price > 0 ? p.wholesale_price : ''),
      },
    ]);
  };

  /** سطر يدوي — بيع أي صنف غير مسجل في الكتالوج، بلا خصم مخزون */
  const addAdhocLine = () => {
    lineCounter.current += 1;
    setCart((ls) => [
      ...ls,
      { key: lineCounter.current++, adhocName: '', qty: '1', unit: 'piece', price: '' },
    ]);
  };

  const setLine = (key: number, patch: Partial<CartLine>) => {
    setCart((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: number) => setCart((ls) => ls.filter((l) => l.key !== key));

  const save = async () => {
    if (!canSave) return;
    // السطر اليدوي يحتاج اسمًا — فحص مبكر برسالة واضحة
    const missingName = cartLines.find(
      (l) => !l.line.product && !(l.line.adhocName ?? '').trim(),
    );
    if (missingName) {
      toast.error('أدخل اسم الصنف اليدوي في السطر المطلوب');
      return;
    }
    setSaving(true);
    try {
      const result = await createSale({
        client_id: clientId || null,
        walk_in_name: clientId ? undefined : walkInName,
        lines: cartLines.map<SaleLineInput>((l) =>
          l.line.product
            ? {
                product_id: l.line.product.id,
                qty_pieces: l.pieces,
                unit_price: l.price,
                unit: l.line.unit,
                qty_cartons: l.line.unit === 'carton' ? Math.trunc(num(l.line.qty)) : undefined,
              }
            : {
                name: (l.line.adhocName ?? '').trim(),
                qty_pieces: l.pieces,
                unit_price: l.price,
              },
        ),
        discount: discountN,
        paid_amount: paidN,
        allowOverLimit: role === 'admin' && allowOverLimit,
        actor: user ? { id: user.id, role } : undefined,
      });
      const newDebt = selectedClient ? round2(selectedClient.total_debt + result.sale.remaining_amount) : 0;
      setSuccess({ sale: result.sale, client: selectedClient, newDebt, warnings: result.warnings });
      // تفريغ الفاتورة لعملية البيع الموالية
      setCart([]);
      setDiscount('0');
      setPaid('0');
      setClientId('');
      setAllowOverLimit(false);
      searchRef.current?.focus();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  // اختصار Ctrl+Enter — حفظ الفاتورة دون رفع اليد عن لوحة المفاتيح
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void save();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSave, cart, clientId, discount, paid]);

  // عميل نقدي = نقدًا كاملًا تلقائيًا (حصن الكاش الأشباح — المجلس)
  useEffect(() => {
    if (!clientId && cart.length > 0) setPaid(String(total));
  }, [clientId, cart, total]);

  return (
    <div className="grid gap-3 lg:grid-cols-5">
      {/* اللوحة اليمنى: الكتالوج والبحث */}
      <div className="space-y-2 lg:col-span-2">
        <div className="relative">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            ref={searchRef}
            autoFocus
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              // Enter مع مطابقة SKU تامة تضيف المنتج مباشرة
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && q) {
                e.preventDefault();
                const exact = activeProducts.find((p) => p.sku && p.sku.toLowerCase() === q);
                if (exact) {
                  addToCart(exact);
                  setSearch('');
                } else if (results.length === 1) {
                  addToCart(results[0]);
                  setSearch('');
                } else if (results.length === 0) {
                  toast.error(`لا يوجد منتج بالرمز أو الاسم «${search.trim()}»`);
                  setSearch('');
                }
              }
            }}
            placeholder="بحث بالاسم أو الرمز أو المواصفات… (Enter = إضافة رمز تام)"
            className="h-10 w-full rounded-md border border-line bg-surface ps-9 pe-3 text-sm outline-none transition-colors placeholder:text-muted focus:border-primary/60"
          />
        </div>

        <div className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto pe-1 lg:max-h-[calc(100dvh-190px)]">
          {results.map((p) => {
            const low = p.min_stock_alert > 0 && p.stock_qty <= p.min_stock_alert;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => addToCart(p)}
                className="rounded-lg border border-line bg-surface p-2.5 text-start transition-colors hover:border-primary/40 hover:bg-elevated"
              >
                <p className="truncate text-[12px] font-semibold">{p.name}</p>
                <div className="mt-1 flex items-center justify-between">
                  <SensitiveAmount value={p.wholesale_price} className="text-[12px] font-bold text-primary" />
                  <span
                    className={cn(
                      'num rounded px-1 text-[10px]',
                      low ? 'bg-warn/10 font-bold text-warn' : 'text-muted',
                    )}
                  >
                    {formatNumber(p.stock_qty)}ق
                  </span>
                </div>
              </button>
            );
          })}
          {results.length === 0 && (
            <p className="col-span-2 rounded-lg border border-dashed border-line py-8 text-center text-xs text-muted">
              لا منتجات مطابقة
            </p>
          )}
        </div>
      </div>

      {/* اللوحة اليسرى: الفاتورة النشطة */}
      <div className="space-y-3 lg:col-span-3">
        {/* زر السطر اليدوي */}
        <button
          type="button"
          onClick={addAdhocLine}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-primary/40 bg-primary/5 py-2 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/10"
        >
          <Plus className="h-3.5 w-3.5" /> صنف يدوي (بيع صنف غير مسجل — بلا خصم مخزون)
        </button>

        {/* العميل */}
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center gap-2">
            <select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="h-9 flex-1 rounded-md border border-line bg-bg px-3 text-sm outline-none focus:border-primary/60"
            >
              <option value="">عميل نقدي (مباشر)</option>
              {activeClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.shop_name ? `— ${c.shop_name}` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAddClientOpen(true)}
              title="إضافة عميل جديد"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-fg"
            >
              <UserPlus className="h-4 w-4" />
            </button>
          </div>
          {selectedClient && (
            <div className="mt-2 space-y-1.5">
              <div
                className={cn(
                  'flex items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-medium',
                  overLimit ? 'bg-debt/10 text-debt' : 'bg-elevated text-muted',
                )}
              >
                <span className="num">
                  الدين الحالي: <SensitiveAmount value={selectedClient.total_debt} className="text-[11px]" />
                  {selectedClient.credit_limit > 0 && ` · السقف: ${formatDZD(selectedClient.credit_limit)}`}
                </span>
                {remaining > 0 && (
                  <span className="num">
                    الدين بعد هذه الفاتورة: <SensitiveAmount value={projectedDebt} className="text-[11px] font-bold" />
                    {overLimit && ' ⚠ تجاوز السقف'}
                  </span>
                )}
              </div>
              {overLimit && (
                role === 'admin' ? (
                  <label className="flex cursor-pointer items-center gap-2 rounded-md border border-debt/30 bg-debt/5 px-2.5 py-1.5 text-[11px] font-semibold text-debt">
                    <input
                      type="checkbox"
                      checked={allowOverLimit}
                      onChange={(e) => setAllowOverLimit(e.target.checked)}
                      className="accent-debt"
                    />
                    اعتماد المدير: السماح بتجاوز سقف الدين لهذه الفاتورة
                  </label>
                ) : (
                  <p className="rounded-md border border-debt/30 bg-debt/5 px-2.5 py-1.5 text-[11px] font-semibold text-debt">
                    ممنوع: تجاوز سقف الدين غير مسموح للمساعد — ارفع المدفوع أو استعن بالمدير.
                  </p>
                )
              )}
            </div>
          )}
          {!selectedClient && (
            <input
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              placeholder="اسم عميل نقدي (يدوي، اختياري) — يظهر على الوصل والواتساب"
              className="mt-2 h-8 w-full rounded-md border border-line bg-bg px-2.5 text-[12px] outline-none placeholder:text-muted focus:border-primary/60"
            />
          )}
        </div>

        {/* أسطر الفاتورة */}
        <div className="rounded-lg border border-line bg-surface">
          {cart.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted">
              انقر منتجًا من الكتالوج لإضافته — التفاوض على السعر يتم هنا مباشرة.
            </p>
          ) : (
            <div className="divide-y divide-line">
              {cartLines.map((l) => {
                const isAdhoc = !l.line.product;
                const belowMin = !isAdhoc && l.line.product!.min_price > 0 && l.price < l.line.product!.min_price;
                const belowCost = !isAdhoc && l.price < l.line.product!.cost_price;
                const lineProfit = isAdhoc ? null : round2((l.price - l.line.product!.cost_price) * l.pieces);
                return (
                  <div key={l.line.key} className="p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      {isAdhoc ? (
                        <input
                          value={l.line.adhocName ?? ''}
                          onChange={(e) => setLine(l.line.key, { adhocName: e.target.value })}
                          placeholder="اسم الصنف اليدوي *"
                          className="h-8 min-w-0 flex-1 rounded-md border border-dashed border-primary/40 bg-bg px-2 text-[13px] font-semibold outline-none placeholder:text-muted focus:border-primary/60"
                        />
                      ) : (
                        <span className="min-w-0 truncate text-[13px] font-semibold">{l.line.product!.name}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => removeLine(l.line.key)}
                        aria-label="حذف السطر"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-debt"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mt-2 grid grid-cols-[auto_1fr_1fr_auto] items-end gap-2">
                      {!isAdhoc && (
                        <div className="flex flex-col">
                          <div className="grid grid-cols-1 gap-0.5 rounded-md border border-line p-0.5">
                            <button
                              type="button"
                              onClick={() => setLine(l.line.key, { unit: 'piece' })}
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                                l.line.unit === 'piece' ? 'bg-primary/15 text-primary' : 'text-muted hover:text-fg',
                              )}
                            >
                              قطعة
                            </button>
                            <button
                              type="button"
                              onClick={() => setLine(l.line.key, { unit: 'carton' })}
                              disabled={l.line.product!.units_per_carton <= 1}
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors disabled:opacity-30',
                                l.line.unit === 'carton' ? 'bg-primary/15 text-primary' : 'text-muted hover:text-fg',
                              )}
                            >
                              كرطونة ×{l.line.product!.units_per_carton}
                            </button>
                          </div>
                          <div className="mt-1 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setLine(l.line.key, { qty: String(Math.max(1, Math.trunc(num(l.line.qty)) - 1)) })}
                              className="flex h-5 w-5 items-center justify-center rounded border border-line text-muted hover:bg-elevated"
                              aria-label="نقص"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setLine(l.line.key, { qty: String(Math.trunc(num(l.line.qty)) + 1) })}
                              className="flex h-5 w-5 items-center justify-center rounded border border-line text-muted hover:bg-elevated"
                              aria-label="زيادة"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      <label className="block">
                        <span className="mb-1 block text-[10px] text-muted">
                          {!isAdhoc && l.line.unit === 'carton' ? 'كرطونات' : 'الكمية'}
                        </span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={l.line.qty}
                          onChange={(e) => setLine(l.line.key, { qty: e.target.value })}
                          className="num h-8 w-full rounded-md border border-line bg-bg px-2 text-sm outline-none focus:border-primary/60"
                          dir="ltr"
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] text-muted">سعر القطعة (تفاوض)</span>
                        <input
                          type="number"
                          min={0}
                          value={l.line.price}
                          onChange={(e) => setLine(l.line.key, { price: e.target.value })}
                          className={cn(
                            'num h-8 w-full rounded-md border bg-bg px-2 text-sm outline-none',
                            belowCost ? 'border-debt/60' : belowMin ? 'border-warn/60' : 'border-line',
                          )}
                          dir="ltr"
                        />
                      </label>

                      <div className="pb-0.5 text-end">
                        <span className="block text-[10px] text-muted">السطر</span>
                        <span className="num text-[12px] font-bold">{formatDZD(l.lineTotal)}</span>
                        {lineProfit !== null && (
                          <SensitiveAmount
                            value={lineProfit}
                            className={cn(
                              'block text-[10px]',
                              lineProfit > 0 ? 'text-profit' : lineProfit < 0 ? 'text-debt' : 'text-muted',
                            )}
                          />
                        )}
                        {isAdhoc && <span className="block text-[9px] text-muted">يدوي</span>}
                      </div>
                    </div>

                    {!isAdhoc && (belowMin || belowCost) && (
                      <p className={cn('mt-1.5 rounded px-2 py-1 text-[10px] font-bold', belowCost ? 'bg-debt/10 text-debt' : 'bg-warn/10 text-warn')}>
                        {belowCost ? '⚠ بيع بأقل من التكلفة!' : `⚠ أقل من الحد الأدنى (${formatDZD(l.line.product!.min_price)})`}
                      </p>
                    )}
                    {isAdhoc && (
                      <p className="mt-1 text-[9px] text-muted">سطر حر — لا يُخصم من المخزون ولا يدخل صافي الربح</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* الحساب النهائي */}
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-muted">المجموع الفرعي</span>
            <span className="num font-semibold">{formatDZD(subtotal)}</span>
          </div>
          <div className="mt-2 grid grid-cols-3 items-end gap-2">
            <label className="block">
              <span className="mb-1 block text-[10px] text-muted">الخصم (د.ج)</span>
              <input
                type="number"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="num h-9 w-full rounded-md border border-line bg-bg px-2 text-sm outline-none focus:border-primary/60"
                dir="ltr"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] text-muted">المدفوع</span>
              <input
                type="number"
                min={0}
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
                className="num h-9 w-full rounded-md border border-line bg-bg px-2 text-sm outline-none focus:border-primary/60"
                dir="ltr"
              />
            </label>
            <div>
              <span className="mb-1 block text-[10px] text-muted">الباقي (دين)</span>
              <SensitiveAmount
                value={remaining}
                className={cn('text-[13px] font-bold', remaining > 0 && 'text-debt')}
              />
            </div>
          </div>
          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              onClick={() => setPaid(String(total))}
              disabled={cart.length === 0}
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded bg-profit/10 text-[11px] font-bold text-profit transition-colors hover:bg-profit/20 disabled:opacity-40"
            >
              <Banknote className="h-3 w-3" /> دفع كامل
            </button>
            <button
              type="button"
              onClick={() => setPaid('0')}
              disabled={cart.length === 0 || !selectedClient}
              title={selectedClient ? 'بيع آجل بالكامل على دين العميل' : 'متاح للعميل المسجل فقط'}
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded bg-warn/10 text-[11px] font-bold text-warn transition-colors hover:bg-warn/20 disabled:opacity-40"
            >
              آجل (دين كامل)
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
            <div>
              <span className="block text-[10px] text-muted">الإجمالي</span>
              <span className="num text-xl font-bold">{formatDZD(total)}</span>
            </div>
            <div className="text-end">
              <span className="block text-[10px] text-muted">صافي ربح الفاتورة</span>
              <SensitiveAmount
                value={totalProfit}
                className={cn(
                  'text-sm font-bold',
                  totalProfit > 0 ? 'text-profit' : totalProfit < 0 ? 'text-debt' : 'text-muted',
                )}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || !canSave}
            className="mt-3 flex h-11 w-full items-center justify-center rounded-md bg-primary text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'جارٍ الحفظ…' : 'إتمام وحفظ الفاتورة (Ctrl+Enter)'}
          </button>
        </div>
      </div>

      {/* النوافذ */}
      <ClientDrawer
        open={addClientOpen}
        onClose={() => setAddClientOpen(false)}
        client={null}
      />
      <SaleSuccessModal
        open={success !== null}
        onClose={() => setSuccess(null)}
        sale={success?.sale ?? null}
        client={success?.client ?? null}
        clientNewDebt={success?.newDebt ?? 0}
        warnings={success?.warnings ?? []}
        onNewSale={() => {
          setSuccess(null);
          searchRef.current?.focus();
        }}
      />
    </div>
  );
}
