import { useState } from 'react';
import { Boxes, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { type Product } from '../db/dexie';
import { adjustStock, errMsg } from '../db/ops';
import { formatNumber } from '../utils/format';
import { useEscape } from './ui';
import { cn } from '../utils/cn';

/** تعديل سريع للمخزون من الصف — +/- قطعة أو كرطونة دون فتح المحرر الكامل */
export function QuickStock({ product }: { product: Product }) {
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<'piece' | 'carton'>('piece');
  const [busy, setBusy] = useState(false);

  useEscape(() => setOpen(false), open);

  const apply = async (sign: 1 | -1) => {
    const n = Math.abs(Math.trunc(Number(qty) || 0));
    if (n <= 0) {
      toast.error('أدخل كمية صحيحة أكبر من صفر');
      return;
    }
    const upc = Math.max(1, Math.trunc(product.units_per_carton) || 1);
    const pieces = unit === 'carton' ? n * upc : n;
    setBusy(true);
    try {
      const newQty = await adjustStock(product.id, sign * pieces);
      toast.success(
        `${sign > 0 ? 'أُضيفت' : 'سُحبت'} ${formatNumber(pieces)} قطعة — رصيد «${product.name}»: ${formatNumber(newQty)}`,
      );
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="تعديل سريع للمخزون"
        aria-label={`تعديل سريع لمخزون ${product.name}`}
        className={cn(
          'flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-fg',
          open && 'border-primary/60 text-primary',
        )}
      >
        <Boxes className="h-3.5 w-3.5" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full end-0 z-30 mb-1 w-64 rounded-lg border border-line bg-surface p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="truncate text-xs font-bold">{product.name}</span>
              <span className="num text-[11px] text-muted">
                الرصيد: {formatNumber(product.stock_qty)}
              </span>
            </div>

            <div className="mb-2 grid grid-cols-2 gap-1 rounded-md border border-line p-1">
              {(
                [
                  ['piece', 'قطعة'],
                  ['carton', `كرطونة (${Math.max(1, product.units_per_carton)})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setUnit(k)}
                  className={cn(
                    'rounded px-2 py-1 text-[11px] font-medium transition-colors',
                    unit === k ? 'bg-primary/15 text-primary' : 'text-muted hover:text-fg',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="number"
              min={1}
              step={1}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="num h-8 w-full rounded-md border border-line bg-bg px-2 text-center text-sm outline-none focus:border-primary/60"
              dir="ltr"
            />

            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void apply(-1)}
                disabled={busy}
                className="flex h-8 items-center justify-center gap-1 rounded-md bg-debt/10 text-[12px] font-bold text-debt transition-opacity hover:bg-debt/20 disabled:opacity-50"
              >
                <Minus className="h-3.5 w-3.5" /> سحب
              </button>
              <button
                type="button"
                onClick={() => void apply(1)}
                disabled={busy}
                className="flex h-8 items-center justify-center gap-1 rounded-md bg-profit/10 text-[12px] font-bold text-profit transition-opacity hover:bg-profit/20 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> إضافة
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
