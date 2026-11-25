import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Banknote,
  Coins,
  Package,
  Pencil,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { db, type Client, type Payment, type Product, type Purchase, type Sale } from '../db/dexie';
import { deletePayment, deletePurchase, deleteSale, errMsg, updatePayment } from '../db/ops';
import { formatDate, formatDZD, formatNumber, rangeStartISO } from '../utils/format';
import { printA4Invoice, printPaymentReceipt, printSupplierPaymentReceipt, printThermalReceipt } from '../utils/print';
import { buildWaLink, invoiceShareText } from '../utils/whatsapp';
import { useSettingsStore } from '../stores/settings';
import { SensitiveAmount } from '../components/SensitiveAmount';
import { ConfirmModal, Field, Modal, inputCls } from '../components/ui';
import { useUIStore } from '../stores/ui';
import { useAuthStore } from '../stores/auth';
import { cn } from '../utils/cn';

type Accent = 'primary' | 'profit' | 'debt' | 'warn';
type Range = 'today' | 'week' | 'month' | 'all';

const ACCENT_CHIP: Record<Accent, string> = {
  primary: 'bg-primary/10 text-primary',
  profit: 'bg-profit/10 text-profit',
  debt: 'bg-debt/10 text-debt',
  warn: 'bg-warn/10 text-warn',
};

const RANGES: Array<{ id: Range; label: string }> = [
  { id: 'today', label: 'اليوم' },
  { id: 'week', label: 'هذا الأسبوع' },
  { id: 'month', label: 'هذا الشهر' },
  { id: 'all', label: 'الكل' },
];

function KpiCard({
  label,
  icon: Icon,
  accent,
  children,
}: {
  label: string;
  icon: LucideIcon;
  accent: Accent;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex items-center gap-2">
        <span className={cn('flex h-6 w-6 items-center justify-center rounded', ACCENT_CHIP[accent])}>
          <Icon className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
        <span className="text-xs font-medium text-muted">{label}</span>
      </div>
      <div className="mt-3 text-xl font-bold">{children}</div>
    </div>
  );
}

function Panel({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('rounded-lg border border-line bg-surface', className)}>
      <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">{title}</h2>
      <div className="p-2">{children}</div>
    </section>
  );
}

interface Operation {
  id: string;
  kind: 'sale' | 'purchase' | 'payment-in' | 'payment-out';
  at: string;
  label: string;
  sub: string;
  amount: number;
}

interface DashboardData {
  salesTotal: number;
  profitTotal: number;
  cashIn: number;
  newDebts: number;
  clientsDebt: number;
  suppliersDue: number;
  lowStock: Product[];
  overLimitDebtors: Client[];
  recentOps: Operation[];
  topProducts: Array<{ name: string; qty: number; revenue: number }>;
}

/** مركز القيادة التنفيذي — إجراءات فورية، فلاتر زمنية، وحذف آمن ذري يعكس الأرصدة */
export function Dashboard({ onNavigate }: { onNavigate: (page: 'pos' | 'products' | 'clients' | 'suppliers' | 'alerts') => void }) {
  const [range, setRange] = useState<Range>('today');
  const role = useAuthStore((s) => s.role);
  const setPendingAction = useUIStore((s) => s.setPendingAction);
  const [deleting, setDeleting] = useState<Operation | null>(null);
  const [editing, setEditing] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false);
  const settings = useSettingsStore();

  const getSale = (id: string) => db.sales.get(id);
  const getPayment = (id: string) => db.payments.get(id);
  const getClient = (id: string | null | undefined) => (id ? db.clients.get(id) : Promise.resolve(undefined));

  const shareSale = async (id: string) => {
    const sale = await getSale(id);
    if (!sale) return;
    const client = await getClient(sale.client_id);
    const text = invoiceShareText(sale, settings.storeName);
    const phone = client?.whatsapp || client?.phone || '';
    // فتح متزامن داخل النقر — لا حظر نوافذ
    if (phone) window.open(buildWaLink(phone, text), '_blank', 'noreferrer');
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noreferrer');
  };

  const reprintSale = async (id: string, mode: 'thermal' | 'a4') => {
    const sale = await getSale(id);
    if (!sale) return;
    const client = await getClient(sale.client_id) ?? null;
    if (mode === 'thermal') printThermalReceipt(sale, client, settings, client?.total_debt);
    else printA4Invoice(sale, client, settings);
  };

  const printClientReceipt = async (paymentId: string) => {
    const payment = await getPayment(paymentId);
    if (!payment || payment.entity_type !== 'client') return;
    const client = await getClient(payment.entity_id);
    if (!client) return;
    printPaymentReceipt(payment, client, settings, client.total_debt);
  };

  /** وصل دفعة مورد — من سجل العمليات مباشرة (المجلس 5) */
  const printSupplierReceipt = async (paymentId: string) => {
    const payment = await getPayment(paymentId);
    if (!payment || payment.entity_type !== 'supplier') return;
    const supplier = await db.suppliers.get(payment.entity_id);
    if (!supplier) return;
    printSupplierPaymentReceipt(payment, supplier, settings, supplier.total_balance);
  };

  const data = useLiveQuery<DashboardData>(async () => {
    const start = rangeStartISO(range);
    const [allSales, allPayments, allPurchases, clients, suppliers, products] = await Promise.all([
      db.sales.toArray(),
      db.payments.toArray(),
      db.purchases.toArray(),
      db.clients.toArray(),
      db.suppliers.toArray(),
      db.products.toArray(),
    ]);

    const liveSales = allSales.filter((s) => s.sync_status !== 'deleted');
    const inRange = (iso: string) => !start || iso >= start;
    const salesInRange = liveSales.filter((s) => inRange(s.created_at));
    const paymentsInRange = allPayments.filter(
      (p) => p.sync_status !== 'deleted' && inRange(p.created_at),
    );

    // الكاش الداخل فعليًا: مقبوضات البيع + دفعات العملاء المحصلة
    const cashIn =
      salesInRange.reduce((a, s) => a + s.paid_amount, 0) +
      paymentsInRange.filter((p) => p.entity_type === 'client').reduce((a, p) => a + p.amount, 0);
    // الديون الجديدة: بوابي المبيعات خلال الفترة
    const newDebts = salesInRange.reduce((a, s) => a + s.remaining_amount, 0);

    const clientMap = new Map(clients.map((c) => [c.id, c]));
    const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

    const ops: Operation[] = [
      ...liveSales.map<Operation>((s: Sale) => ({
        id: s.id,
        kind: 'sale',
        at: s.created_at,
        label: `فاتورة ${s.invoice_number}`,
        sub: s.client_id
          ? (clientMap.get(s.client_id)?.name ?? 'عميل محذوف')
          : (s.client_name?.trim() || 'بيع نقدي'),
        amount: s.total,
      })),
      ...allPurchases
        .filter((p) => p.sync_status !== 'deleted')
        .map<Operation>((pc: Purchase) => ({
          id: pc.id,
          kind: 'purchase',
          at: pc.created_at,
          label: 'فاتورة شراء',
          sub: pc.supplier_id ? (supplierMap.get(pc.supplier_id)?.name ?? 'مورد') : '—',
          amount: pc.total,
        })),
      ...allPayments
        .filter((p) => p.sync_status !== 'deleted')
        .map<Operation>((p: Payment) => ({
          id: p.id,
          kind: p.entity_type === 'client' ? 'payment-in' : 'payment-out',
          at: p.created_at,
          label: p.entity_type === 'client' ? 'دفعة من عميل' : 'دفعة لمورد',
          sub:
            p.entity_type === 'client'
              ? (clientMap.get(p.entity_id)?.name ?? '—')
              : (supplierMap.get(p.entity_id)?.name ?? '—'),
          amount: p.amount,
        })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    // أفضل 5 منتجات مبيعًا في الفترة
    const productAgg = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const s of salesInRange) {
      for (const it of s.items) {
        // الأسطر اليدوية بلا منتج — تُستثنى من الأكثر مبيعًا
        if (!it.product_id) continue;
        const prev = productAgg.get(it.product_id) ?? { name: it.name, qty: 0, revenue: 0 };
        prev.qty += it.qty;
        prev.revenue += it.qty * it.unit_price;
        productAgg.set(it.product_id, prev);
      }
    }
    const topProducts = [...productAgg.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

    return {
      salesTotal: salesInRange.reduce((a, s) => a + s.total, 0),
      profitTotal: salesInRange.reduce((a, s) => a + s.profit, 0),
      cashIn,
      newDebts,
      clientsDebt: clients
        .filter((c) => c.sync_status !== 'deleted')
        .reduce((a, c) => a + c.total_debt, 0),
      // إجمالي إيجابي: دفعات المقدمة (رصيد سالب) لا تُخفي المستحقات الحقيقية
      suppliersDue: suppliers
        .filter((s) => s.sync_status !== 'deleted')
        .reduce((a, s) => a + Math.max(0, s.total_balance), 0),
      lowStock: products
        .filter((p) => p.sync_status !== 'deleted' && p.min_stock_alert > 0 && p.stock_qty <= p.min_stock_alert)
        .sort((a, b) => a.stock_qty - b.stock_qty),
      overLimitDebtors: clients.filter(
        (c) => c.sync_status !== 'deleted' && c.credit_limit > 0 && c.total_debt > c.credit_limit,
      ),
      recentOps: ops.slice(0, 10),
      topProducts,
    };
  }, [range]);

  const quickActions: Array<{ label: string; icon: LucideIcon; action: () => void }> = [
    { label: '+ فاتورة بيع', icon: ShoppingCart, action: () => onNavigate('pos') },
    {
      label: '+ إضافة منتج',
      icon: Package,
      action: () => {
        setPendingAction('new-product');
        onNavigate('products');
      },
    },
    {
      label: '+ دفعة عميل',
      icon: Banknote,
      action: () => {
        setPendingAction('new-payment');
        onNavigate('clients');
      },
    },
    {
      label: '+ فاتورة شراء',
      icon: Truck,
      action: () => {
        setPendingAction('new-purchase');
        onNavigate('suppliers');
      },
    },
    {
      label: '+ إضافة عميل',
      icon: UserPlus,
      action: () => {
        setPendingAction('new-client');
        onNavigate('clients');
      },
    },
    {
      label: '+ دفعة مورد',
      icon: Truck,
      action: () => {
        setPendingAction('new-supplier-payment');
        onNavigate('suppliers');
      },
    },
  ];

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const user = useAuthStore.getState().user;
      const actor = user ? { id: user.id, role } : undefined;
      if (deleting.kind === 'sale') await deleteSale(deleting.id, actor);
      else if (deleting.kind === 'purchase') await deletePurchase(deleting.id, actor);
      else await deletePayment(deleting.id, actor);
      toast.success('حُذفت العملية وعُكست آثارها ذريًا (المخزون والأرصدة)');
      setDeleting(null);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  if (data === undefined) {
    return (
      <div className="space-y-4">
        <div className="h-10 animate-pulse rounded-lg border border-line bg-elevated" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-[92px] animate-pulse rounded-lg border border-line bg-elevated" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="h-72 animate-pulse rounded-lg border border-line bg-elevated lg:col-span-3" />
          <div className="h-72 animate-pulse rounded-lg border border-line bg-elevated lg:col-span-2" />
        </div>
      </div>
    );
  }

  const lowStockCount = data.lowStock.length;

  return (
    <div className="space-y-4">
      {/* شريط الإجراءات الفورية */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
        {quickActions.map((qa) => {
          const Icon = qa.icon;
          return (
            <button
              key={qa.label}
              type="button"
              onClick={qa.action}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-[12px] font-semibold text-fg transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <Icon className="h-3.5 w-3.5 text-primary" />
              {qa.label}
            </button>
          );
        })}
      </div>

      {/* الفلتر الزمني */}
      <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface p-1">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRange(r.id)}
            className={cn(
              'flex-1 rounded-md px-2 py-1.5 text-[12px] font-semibold transition-colors',
              range === r.id ? 'bg-primary/15 text-primary' : 'text-muted hover:text-fg',
            )}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* شريط المؤشرات */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="إجمالي المبيعات" icon={TrendingUp} accent="primary">
          <SensitiveAmount value={data.salesTotal} className="text-lg" />
        </KpiCard>
        <KpiCard label="صافي الربح" icon={Coins} accent="profit">
          <SensitiveAmount value={data.profitTotal} className="text-lg text-profit" />
          <p className="mt-1 text-[11px] font-normal text-muted">أرباح فعلية بعد التكلفة</p>
        </KpiCard>
        <KpiCard label="الكاش الداخل" icon={Banknote} accent="profit">
          <SensitiveAmount value={data.cashIn} className="text-lg" />
          <p className="mt-1 text-[11px] font-normal text-muted">مقبوضات فعلية في الصندوق</p>
        </KpiCard>
        <KpiCard label="ديون العملاء" icon={Users} accent="debt">
          <SensitiveAmount value={data.clientsDebt} className="text-lg" />
          <p className="mt-1 text-[11px] font-normal text-muted">
            ديون جديدة بالفترة: <SensitiveAmount value={data.newDebts} className="text-[11px]" />
          </p>
        </KpiCard>
        <KpiCard label="نواقص المخزون" icon={Package} accent="warn">
          <span className="num text-lg">{formatNumber(lowStockCount)}</span>
          <p className="mt-1 text-[11px] font-normal text-muted">
            مستحقات الموردين: <SensitiveAmount value={data.suppliersDue} className="text-[11px]" />
          </p>
        </KpiCard>
      </div>

      {/* اللوحات */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Panel title="آخر العمليات" className="lg:col-span-3">
          {data.recentOps.length === 0 ? (
            <p className="px-2 py-8 text-center text-sm text-muted">
              لا عمليات بعد — أول فاتورة تُسجّل من نقطة البيع وستظهر هنا فورًا.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {data.recentOps.map((op) => (
                <li key={op.id} className="flex items-center gap-3 px-2 py-2.5">
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                      op.kind === 'sale' && 'bg-primary/10 text-primary',
                      op.kind === 'purchase' && 'bg-warn/10 text-warn',
                      op.kind === 'payment-in' && 'bg-profit/10 text-profit',
                      op.kind === 'payment-out' && 'bg-warn/10 text-warn',
                    )}
                  >
                    {op.kind === 'sale' && <ShoppingCart className="h-4 w-4" strokeWidth={1.75} />}
                    {op.kind === 'purchase' && <Truck className="h-4 w-4" strokeWidth={1.75} />}
                    {(op.kind === 'payment-in' || op.kind === 'payment-out') && (
                      <Banknote className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{op.label}</p>
                    <p className="truncate text-xs text-muted">
                      {op.sub} · {formatDate(op.at)}
                    </p>
                    {/* أزرار المشاركة والطباعة — في متناول اليد من كل سطر */}
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {op.kind === 'sale' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void reprintSale(op.id, 'thermal')}
                            className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted transition-colors hover:text-fg"
                          >
                            حراري
                          </button>
                          <button
                            type="button"
                            onClick={() => void reprintSale(op.id, 'a4')}
                            className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted transition-colors hover:text-fg"
                          >
                            A4
                          </button>
                          <button
                            type="button"
                            onClick={() => void shareSale(op.id)}
                            className="rounded bg-[#25D366]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#128C4A] transition-colors hover:bg-[#25D366]/20 dark:text-[#25D366]"
                          >
                            واتساب
                          </button>
                        </>
                      )}
                      {op.kind === 'payment-in' && (
                        <button
                          type="button"
                          onClick={() => void printClientReceipt(op.id)}
                          className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted transition-colors hover:text-fg"
                        >
                          وصل الدفعة
                        </button>
                      )}
                      {op.kind === 'payment-out' && (
                        <button
                          type="button"
                          onClick={() => void printSupplierReceipt(op.id)}
                          className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted transition-colors hover:text-fg"
                        >
                          وصل الدفعة
                        </button>
                      )}
                    </div>
                  </div>
                  <SensitiveAmount
                    value={op.amount}
                    className={cn(
                      'text-[13px] font-semibold',
                      op.kind === 'payment-in' && 'text-profit',
                      op.kind === 'payment-out' && 'text-muted',
                    )}
                  />
                  {/* تعديل الدفعات — للمدير فقط على الدفعات */}
                  {role === 'admin' && (op.kind === 'payment-in' || op.kind === 'payment-out') && (
                    <button
                      type="button"
                      onClick={() => {
                        void getPayment(op.id).then((p) => {
                          if (p) setEditing(p);
                          else toast.error('تعذر فتح الدفعة للتعديل');
                        });
                      }}
                      title="تعديل الدفعة"
                      aria-label={`تعديل ${op.label}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-fg"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => setDeleting(op)}
                      title="حذف آمن — يعكس المخزون والأرصدة تلقائيًا"
                      aria-label={`حذف ${op.label}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-debt"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="space-y-4 lg:col-span-2">
          {/* الأكثر حركة */}
          {data.topProducts.length > 0 && (
            <Panel title="الأكثر مبيعًا في الفترة">
              <ul className="px-2 py-1">
                {data.topProducts.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex items-center gap-2 px-1 py-1.5">
                    <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary/10 text-[10px] font-bold text-primary">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{p.name}</span>
                    <span className="num shrink-0 text-[11px] text-muted">{formatNumber(p.qty)}ق</span>
                    <SensitiveAmount value={p.revenue} className="shrink-0 text-[11px] font-semibold" />
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {/* تنبيهات عاجلة */}
          <Panel title="تنبيهات عاجلة">
            {data.lowStock.length === 0 && data.overLimitDebtors.length === 0 ? (
              <p className="px-2 py-8 text-center text-sm text-muted">لا تنبيهات — كل شيء تحت السيطرة.</p>
            ) : (
              <ul className="space-y-1 px-1">
                {data.lowStock.slice(0, 5).map((p) => (
                  <li key={p.id} className="flex items-center gap-2.5 rounded-md px-2 py-2">
                    <Package className="h-4 w-4 shrink-0 text-warn" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{p.name}</span>
                    <span className="num shrink-0 rounded bg-warn/10 px-1.5 py-0.5 text-xs font-semibold text-warn">
                      {formatNumber(p.stock_qty)} / {formatNumber(p.min_stock_alert)}
                    </span>
                  </li>
                ))}
                {data.overLimitDebtors.slice(0, 5).map((c) => (
                  <li key={c.id} className="flex items-center gap-2.5 rounded-md px-2 py-2">
                    <Users className="h-4 w-4 shrink-0 text-debt" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate text-[13px]">
                      {c.name} — تجاوز سقف الدين
                    </span>
                    <SensitiveAmount value={c.total_debt} className="shrink-0 text-xs font-semibold text-debt" />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {/* تأكيد الحذف الآمن */}
      <ConfirmModal
        open={deleting !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void doDelete()}
        busy={busy}
        title="حذف آمن للعملية"
        body={
          deleting
            ? `سيُحذف «${deleting.label}» (${formatDZD(deleting.amount)}) حذفًا ناعمًا، ويعكس النظام تلقائيًا وذريًا كل آثارها: إعادة القطع للمخزون وتصحيح دين العميل أو رصيد المورد. متابعة؟`
            : ''
        }
        confirmLabel="حذف وعكس الآثار"
      />

      {/* تعديل دفعة — يعكس القديم ويطبّق الجديد في معاملة واحدة */}
      <EditPaymentModal
        payment={editing}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

/** تعديل مبلغ/ملاحظة دفعة — الأثر الصافي يُحسب مرة واحدة داخل المعاملة */
function EditPaymentModal({ payment, onClose }: { payment: Payment | null; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  // تهيئة الحقول عند فتح دفعة مختلفة
  const key = payment?.id ?? 'none';
  const [initializedFor, setInitializedFor] = useState('none');
  if (initializedFor !== key) {
    setInitializedFor(key);
    setAmount(payment ? String(payment.amount) : '');
    setNote(payment?.note ?? '');
  }

  if (!payment) return null;

  const save = async () => {
    const n = Number(amount.replace(',', '.'));
    setBusy(true);
    try {
      await updatePayment(payment.id, { amount: n, note });
      toast.success(`عُدّلت الدفعة إلى ${formatDZD(n)} وصُحّح الأثر تلقائيًا`);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const entityLabel =
    payment.entity_type === 'client' ? 'دفعة من عميل' : 'دفعة لمورد';

  return (
    <Modal open onClose={onClose} title={`تعديل ${entityLabel}`}>
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-line bg-bg px-3 py-2.5 text-[12px]">
          <span className="text-muted">المبلغ الحالي المسجل</span>
          <span className="num font-bold">{formatDZD(payment.amount)}</span>
        </div>
        <Field label="المبلغ الجديد (د.ج) *">
          <input
            type="number"
            min={0}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={cn(inputCls, 'num')}
            dir="ltr"
          />
        </Field>
        <Field label="الملاحظة">
          <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
        </Field>
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy || !(Number(amount.replace(',', '.')) > 0)}
            className="flex h-10 flex-1 items-center justify-center rounded-md bg-primary text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            حفظ التعديل وتصحيح الأثر
          </button>
          <button type="button" onClick={onClose} disabled={busy} className={cn(inputCls.replace('h-9', 'h-10'), 'w-auto rounded-md border border-line px-4 text-sm text-muted hover:bg-elevated hover:text-fg')}>
            إلغاء
          </button>
        </div>
      </div>
    </Modal>
  );
}
