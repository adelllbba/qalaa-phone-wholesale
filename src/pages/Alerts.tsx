import { useState } from 'react';
import { Banknote, BellRing, Package, Users } from 'lucide-react';
import { useAlerts } from '../hooks/useAlerts';
import { formatDZD, formatNumber } from '../utils/format';
import { SensitiveAmount } from '../components/SensitiveAmount';
import { buildWaLink, debtReminderText } from '../utils/whatsapp';
import { cn } from '../utils/cn';

type Tab = 'stock' | 'debtors' | 'suppliers';

/** مركز التنبيهات الحي — ثلاث حالات فقط تهم تاجر الجملة، بعدادات حية */
export function AlertsPage() {
  const { lowStock, overLimitDebtors, supplierDues, count } = useAlerts();
  const [tab, setTab] = useState<Tab>('stock');

  const tabs: Array<{ id: Tab; label: string; icon: typeof Package; count: number }> = [
    { id: 'stock', label: 'نواقص المخزون', icon: Package, count: lowStock.length },
    { id: 'debtors', label: 'ديون فوق السقف', icon: Users, count: overLimitDebtors.length },
    { id: 'suppliers', label: 'مستحقات الموردين', icon: Banknote, count: supplierDues.length },
  ];

  return (
    <div className="space-y-3">
      {/* التبويبات */}
      <div className="grid grid-cols-3 gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'flex flex-col items-center gap-1 rounded-lg border px-2 py-3 text-[11px] font-semibold transition-colors',
                active
                  ? 'border-primary/50 bg-primary/10 text-primary'
                  : 'border-line text-muted hover:bg-elevated hover:text-fg',
              )}
            >
              <span className="relative">
                <Icon className="h-5 w-5" strokeWidth={1.75} />
                {t.count > 0 && (
                  <span className="num absolute -top-1.5 -start-2 rounded-full bg-warn px-1 text-[9px] font-bold text-white">
                    {t.count > 99 ? '99+' : t.count}
                  </span>
                )}
              </span>
              {t.label}
            </button>
          );
        })}
      </div>

      {count === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-profit/10">
            <BellRing className="h-6 w-6 text-profit" strokeWidth={1.5} />
          </div>
          <h2 className="text-lg font-semibold">لا تنبيهات — كل شيء تحت السيطرة</h2>
          <p className="max-w-sm text-sm text-muted">
            المخزون فوق حدود التنبيه، والديون داخل السقوف، ولا مستحقات مؤجلة على الموردين.
          </p>
        </div>
      ) : (
        <>
          {/* نواقص المخزون */}
          {tab === 'stock' && (
            <div className="space-y-2">
              {lowStock.map((p) => (
                <div key={p.id} className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3">
                  <Package className="h-5 w-5 shrink-0 text-warn" strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{p.name}</p>
                    <p className="num text-[11px] text-muted">
                      {p.units_per_carton > 1 && `≈ ${formatNumber(Math.floor(p.stock_qty / p.units_per_carton))} كرطونة · `}
                      حد التنبيه: {formatNumber(p.min_stock_alert)}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'num shrink-0 rounded px-2 py-1 text-xs font-bold',
                      p.stock_qty === 0 ? 'bg-debt/10 text-debt' : 'bg-warn/10 text-warn',
                    )}
                  >
                    {formatNumber(p.stock_qty)} {p.stock_qty === 0 ? 'نافد!' : 'قطعة'}
                  </span>
                </div>
              ))}
              {lowStock.length === 0 && <Empty />}
            </div>
          )}

          {/* ديون فوق السقف */}
          {tab === 'debtors' && (
            <div className="space-y-2">
              {overLimitDebtors.map((c) => (
                <div key={c.id} className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3">
                  <Users className="h-5 w-5 shrink-0 text-debt" strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{c.name}</p>
                    <p className="num text-[11px] text-muted">
                      الدين: <SensitiveAmount value={c.total_debt} className="text-[11px] font-bold text-debt" /> · السقف:{' '}
                      {formatDZD(c.credit_limit)} · التجاوز: {formatDZD(c.total_debt - c.credit_limit)}
                    </p>
                  </div>
                  {c.whatsapp && (
                    <a
                      href={buildWaLink(c.whatsapp, debtReminderText(c, c.total_debt))}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 rounded-md bg-[#25D366]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#128C4A] transition-colors hover:bg-[#25D366]/20 dark:text-[#25D366]"
                    >
                      تذكير واتساب
                    </a>
                  )}
                </div>
              ))}
              {overLimitDebtors.length === 0 && <Empty />}
            </div>
          )}

          {/* مستحقات الموردين */}
          {tab === 'suppliers' && (
            <div className="space-y-2">
              {supplierDues.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3">
                  <Banknote className="h-5 w-5 shrink-0 text-warn" strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{s.name}</p>
                    <p className="num text-[11px] text-muted" dir="ltr">
                      {s.phone || '—'}
                    </p>
                  </div>
                  <SensitiveAmount value={s.total_balance} className="shrink-0 text-[13px] font-bold text-debt" />
                </div>
              ))}
              {supplierDues.length === 0 && <Empty />}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Empty() {
  return (
    <p className="rounded-lg border border-dashed border-line py-8 text-center text-sm text-muted">
      لا شيء في هذا القسم حاليًا.
    </p>
  );
}
