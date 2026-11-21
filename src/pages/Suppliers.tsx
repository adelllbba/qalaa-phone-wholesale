import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Banknote, Plus, ScrollText, Search, Store, Truck } from 'lucide-react';
import { db, type Supplier } from '../db/dexie';
import { toast } from 'sonner';
import { SensitiveAmount } from '../components/SensitiveAmount';
import { SupplierDrawer } from '../components/SupplierDrawer';
import { PurchaseDrawer } from '../components/PurchaseDrawer';
import { PaymentModal } from '../components/PaymentModal';
import { SupplierLedger } from '../components/SupplierLedger';
import { useUIStore } from '../stores/ui';
import { cn } from '../utils/cn';

type Action = 'add' | 'purchase' | 'pay' | 'ledger';

export function SuppliersPage() {
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], [] as Supplier[]);

  const [search, setSearch] = useState('');
  const [drawerSupplier, setDrawerSupplier] = useState<Supplier | null | undefined>(undefined);
  const [actionSupplier, setActionSupplier] = useState<Supplier | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const pendingAction = useUIStore((s) => s.pendingAction);
  const setPendingAction = useUIStore((s) => s.setPendingAction);

  const active = useMemo(() => suppliers.filter((s) => s.sync_status !== 'deleted'), [suppliers]);

  const filtered = useMemo(() => {
    const q = search.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '').trim().toLowerCase();
    return active
      .filter((s) => (q ? `${s.name} ${s.phone}`.toLowerCase().includes(q) : true))
      .sort((a, b) => b.total_balance - a.total_balance);
  }, [active, search]);

  const openAction = (s: Supplier | null, a: Action) => {
    setActionSupplier(s);
    setAction(a);
    if (a === 'add') setDrawerSupplier(null);
  };

  // إجراءات لوحة القيادة السريعة — فاتورة شراء ودفعة مورد تفتحان مباشرة
  useEffect(() => {
    if (pendingAction === 'new-purchase') {
      const first = active.find((s) => s.sync_status !== 'deleted') ?? null;
      openAction(first, 'purchase');
      setPendingAction(null);
    } else if (pendingAction === 'new-supplier-payment') {
      // المورد الأعلى رصيدًا أولًا — دفع ما هو مستحق فعلًا
      const target = [...active].sort((a, b) => b.total_balance - a.total_balance).find((s) => s.total_balance > 0) ?? null;
      openAction(target, 'pay');
      if (!target) toast.info('لا مستحقات على الموردين حاليًا');
      setPendingAction(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAction, active.length]);

  const closeOverlays = () => {
    setAction(null);
    setDrawerSupplier(undefined);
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
            placeholder="بحث بالاسم أو الهاتف…"
            className="h-9 w-full rounded-md border border-line bg-surface ps-9 pe-3 text-sm outline-none transition-colors placeholder:text-muted focus:border-primary/60"
          />
        </div>
        <button
          type="button"
          onClick={() => openAction(null, 'add')}
          className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> إضافة مورد
        </button>
      </div>

      {/* القائمة */}
      {active.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-elevated">
            <Store className="h-6 w-6 text-muted" strokeWidth={1.5} />
          </div>
          <h2 className="text-lg font-semibold">لا موردين بعد</h2>
          <p className="max-w-sm text-sm text-muted">
            أضف مورديك لتبدأ فواتير الشراء وتزويد المخزون، وسيُتتبّع رصيد كل مورد تلقائيًا.
          </p>
          <button
            type="button"
            onClick={() => openAction(null, 'add')}
            className="mt-1 flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> إضافة مورد
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((s) => (
            <div key={s.id} className="rounded-lg border border-line bg-surface p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{s.name}</p>
                  <p className="num mt-0.5 text-[11px] text-muted" dir="ltr">
                    {s.phone || '—'}
                  </p>
                </div>
                <div className="text-end">
                  <p className="text-[10px] text-muted">
                    {s.total_balance > 0 ? 'مستحق له' : s.total_balance < 0 ? 'دفعة مقدمة لنا' : 'لا مستحقات'}
                  </p>
                  <SensitiveAmount
                    value={s.total_balance}
                    className={cn(
                      'text-base font-bold',
                      s.total_balance > 0 && 'text-debt',
                      s.total_balance <= 0 && 'text-profit',
                    )}
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
                <button
                  type="button"
                  onClick={() => openAction(s, 'purchase')}
                  className="flex h-8 items-center gap-1.5 rounded-md bg-primary/10 px-2.5 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/20"
                >
                  <Truck className="h-3.5 w-3.5" /> فاتورة شراء
                </button>
                <button
                  type="button"
                  onClick={() => openAction(s, 'pay')}
                  className="flex h-8 items-center gap-1.5 rounded-md bg-profit/10 px-2.5 text-[12px] font-semibold text-profit transition-colors hover:bg-profit/20"
                >
                  <Banknote className="h-3.5 w-3.5" /> تسجيل دفعة
                </button>
                <button
                  type="button"
                  onClick={() => openAction(s, 'ledger')}
                  className="flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-[12px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
                >
                  <ScrollText className="h-3.5 w-3.5" /> كشف الحساب
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerSupplier(s)}
                  className="ms-auto h-8 rounded-md border border-line px-2.5 text-[12px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
                >
                  تعديل
                </button>
              </div>

              {s.notes && <p className="mt-2 truncate text-[11px] text-muted">{s.notes}</p>}
            </div>
          ))}
          {filtered.length === 0 && (
            <p className="rounded-xl border border-dashed border-line bg-surface/50 py-10 text-center text-sm text-muted">
              لا موردين مطابقين للبحث.
            </p>
          )}
        </div>
      )}

      {/* الطبقات */}
      <SupplierDrawer
        open={drawerSupplier !== undefined}
        onClose={() => setDrawerSupplier(undefined)}
        supplier={drawerSupplier === undefined ? null : drawerSupplier}
      />
      <PurchaseDrawer
        open={action === 'purchase'}
        onClose={closeOverlays}
        suppliers={suppliers}
        presetSupplierId={actionSupplier?.id ?? null}
      />
      <PaymentModal open={action === 'pay'} onClose={closeOverlays} supplier={actionSupplier} />
      <SupplierLedger open={action === 'ledger'} onClose={closeOverlays} supplier={actionSupplier} />
    </div>
  );
}
