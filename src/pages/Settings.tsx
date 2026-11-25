import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Database,
  FileDown,
  FileUp,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../db/dexie';
import { errMsg, setProfileActive, upsertProfile } from '../db/ops';
import { useSettingsStore, DEFAULT_SETTINGS } from '../stores/settings';
import { useSyncStore } from '../services/syncEngine';
import { isSupabaseConfigured, createSecondaryClient, supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/auth';
import { todayKey } from '../utils/format';
import { ConfirmModal, Field, inputCls } from '../components/ui';
import { cn } from '../utils/cn';

type Tab = 'identity' | 'security' | 'data' | 'sync' | 'team';

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('identity');
  const role = useAuthStore((s) => s.role);
  const isDemo = useAuthStore((s) => s.isDemoMode);

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'identity', label: 'هوية المتجر' },
    { id: 'security', label: 'الأمان' },
    { id: 'data', label: 'البيانات والنسخ' },
    { id: 'sync', label: 'المزامنة السحابية' },
    ...(role === 'admin' ? [{ id: 'team' as Tab, label: 'فريق العمل' }] : []),
  ];

  return (
    <div className="space-y-3">
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
              tab === t.id
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-line text-muted hover:bg-elevated hover:text-fg',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'identity' && <IdentityTab />}
      {tab === 'security' && <SecurityTab />}
      {tab === 'data' && <DataTab />}
      {tab === 'sync' && <SyncTab />}
      {tab === 'team' && <TeamTab />}
      {isDemo && tab === 'sync' && (
        <p className="rounded-md bg-warn/10 px-3 py-2 text-[11px] text-warn">
          أنت في الوضع التجريبي المحلي — المزامنة تُفعّل بعد ضبط مفاتيح Supabase في .env
        </p>
      )}
    </div>
  );
}

/* ==================== هوية المتجر ==================== */

function IdentityTab() {
  const settings = useSettingsStore();
  const [form, setForm] = useState({
    storeName: settings.storeName,
    storePhone: settings.storePhone,
    storeAddress: settings.storeAddress,
    receiptFooter: settings.receiptFooter,
    thermalWidth: settings.thermalWidth,
  });

  const save = () => {
    settings.updateSettings(form);
    toast.success('حُفظت هوية المتجر — ستظهر في الفواتير والوصولات فورًا');
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-line bg-surface p-4">
        <div className="space-y-3">
          <Field label="اسم المتجر (يظهر في ترويسة الفواتير)">
            <input
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="هاتف المتجر">
              <input
                value={form.storePhone}
                onChange={(e) => setForm({ ...form, storePhone: e.target.value })}
                dir="ltr"
                className={cn(inputCls, 'num text-end')}
              />
            </Field>
            <Field label="مقاس الورق الحراري">
              <select
                value={form.thermalWidth}
                onChange={(e) => setForm({ ...form, thermalWidth: e.target.value as '80mm' | '58mm' })}
                className={cn(inputCls, 'appearance-none')}
              >
                <option value="80mm">80mm — طابعة مكتبية</option>
                <option value="58mm">58mm — طابعة متنقلة</option>
              </select>
            </Field>
          </div>
          <Field label="عنوان المتجر">
            <input
              value={form.storeAddress}
              onChange={(e) => setForm({ ...form, storeAddress: e.target.value })}
              className={inputCls}
            />
          </Field>
          <Field label="نص تذييل الوصل (شروط البيع والضمان)">
            <textarea
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
              rows={2}
              className={cn(inputCls, 'h-auto py-2 leading-relaxed')}
            />
          </Field>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={save}
            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary text-[13px] font-bold text-white transition-opacity hover:opacity-90"
          >
            <Save className="h-4 w-4" /> حفظ الهوية
          </button>
          <button
            type="button"
            onClick={() => {
              setForm({ ...DEFAULT_SETTINGS, thermalWidth: form.thermalWidth });
              settings.resetSettings();
              toast.success('عادت الإعدادات الافتراضية');
            }}
            className="flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            <RotateCcw className="h-3.5 w-3.5" /> افتراضي
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-2 text-xs font-bold text-muted">معاينة ترويسة الوصل</h3>
        <div className="mx-auto max-w-[240px] rounded border border-dashed border-line bg-white p-3 text-center text-black" dir="rtl">
          <p className="text-sm font-bold">{form.storeName}</p>
          <p className="num text-[10px]">هاتف: {form.storePhone}</p>
          <p className="text-[10px]">{form.storeAddress}</p>
          <div className="my-2 border-t border-dashed border-black/40" />
          <p className="text-[9px] leading-relaxed">{form.receiptFooter}</p>
        </div>
      </div>
    </div>
  );
}

/* ==================== الأمان — تغيير كلمة المرور ==================== */

function SecurityTab() {
  const isDemo = useAuthStore((s) => s.isDemoMode);
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [busy, setBusy] = useState(false);

  const changePassword = async () => {
    if (newPass.length < 8) {
      toast.error('كلمة المرور 8 أحرف على الأقل');
      return;
    }
    if (newPass !== confirmPass) {
      toast.error('التأكيد لا يطابق كلمة المرور');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPass });
      if (error) throw new Error(error.message);
      toast.success('تغيّرت كلمة المرور — استعملها في الدخول القادم على كل جهاز');
      setNewPass('');
      setConfirmPass('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <h3 className="mb-1 text-sm font-bold">تغيير كلمة المرور</h3>
      <p className="mb-3 text-[11px] leading-relaxed text-muted">
        تُطبَّق فورًا على حسابك السحابي — الدخول القادم على أي جهاز يستعملها.
      </p>
      {isDemo ? (
        <p className="rounded-md bg-warn/10 px-3 py-2 text-[11px] text-warn">
          الوضع التجريبي المحلي بلا كلمة مرور — تغييرها يتطلب الدخول السحابي.
        </p>
      ) : (
        <div className="space-y-3">
          <Field label="كلمة المرور الجديدة *" hint="8 أحرف على الأقل — مزيج حروف وأرقام أقوى">
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              dir="ltr"
              className={inputCls}
            />
          </Field>
          <Field label="تأكيد كلمة المرور *" error={confirmPass && newPass !== confirmPass ? 'التأكيد لا يطابق' : undefined}>
            <input
              type="password"
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              dir="ltr"
              className={inputCls}
            />
          </Field>
          <button
            type="button"
            onClick={() => void changePassword()}
            disabled={busy || newPass.length < 8 || newPass !== confirmPass}
            className="flex h-9 w-full items-center justify-center rounded-md bg-primary text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            تحديث كلمة المرور
          </button>
        </div>
      )}
    </div>
  );
}

/* ==================== البيانات والنسخ الاحتياطي + الاستعادة ==================== */

function DataTab() {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const exportBackup = async () => {
    setBusy(true);
    try {
      const [p, c, s, sa, pu, py, cat, prof, sm] = await Promise.all([
        db.products.toArray(),
        db.clients.toArray(),
        db.suppliers.toArray(),
        db.sales.toArray(),
        db.purchases.toArray(),
        db.payments.toArray(),
        db.categories.toArray(),
        db.profiles.toArray(),
        db.stock_moves.toArray(),
      ]);
      const backup = {
        version: 2,
        exported_at: new Date().toISOString(),
        data: {
          products: p,
          clients: c,
          suppliers: s,
          sales: sa,
          purchases: pu,
          payments: py,
          categories: cat,
          profiles: prof,
          stock_moves: sm,
        },
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `qalaa-phone-backup-${todayKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('تم تصدير النسخة الاحتياطية بنجاح — احفظها في مكانين على الأقل');
    } finally {
      setBusy(false);
    }
  };

  /** الاستعادة الآمنة: تحقق المخطط ثم مسح وإعادة بناء ذرية — الحلقة مغلقة أخيرًا (المجلس) */
  const restoreBackup = async (file: File) => {
    setBusy(true);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        (parsed as { version?: number }).version !== 2 ||
        typeof (parsed as { data?: unknown }).data !== 'object'
      ) {
        throw new Error('ملف غير صالح — النسخ يجب أن تكون بإصدار 2 من قلعة فون');
      }
      const data = (parsed as { data: Record<string, unknown[]> }).data;
      const nowIso = new Date().toISOString();

      const validateAndStamp = <T extends { id: string; sync_status?: string; updated_at?: string }>(
        rows: unknown,
        tableName: string,
      ): T[] => {
        if (!Array.isArray(rows)) throw new Error(`الجدول ${tableName} غائب أو تالف في الملف`);
        return rows.map((r, idx) => {
          if (typeof r !== 'object' || r === null || typeof (r as { id?: unknown }).id !== 'string' || !(r as { id: string }).id) {
            throw new Error(`صف غير صالح في ${tableName} (#${idx + 1})`);
          }
          const rec = r as T;
          return {
            ...rec,
            updated_at: nowIso,
            sync_status: rec.sync_status === 'deleted' ? 'deleted' : 'pending',
          };
        });
      };

      const productsRows = validateAndStamp(data.products, 'products');
      const clientsRows = validateAndStamp(data.clients, 'clients');
      const suppliersRows = validateAndStamp(data.suppliers, 'suppliers');
      const salesRows = validateAndStamp(data.sales, 'sales');
      const purchasesRows = validateAndStamp(data.purchases, 'purchases');
      const paymentsRows = validateAndStamp(data.payments, 'payments');
      const categoriesRows = validateAndStamp(data.categories, 'categories');
      const profilesRows = validateAndStamp(data.profiles, 'profiles');
      const stockMovesRows = Array.isArray(data.stock_moves)
        ? validateAndStamp(data.stock_moves, 'stock_moves')
        : [];

      // الكتابة الذرية: مسح الكل وإعادة البناء — وكل الصفوف تُوسم pending للرفع السحابي
      await db.transaction(
        'rw',
        [
          db.products,
          db.clients,
          db.suppliers,
          db.sales,
          db.purchases,
          db.payments,
          db.categories,
          db.profiles,
          db.stock_moves,
        ],
        async () => {
          await Promise.all([
            db.products.clear(),
            db.clients.clear(),
            db.suppliers.clear(),
            db.sales.clear(),
            db.purchases.clear(),
            db.payments.clear(),
            db.categories.clear(),
            db.profiles.clear(),
            db.stock_moves.clear(),
          ]);
          await db.products.bulkPut(productsRows as never[]);
          await db.clients.bulkPut(clientsRows as never[]);
          await db.suppliers.bulkPut(suppliersRows as never[]);
          await db.sales.bulkPut(salesRows as never[]);
          await db.purchases.bulkPut(purchasesRows as never[]);
          await db.payments.bulkPut(paymentsRows as never[]);
          await db.categories.bulkPut(categoriesRows as never[]);
          await db.profiles.bulkPut(profilesRows as never[]);
          if (stockMovesRows.length > 0) await db.stock_moves.bulkPut(stockMovesRows as never[]);
        },
      );
      toast.success('استُعيدت النسخة كاملة ووُسمت للمزامنة — سيعاد تحميل التطبيق');
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'فشل الاستعادة — الملف غير صالح');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const onFilePicked = (f: File | undefined) => {
    if (!f) return;
    setPendingFile(f);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold">
          <Database className="h-4 w-4 text-primary" /> البيانات المحلية (IndexedDB)
        </h3>
        <p className="text-[11px] leading-relaxed text-muted">
          يعمل نظام قلعة فون بمبدأ Offline-First: كل شيء يُحفظ محليًا في متصفحك فورًا، والمزامنة
          السحابية تنسخه بين أجهزتك عند توفر الإنترنت.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold">
              <FileDown className="h-4 w-4 text-profit" /> تصدير نسخة احتياطية (JSON v2)
            </h4>
            <p className="mb-2 text-[11px] text-muted">
              ملف شامل للجداول الثمانية — احفظه في مكانين على الأقل.
            </p>
            <button
              type="button"
              onClick={() => void exportBackup()}
              disabled={busy}
              className="flex w-full items-center justify-center gap-1 rounded bg-profit/10 px-3 py-1.5 text-xs font-semibold text-profit transition-colors hover:bg-profit/20 disabled:opacity-50"
            >
              <FileDown className="h-3.5 w-3.5" /> تحميل النسخة الاحتياطية
            </button>
          </div>
          <div className="rounded-lg border border-line bg-bg p-3.5">
            <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold">
              <FileUp className="h-4 w-4 text-warn" /> استعادة نسخة (يستبدل المحلي كاملًا)
            </h4>
            <p className="mb-2 text-[11px] text-muted">
              تحقق صارم من الملف ثم كتابة ذرية — الجداول الثمانية كلها تُستبدل بمحتوى النسخة.
            </p>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => onFilePicked(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={busy}
              className="flex w-full items-center justify-center gap-1 rounded bg-warn/10 px-3 py-1.5 text-xs font-semibold text-warn transition-colors hover:bg-warn/20 disabled:opacity-50"
            >
              <FileUp className="h-3.5 w-3.5" /> اختيار ملف النسخة
            </button>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirming}
        onCancel={() => {
          setConfirming(false);
          setPendingFile(null);
        }}
        onConfirm={() => pendingFile && void restoreBackup(pendingFile)}
        busy={busy}
        title="استعادة نسخة احتياطية"
        body="سيُستبدل محتوى القاعدة المحلية كاملًا (الجداول الثمانية) بمحتوى ملف النسخة داخل معاملة ذرية. هل تريد المتابعة؟"
        confirmLabel="استعادة"
      />
    </div>
  );
}

/* ==================== المزامنة السحابية ==================== */

function SyncTab() {
  const status = useSyncStore((s) => s.status);
  const lastSyncedAt = useSyncStore((s) => s.lastSyncedAt);
  const errorMessage = useSyncStore((s) => s.errorMessage);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const syncNow = useSyncStore((s) => s.syncNow);
  const [busy, setBusy] = useState(false);

  const statusText =
    status === 'syncing'
      ? 'جارٍ المزامنة…'
      : status === 'error'
        ? 'خطأ في المزامنة'
        : status === 'offline'
          ? 'أوفلاين — محفوظ محليًا'
          : pendingCount > 0
            ? `بانتظار المزامنة (${pendingCount})`
            : 'متزامن';

  const tone =
    status === 'error'
      ? 'text-debt'
      : status === 'offline'
        ? 'text-muted'
        : pendingCount > 0
          ? 'text-warn'
          : 'text-profit';

  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <h3 className="mb-3 text-sm font-bold">المزامنة السحابية (Supabase)</h3>

      <div className="flex items-center justify-between rounded-lg border border-line bg-bg px-3.5 py-3">
        <div>
          <p className={cn('text-sm font-bold', tone)}>{statusText}</p>
          <p className="num mt-0.5 text-[11px] text-muted">
            آخر مزامنة:{' '}
            {lastSyncedAt
              ? new Intl.DateTimeFormat('ar-DZ', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(new Date(lastSyncedAt))
              : 'لم تتم بعد'}
          </p>
          {errorMessage && <p className="mt-1 text-[11px] text-debt">{errorMessage}</p>}
        </div>
        <button
          type="button"
          onClick={() => {
            setBusy(true);
            void syncNow().finally(() => setBusy(false));
          }}
          disabled={busy || status === 'syncing'}
          className="flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          <RefreshCw className={cn('h-4 w-4', status === 'syncing' && 'animate-spin')} /> مزامنة الآن
        </button>
      </div>

      <ul className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-muted">
        <li>• الرفع: كل سجل معدّل محليًا (pending) يُرفع تلقائيًا بترتيب التبعيات.</li>
        <li>• السحب: ما تعديله من جهاز آخر يُجلب ويُدمج حسب الأحدث (LWW)، والأرصدة تُعاد احتسابها من الدفتر.</li>
        <li>• الديون والفواتير المحذوفة تُطهَّر بأمان، ورقم الفاتورة الفريد محمي بفهرس جزئي.</li>
      </ul>
    </div>
  );
}

/* ==================== فريق العمل (المدير فقط) ==================== */

interface AssistantRow {
  id: string;
  full_name: string;
  role: string;
  is_active: boolean;
}

function TeamTab() {
  const profiles = useLiveQuery(() => db.profiles.toArray(), [], []);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const assistants: AssistantRow[] = profiles
    .filter((p) => p.role !== 'admin')
    .map((p) => ({ id: p.id, full_name: p.full_name, role: p.role, is_active: p.is_active }));

  const addAssistant = async () => {
    setBusy(true);
    try {
      const secondary = createSecondaryClient();
      if (!secondary) throw new Error('خدمة Supabase غير مهيأة');
      const { data, error } = await secondary.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: name.trim() } },
      });
      if (error) throw new Error(error.message);
      if (!data.user) throw new Error('تعذر إنشاء الحساب');

      // الملف الشخصي عبر الطبقة الموحدة — يُنشأ محليًا مفعّلًا ثم يُرفع فورًا للسحابة
      await upsertProfile({
        id: data.user.id,
        full_name: name.trim(),
        role: 'assistant',
        is_active: true,
      });
      await useSyncStore.getState().syncNow();
      if (!data.session) {
        toast.info(
          `سُجّل «${name.trim()}» ورُفع تفعيله — إذا كان تأكيد البريد مفعّلًا في Supabase فعليه تأكيد بريده أولًا`,
        );
      } else {
        toast.success(`أُضيف المساعد «${name.trim()}» وفُعّل حسابه فورًا`);
      }
      setName('');
      setEmail('');
      setPassword('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (a: AssistantRow) => {
    setBusy(true);
    try {
      await setProfileActive(a.id, !a.is_active);
      toast.success(a.is_active ? `عُطّل «${a.full_name}»` : `فُعّل «${a.full_name}»`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-1 flex items-center gap-1.5 text-sm font-bold">
          <UserPlus className="h-4 w-4 text-primary" /> إضافة مساعد جديد
        </h3>
        <p className="mb-3 text-[11px] leading-relaxed text-muted">
          المساعد يعمل على نقطة البيع ويضيف العملاء والدفعات — أسعار الشراء والأرباح مخفية عنه
          نهائيًا (وضع الخصوصية مفروض)، ولا يرى حسابات الموردين.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم الكامل" className={inputCls} />
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            dir="ltr"
            placeholder="assistant@example.com"
            className={cn(inputCls, 'num')}
          />
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            dir="ltr"
            placeholder="كلمة المرور"
            className={inputCls}
          />
        </div>
        <button
          type="button"
          onClick={() => void addAssistant()}
          disabled={busy || !name.trim() || !email.trim() || password.length < 6}
          className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-primary text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          إنشاء حساب المساعد
        </button>
        {!isSupabaseConfigured && (
          <p className="mt-2 text-[11px] text-warn">يتطلب السحابة — اضبط مفاتيح Supabase في .env أولًا.</p>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-2 text-sm font-bold">الفريق الحالي</h3>
        {assistants.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">لا مساعدين بعد — أضف الأول فوق.</p>
        ) : (
          <ul className="divide-y divide-line">
            {assistants.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold">{a.full_name}</p>
                  <p className={cn('text-[11px] font-medium', a.is_active ? 'text-profit' : 'text-debt')}>
                    {a.is_active ? 'مفعّل — يستطيع العمل' : 'موقوف — لا يدخل'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleActive(a)}
                  disabled={busy}
                  className={cn(
                    'flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-semibold transition-colors disabled:opacity-50',
                    a.is_active
                      ? 'border-warn/40 bg-warn/10 text-warn hover:bg-warn/20'
                      : 'border-profit/40 bg-profit/10 text-profit hover:bg-profit/20',
                  )}
                >
                  {a.is_active ? (
                    <>
                      <Pause className="h-3.5 w-3.5" /> تعطيل
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" /> تفعيل
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
