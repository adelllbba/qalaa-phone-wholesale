import { useEffect, useState } from 'react';
import { Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { type Product, type Supplier } from '../db/dexie';
import { createProduct, errMsg, round2, updateProduct } from '../db/ops';
import { CreatableCategorySelect } from './CreatableCategorySelect';
import { SensitiveAmount } from './SensitiveAmount';
import { Field, SlideOver, inputCls } from './ui';
import { cn } from '../utils/cn';

interface ProductDrawerProps {
  open: boolean;
  onClose: () => void;
  /** null = إضافة، وإلا تعديل */
  product: Product | null;
  suppliers: Supplier[];
  /** يُستدعى بعد إنشاء منتج جديد — يخدم الدرجات المتداخلة (فاتورة شراء/بيع) */
  onCreated?: (p: Product) => void;
}

/** مواصفات نصية: كل سطر "المفتاح: القيمة"، والأسطر العادية تذهب تحت «تفاصيل» */
function parseSpecs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf(':');
    if (i > 0) {
      const k = line.slice(0, i).trim();
      const v = line.slice(i + 1).trim();
      if (k && v) out[k] = v;
      continue;
    }
    out['تفاصيل'] = out['تفاصيل'] ? `${out['تفاصيل']} — ${line}` : line;
  }
  return out;
}

function specsToText(specs?: Record<string, string>): string {
  if (!specs) return '';
  return Object.entries(specs)
    .map(([k, v]) => (k === 'تفاصيل' ? v : `${k}: ${v}`))
    .join('\n');
}

function genSku(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return `QP-${s}`;
}

const num = (s: string): number => Number(s.replace(',', '.')) || 0;

export function ProductDrawer({ open, onClose, product, suppliers, onCreated }: ProductDrawerProps) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [sku, setSku] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [specsText, setSpecsText] = useState('');
  const [stock, setStock] = useState('0');
  const [perCarton, setPerCarton] = useState('1');
  const [minAlert, setMinAlert] = useState('0');
  const [cost, setCost] = useState('0');
  const [wholesale, setWholesale] = useState('0');
  const [minPrice, setMinPrice] = useState('0');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (product) {
      setName(product.name);
      setCategoryId(product.category_id);
      setSku(product.sku);
      setSupplierId(product.supplier_id ?? '');
      setSpecsText(specsToText(product.specs));
      setStock(String(product.stock_qty));
      setPerCarton(String(product.units_per_carton));
      setMinAlert(String(product.min_stock_alert));
      setCost(String(product.cost_price));
      setWholesale(String(product.wholesale_price));
      setMinPrice(String(product.min_price));
    } else {
      setName('');
      setCategoryId(null);
      setSku('');
      setSupplierId('');
      setSpecsText('');
      setStock('0');
      setPerCarton('1');
      setMinAlert('0');
      setCost('0');
      setWholesale('0');
      setMinPrice('0');
    }
  }, [open, product]);

  const costN = num(cost);
  const wholesaleN = num(wholesale);
  const minPriceN = num(minPrice);
  const profit = round2(wholesaleN - costN);
  const minBelowCost = minPriceN > 0 && minPriceN < costN;

  const save = async () => {
    setBusy(true);
    try {
      // المخزون في التعديل يُدار حصرًا عبر QuickStock/adjustStock — لا يمر عبر المحرر
      const common = {
        name,
        category_id: categoryId,
        sku: sku.trim(),
        supplier_id: supplierId || null,
        specs: parseSpecs(specsText),
        cost_price: costN,
        wholesale_price: wholesaleN,
        min_price: minPriceN,
        units_per_carton: Math.trunc(num(perCarton)) || 1,
        min_stock_alert: num(minAlert),
      };
      if (product) {
        await updateProduct(product.id, common);
        toast.success(`حُفظ تعديل «${common.name}»`);
      } else {
        const created = await createProduct({ ...common, stock_qty: num(stock) });
        toast.success(`أُضيف المنتج «${created.name}»`);
        onCreated?.(created);
      }
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title={product ? 'تعديل منتج' : 'إضافة منتج'}
      subtitle={product ? product.name : 'سيُخزَّن محليًا فورًا وينتظر المزامنة'}
    >
      <div className="space-y-4">
        <Field label="اسم المنتج *">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثل: ساعة ذكية X9"
            className={inputCls}
          />
        </Field>

        <Field label="الصنف" hint="اكتب اسمًا جديدًا واضغط Enter لإنشائه فورًا">
          <CreatableCategorySelect value={categoryId} onChange={setCategoryId} />
        </Field>

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Field label="رمز المنتج SKU" hint="معرّف حر — الفارغ مسموح">
            <input value={sku} onChange={(e) => setSku(e.target.value)} className={cn(inputCls, 'num')} dir="ltr" />
          </Field>
          <div className="pt-6">
            <button
              type="button"
              onClick={() => setSku(genSku())}
              className="flex h-9 items-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
              title="توليد تلقائي"
            >
              <Wand2 className="h-3.5 w-3.5" /> توليد
            </button>
          </div>
        </div>

        <Field label="المورد (اختياري)">
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className={cn(inputCls, 'appearance-none')}
          >
            <option value="">بدون مورد</option>
            {suppliers
              .filter((s) => s.sync_status !== 'deleted')
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </Field>

        <Field label="المواصفات / تفاصيل (اختياري)" hint='سطر لكل مواصفة — مثل: اللون: أسود · الذاكرة: 128GB'>
          <textarea
            value={specsText}
            onChange={(e) => setSpecsText(e.target.value)}
            rows={3}
            className={cn(inputCls, 'h-auto py-2 leading-relaxed')}
            placeholder={'اللون: أسود\nالضمان: سنة'}
          />
        </Field>

        <div className="rounded-lg border border-line p-3">
          <p className="mb-3 text-xs font-bold text-muted">المخزون والوحدات</p>
          <div className="grid grid-cols-3 gap-2">
            <Field
              label="الكمية (قطعة)"
              hint={product ? 'المخزون يُعدَّل عبر زر التعديل السريع' : undefined}
            >
              <input
                type="number"
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                disabled={product !== null}
                className={cn(inputCls, 'num', product !== null && 'opacity-60 cursor-not-allowed')}
                dir="ltr"
              />
            </Field>
            <Field label="قطع/كرطونة">
              <input
                type="number"
                min={1}
                step={1}
                value={perCarton}
                onChange={(e) => setPerCarton(e.target.value)}
                className={cn(inputCls, 'num')}
                dir="ltr"
              />
            </Field>
            <Field label="حد التنبيه">
              <input
                type="number"
                min={0}
                value={minAlert}
                onChange={(e) => setMinAlert(e.target.value)}
                className={cn(inputCls, 'num')}
                dir="ltr"
              />
            </Field>
          </div>
        </div>

        <div className="rounded-lg border border-line p-3">
          <p className="mb-3 text-xs font-bold text-muted">الأسعار (د.ج)</p>
          <div className="grid grid-cols-3 gap-2">
            <Field label="سعر الشراء">
              <input
                type="number"
                min={0}
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                className={cn(inputCls, 'num')}
                dir="ltr"
              />
            </Field>
            <Field label="سعر الجملة">
              <input
                type="number"
                min={0}
                value={wholesale}
                onChange={(e) => setWholesale(e.target.value)}
                className={cn(inputCls, 'num')}
                dir="ltr"
              />
            </Field>
            <Field label="أقل سعر مسموح">
              <input
                type="number"
                min={0}
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                className={cn(inputCls, 'num')}
                dir="ltr"
              />
            </Field>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
            <span className="text-xs text-muted">ربح الجملة المتوقع للقطعة</span>
            <SensitiveAmount
              value={profit}
              className={cn('text-sm font-bold', profit > 0 && 'text-profit', profit < 0 && 'text-debt')}
            />
          </div>
          {minBelowCost && (
            <p className="mt-2 rounded-md bg-warn/10 px-2.5 py-1.5 text-[11px] font-medium text-warn">
              ⚠ أقل سعر مسموح أدنى من سعر الشراء — أي بيع بالحد الأدنى = خسارة
            </p>
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="flex h-10 flex-1 items-center justify-center rounded-md bg-primary text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {product ? 'حفظ التعديل' : 'إضافة المنتج'}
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
  );
}
