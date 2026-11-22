import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { db, countPendingSync, type SyncStatus } from '../db/dexie';

/** أسماء الجداول الثمانية القابلة للمزامنة */
type SyncTableName =
  | 'categories'
  | 'suppliers'
  | 'products'
  | 'clients'
  | 'sales'
  | 'purchases'
  | 'payments'
  | 'profiles';
import { recomputeClientDebt, recomputeSupplierBalance } from '../db/ops';

export type SyncState = 'synced' | 'syncing' | 'pending' | 'offline' | 'error';

interface SyncStoreState {
  status: SyncState;
  lastSyncedAt: string | null;
  pendingCount: number;
  isOnline: boolean;
  errorMessage: string | null;
  setPendingCount: (count: number) => void;
  syncNow: () => Promise<void>;
}

export const useSyncStore = create<SyncStoreState>()(
  persist(
    (set, get) => ({
      status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
      lastSyncedAt: null,
      pendingCount: 0,
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      errorMessage: null,

      setPendingCount: (pendingCount: number) => {
        const { isOnline, status } = get();
        if (!isOnline) {
          set({ pendingCount, status: 'offline' });
        } else if (status !== 'syncing') {
          set({ pendingCount, status: pendingCount > 0 ? 'pending' : 'synced' });
        } else {
          set({ pendingCount });
        }
      },

      syncNow: async () => {
        const { status, isOnline } = get();
        if (status === 'syncing') return;
        if (!isOnline) {
          set({ status: 'offline' });
          return;
        }

        if (!isSupabaseConfigured) {
          // وضع مستقل بلا سحابة — عدّاد محلي فقط
          const pending = await countPendingSync();
          set({
            pendingCount: pending,
            status: pending > 0 ? 'pending' : 'synced',
            errorMessage: null,
          });
          return;
        }

        set({ status: 'syncing', errorMessage: null });

        try {
          const syncTimestamp = new Date().toISOString();
          const lastSync = get().lastSyncedAt;

          // بوابة المصادقة: بلا جلسة سحابية لا يرفع شيء (RLS سيرفضه)
          const { data: sessionData } = await supabase.auth.getSession();
          if (!sessionData.session) {
            const pending = await countPendingSync();
            set({
              status: pending > 0 ? 'pending' : 'synced',
              pendingCount: pending,
              errorMessage: 'سجّل الدخول لتفعيل المزامنة السحابية',
            });
            return;
          }

          /** رفع جدول واحد: الحمولة تحترم tombstone، والنجاح يطبّه محليًا */
          async function pushTable<T extends { id: string; sync_status: SyncStatus }>(
            table: 'categories' | 'suppliers' | 'products' | 'clients' | 'sales' | 'purchases' | 'payments' | 'profiles',
            rows: T[],
          ): Promise<void> {
            if (rows.length === 0) return;
            const payload = rows.map((r) => ({
              ...r,
              sync_status: r.sync_status === 'deleted' ? ('deleted' as const) : ('synced' as const),
            }));
            const { error } = await supabase.from(table).upsert(payload);
            if (error) throw new Error(`خطأ مزامنة ${table}: ${error.message}`);
            for (const r of rows) {
              if (r.sync_status === 'deleted') {
                await db[table].delete(r.id);
              } else {
                await db[table].update(r.id, { sync_status: 'synced' });
              }
            }
          }

          // ============================================================
          // 1. الرفع (PUSH) — بترتيب التبعيات
          // عزل الفشل لكل جدول (المجلس): فشل جدول لا يحجب بقية الرفع ولا السحب —
          // الإخفاقات تُجمَع وتُعرض، والصفوف الفاشلة تبقى pending لإعادة المحاولة
          // ============================================================
          const pushFailures: string[] = [];

          const pendingOf = async (t: SyncTableName) =>
            db[t].where('sync_status').anyOf(['pending', 'deleted']).toArray();

          const tryPush = async (table: SyncTableName): Promise<void> => {
            try {
              const rows = await pendingOf(table);
              await pushTable(table as 'categories' | 'suppliers' | 'products' | 'clients' | 'sales' | 'purchases' | 'payments' | 'profiles', rows as never[]);
            } catch (e) {
              pushFailures.push(`${table}: ${e instanceof Error ? e.message : 'خطأ'}`);
              if (import.meta.env.DEV) console.warn(`فشل رفع ${table}:`, e);
            }
          };

          await tryPush('categories');
          await tryPush('suppliers');
          await tryPush('products');
          await tryPush('clients');
          // المبيعات: مع مطاردة تصادم فهرس uq_sales_invoice_active بين الأجهزة —
          // لاحقة عشوائية على رقم الفاتورة ثم إعادة رفع واحدة (مراجعة ما قبل النشر HIGH)
          // حسم فشل الرفع (تدقيق مستقل حرج): لا وسم synced ولا حذف tombstone إلا بعد نجاح
          const pendingSales = await db.sales.where('sync_status').anyOf(['pending', 'deleted']).toArray();
          if (pendingSales.length > 0) {
            const salesPayload = pendingSales.map((s) => ({
              ...s,
              sync_status: s.sync_status === 'deleted' ? ('deleted' as const) : ('synced' as const),
            }));
            let salesResult = await supabase.from('sales').upsert(salesPayload);
            if (salesResult.error && /duplicate|unique/i.test(salesResult.error.message)) {
              const retagged = salesPayload.map((s) => ({
                ...s,
                invoice_number:
                  s.sync_status === 'deleted'
                    ? s.invoice_number
                    : `${s.invoice_number}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
              }));
              salesResult = await supabase.from('sales').upsert(retagged);
              // الأرقام المحلية تُحدَّث فقط بعد نجاح الرفع الفعلي
              if (!salesResult.error) {
                for (const s of retagged) {
                  if (s.sync_status !== 'deleted') {
                    await db.sales.update(s.id, { invoice_number: s.invoice_number });
                  }
                }
              }
            }
            if (salesResult.error) {
              // الفشل: الصفوف تبقى pending/deleted — دليل إعادة المحاولة لا يُمحى
              pushFailures.push(`sales: ${salesResult.error.message}`);
            } else {
              for (const s of pendingSales) {
                if (s.sync_status === 'deleted') {
                  await db.sales.delete(s.id);
                } else {
                  await db.sales.update(s.id, { sync_status: 'synced' });
                }
              }
            }
          }
          await tryPush('purchases');
          await tryPush('payments');
          await tryPush('profiles');

          // ============================================================
          // 2. السحب (PULL) — حرس الطابع المائي: لا تقدم مع أي فشل
          // ============================================================
          const tablesToPull = [
            'categories',
            'suppliers',
            'products',
            'clients',
            'sales',
            'purchases',
            'payments',
            'profiles',
          ] as const;
          let pullFailures = 0;
          let pulledRows = 0;

          for (const tableName of tablesToPull) {
            let query = supabase.from(tableName).select('*');
            if (lastSync) {
              query = query.gt('updated_at', lastSync);
            }

            const { data: remoteRows, error: pullErr } = await query;
            if (pullErr) {
              pullFailures += 1;
              if (import.meta.env.DEV) {
                console.warn(`تحذير أثناء سحب ${tableName}:`, pullErr.message);
              }
              continue;
            }

            if (remoteRows && remoteRows.length > 0) {
              pulledRows += remoteRows.length;
              const tableObj = (db as unknown as Record<string, {
                get: (id: string) => Promise<{ updated_at: string } | undefined>;
                put: (row: unknown) => Promise<unknown>;
                delete: (id: string) => Promise<unknown>;
              }>)[tableName];

              if (tableObj) {
                for (const row of remoteRows) {
                  if (row.sync_status === 'deleted') {
                    await tableObj.delete(row.id);
                  } else {
                    const local = await tableObj.get(row.id);
                    if (!local || !local.updated_at || row.updated_at >= local.updated_at) {
                      await tableObj.put({ ...row, sync_status: 'synced' as SyncStatus });
                    }
                  }
                }
              }
            }
          }

          // ============================================================
          // 3. عودة الأرصدة إلى الدفتر — المستشار: لا توثق الأرصدة المرفوعة
          // بعد سحب مبيعات/دفعات من جهاز آخر، الديون تُعاد احتسابها من السجل
          // ============================================================
          if (pulledRows > 0) {
            const clients = await db.clients.toArray();
            for (const c of clients) {
              if (c.sync_status !== 'deleted') await recomputeClientDebt(c.id);
            }
            const suppliers = await db.suppliers.toArray();
            for (const s of suppliers) {
              if (s.sync_status !== 'deleted') await recomputeSupplierBalance(s.id);
            }
          }

          const remainingPending = await countPendingSync();
          const totalFailures = pullFailures + pushFailures.length;
          set({
            status: remainingPending > 0 ? 'pending' : 'synced',
            // الطابع المائي: يتقدم فقط بعد دورة كاملة بلا أي فشل رفع أو سحب —
            // وإلا تُفوَّت صفوف من الجداول الفاشلة عند المقارنة الزمنية القادمة
            lastSyncedAt: totalFailures === 0 ? syncTimestamp : get().lastSyncedAt,
            pendingCount: remainingPending,
            errorMessage:
              pullFailures > 0
                ? `تعذر سحب ${pullFailures} جدول — سيعاد المحاولة`
                : pushFailures.length > 0
                  ? `فشل رفع: ${pushFailures.length} جدول — سيعاد المحاولة`
                  : null,
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'فشلت المزامنة';
          const remainingPending = await countPendingSync();
          set({
            status: 'error',
            errorMessage: msg,
            pendingCount: remainingPending,
          });
        }
      },
    }),
    {
      name: 'qalaa-sync-engine',
      partialize: (state) => ({ lastSyncedAt: state.lastSyncedAt }),
    },
  ),
);

/** تهيئة مستمعات الشبكة والمزامنة الدورية الخلفية */
export function initSyncListeners(): () => void {
  const handleOnline = () => {
    useSyncStore.setState({ isOnline: true });
    useSyncStore.getState().syncNow();
  };

  const handleOffline = () => {
    useSyncStore.setState({ isOnline: false, status: 'offline' });
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  // مزامنة دورية كل 60 ثانية — فقط عند الاتصال وظهور التبويب (رعاية البطارية)
  const interval = setInterval(() => {
    if (navigator.onLine && isSupabaseConfigured && document.visibilityState === 'visible') {
      useSyncStore.getState().syncNow();
    }
  }, 60_000);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    clearInterval(interval);
  };
}
