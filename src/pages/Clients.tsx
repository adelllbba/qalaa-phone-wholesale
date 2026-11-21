import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Banknote, Pencil, Plus, ScrollText, Search, Trash2, Users } from 'lucide-react';
import { db, type Client } from '../db/dexie';
import { softDeleteClient } from '../db/ops';
import { formatDZD } from '../utils/format';
import { buildWaLink, debtReminderText } from '../utils/whatsapp';
import { SensitiveAmount } from '../components/SensitiveAmount';
import { ClientDrawer } from '../components/ClientDrawer';
import { ClientLedger } from '../components/ClientLedger';
import { ClientPaymentModal } from '../components/ClientPaymentModal';
import { ConfirmModal } from '../components/ui';
import { useUIStore } from '../stores/ui';
import { cn } from '../utils/cn';

type Action = 'add' | 'pay' | 'ledger' | 'edit';

export function ClientsPage() {
  const clients = useLiveQuery(() => db.clients.toArray(), [], [] as Client[]);

  const [search, setSearch] = useState('');
  const [drawerClient, setDrawerClient] = useState<Client | null | undefined>(undefined);
  const [actionClient, setActionClient] = useState<Client | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [deleting, setDeleting] = useState<Client | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingAction = useUIStore((s) => s.pendingAction);
  const setPendingAction = useUIStore((s) => s.setPendingAction);

  const active = useMemo(() => clients.filter((s) => s.sync_status !== 'deleted'), [clients]);

  // إجراءات لوحة القيادة السريعة — دفعة عميل أو إضافة عميل
  useEffect(() => {
    if (pendingAction === 'new-payment' && active.length > 0) {
      setAction('pay');
      setActionClient(active[0]);
      setPendingAction(null);
    } else if (pendingAction === 'new-client') {
      setAction('add');
      setDrawerClient(null);
      setPendingAction(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAction, active.length]);

  const filtered = useMemo(() => {
    const q = search.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '').trim().toLowerCase();
    return active
      .filter((s) => (q ? `${s.name} ${s.shop_name} ${s.phone}`.toLowerCase().includes(q) : true))
      .sort((a, b) => b.total_debt - a.total_debt);
  }, [active, search]);

  const openAction = (s: Client | null, a: Action) => {
    setActionClient(s);
    setAction(a);
    if (a === 'add') setDrawerClient(null);
  };

  const closeOverlays = () => {
    setAction(null);
    setDrawerClient(undefined);
  };

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await softDeleteClient(deleting.id);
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
            placeholder="بحث بالاسم أو المحل أو الهاتف…"
            className="h-9 w-full rounded-md border border-line bg-surface ps-9 pe-3 text-sm outline-none transition-colors placeholder:text-muted focus:border-primary/60"
          />
        </div>
        <button
          type="button"
          onClick={() => openAction(null, 'add')}
          className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> إضافة عميل
        </button>
      </div>

      {/* القائمة */}
      {active.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-elevated">
            <Users className="h-6 w-6 text-muted" strokeWidth={1.5} />
          </div>
          <h2 className="text-lg font-semibold">لا عملاء بعد</h2>
          <p className="max-w-sm text-sm text-muted">
            أضف عملاءك بالجملة مع سقف الدين المسموح لكل واحد — والتذكير بالواتساب بضغطة.
          </p>
          <button
            type="button"
            onClick={() => openAction(null, 'add')}
            className="mt-1 flex h-9 items-center gap-1.5 rounded-md bg-primary px-3.5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> إضافة عميل
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((c) => {
            const over = c.credit_limit > 0 && c.total_debt > c.credit_limit;
            return (
              <div key={c.id} className="rounded-lg border border-line bg-surface p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">
                      {c.name}
                      {c.shop_name && <span className="ms-1.5 text-[11px] font-normal text-muted">— {c.shop_name}</span>}
                    </p>
                    <p className="num mt-0.5 text-[11px] text-muted" dir="ltr">
                      {c.phone || '—'}
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="text-[10px] text-muted">
                      {c.total_debt > 0 ? 'عليه دين' : c.total_debt < 0 ? 'له رصيد (دفع مقدم)' : 'لا دين'}
                    </p>
                    <SensitiveAmount
                      value={c.total_debt}
                      className={cn(
                        'text-base font-bold',
                        c.total_debt > 0 && 'text-debt',
                        c.total_debt < 0 && 'text-profit',
                        c.total_debt === 0 && 'text-profit',
                      )}
                    />
                    {over && (
                      <p className="num mt-0.5 text-[10px] font-bold text-warn">
                        ⚠ تجاوز السقف ({formatDZD(c.credit_limit)})
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
                  <button
                    type="button"
                    onClick={() => openAction(c, 'pay')}
                    className="flex h-8 items-center gap-1.5 rounded-md bg-profit/10 px-2.5 text-[12px] font-semibold text-profit transition-colors hover:bg-profit/20"
                  >
                    <Banknote className="h-3.5 w-3.5" /> تسجيل دفعة
                  </button>
                  <button
                    type="button"
                    onClick={() => openAction(c, 'ledger')}
                    className="flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-[12px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
                  >
                    <ScrollText className="h-3.5 w-3.5" /> كشف الحساب
                  </button>
                  {c.whatsapp && (
                    <a
                      href={buildWaLink(c.whatsapp, debtReminderText(c, c.total_debt))}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-8 items-center gap-1.5 rounded-md bg-[#25D366]/10 px-2.5 text-[12px] font-semibold text-[#128C4A] transition-colors hover:bg-[#25D366]/20 dark:text-[#25D366]"
                    >
                      تذكير واتساب
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setDrawerClient(c)}
                    className="ms-auto flex h-8 items-center gap-1 rounded-md border border-line px-2.5 text-[12px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
                  >
                    <Pencil className="h-3 w-3" /> تعديل
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(c)}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-debt"
                    aria-label={`حذف ${c.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="rounded-xl border border-dashed border-line bg-surface/50 py-10 text-center text-sm text-muted">
              لا عملاء مطابقين للبحث.
            </p>
          )}
        </div>
      )}

      {/* الطبقات */}
      <ClientDrawer
        open={drawerClient !== undefined}
        onClose={() => setDrawerClient(undefined)}
        client={drawerClient === undefined ? null : drawerClient}
      />
      <ClientPaymentModal open={action === 'pay'} onClose={closeOverlays} client={actionClient} />
      <ClientLedger open={action === 'ledger'} onClose={closeOverlays} client={actionClient} />
      <ConfirmModal
        open={deleting !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void doDelete()}
        busy={busy}
        title="حذف عميل"
        body={`سيُحذف «${deleting?.name ?? ''}» حذفًا ناعمًا وينتظر المزامنة — فواتيره تبقى في السجل. متابعة؟`}
      />
    </div>
  );
}
