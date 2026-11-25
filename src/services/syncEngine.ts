import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { db, countPendingSync, type SyncStatus } from '../db/dexie';
import { recomputeClientDebt, recomputeProductStock, recomputeSupplierBalance } from '../db/ops';
import { useAuthStore } from '../stores/auth';

export type SyncState = 'synced' | 'syncing' | 'pending' | 'offline' | 'error';

export type SyncTableName =
  | 'categories'
  | 'suppliers'
  | 'products'
  | 'stock_moves'
  | 'clients'
  | 'sales'
  | 'purchases'
  | 'payments'
  | 'audit_logs'
  | 'profiles';

export interface RemoteSyncRow {
  id: string;
  updated_at?: string;
  server_updated_at?: string;
  sync_status: SyncStatus;
  [key: string]: unknown;
}

/**
 * دمج صفوف السحب بأمان — لا يدهس العمل المحلي غير المرفوع (pending/deleted)
 * ولا يطبّق الحذف البعيد على صف محلي معدّل محليًا.
 * مُصدّرة للاختبار الآلي.
 */
export async function applyPulledRows(
  tableName: SyncTableName,
  remoteRows: RemoteSyncRow[],
): Promise<{ applied: number; maxServerTs: string | null }> {
  const tableObj = (
    db as unknown as Record<
      string,
      {
        get: (id: string) => Promise<{ updated_at?: string; sync_status?: SyncStatus } | undefined>;
        put: (row: unknown) => Promise<unknown>;
        delete: (id: string) => Promise<unknown>;
      }
    >
  )[tableName];

  if (!tableObj) return { applied: 0, maxServerTs: null };

  let applied = 0;
  let maxServerTs: string | null = null;

  for (const raw of remoteRows) {
    const serverTs = raw.server_updated_at;
    if (typeof serverTs === 'string' && (!maxServerTs || serverTs > maxServerTs)) {
      maxServerTs = serverTs;
    }

    const { server_updated_at: _srv, ...row } = raw;
    const local = await tableObj.get(row.id);

    // الحماية الحاسمة: لا تدهس أي سجل محلي غير مزامن (pending أو deleted)
    if (local && (local.sync_status === 'pending' || local.sync_status === 'deleted')) {
      continue;
    }

    if (row.sync_status === 'deleted') {
      if (local && (!local.updated_at || !row.updated_at || row.updated_at >= local.updated_at)) {
        await tableObj.delete(row.id);
        applied += 1;
      }
    } else if (!local || !local.updated_at || (row.updated_at && row.updated_at >= local.updated_at)) {
      await tableObj.put({ ...row, sync_status: 'synced' as SyncStatus });
      applied += 1;
    }
  }

  return { applied, maxServerTs };
}

interface SyncStoreState {
  status: SyncState;
  lastSyncedAt: string | null;
  pendingCount: number;
  isOnline: boolean;
  errorMessage: string | null;
  setPendingCount: (count: number) => void;
  resetWatermark: () => void;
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

      resetWatermark: () => set({ lastSyncedAt: null, status: 'synced', errorMessage: null }),

      syncNow: async () => {
        const { status, isOnline } = get();
        if (status === 'syncing') return;
        if (!isOnline) {
          set({ status: 'offline' });
          return;
        }

        if (!isSupabaseConfigured) {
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
          const lastSync = get().lastSyncedAt;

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

          const role = useAuthStore.getState().role;
          const isAdmin = role === 'admin';

          async function pushTable<T extends { id: string; sync_status: SyncStatus }>(
            table: SyncTableName,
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
          // 1. الرفع (PUSH) — بترتيب التبعيات + احترام صلاحيات المساعد
          // ============================================================
          if (isAdmin) {
            await pushTable(
              'categories',
              await db.categories.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
            );
            await pushTable(
              'suppliers',
              await db.suppliers.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
            );
            await pushTable(
              'products',
              await db.products.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
            );
          }

          await pushTable(
            'clients',
            await db.clients.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
          );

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
              for (const s of retagged) {
                if (s.sync_status !== 'deleted') {
                  await db.sales.update(s.id, { invoice_number: s.invoice_number });
                }
              }
            }
            if (salesResult.error) throw new Error(`خطأ مزامنة المبيعات: ${salesResult.error.message}`);
            for (const s of pendingSales) {
              if (s.sync_status === 'deleted') {
                await db.sales.delete(s.id);
              } else {
                await db.sales.update(s.id, { sync_status: 'synced' });
              }
            }
          }

          if (isAdmin) {
            await pushTable(
              'purchases',
              await db.purchases.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
            );
          }

          await pushTable(
            'payments',
            await db.payments.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
          );
          await pushTable(
            'stock_moves',
            await db.stock_moves.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
          );
          await pushTable(
            'audit_logs',
            await db.audit_logs.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
          );
          if (isAdmin) {
            await pushTable(
              'profiles',
              await db.profiles.where('sync_status').anyOf(['pending', 'deleted']).toArray(),
            );
          }

          // ============================================================
          // 2. السحب (PULL) — طابع الخادم الحقيقي server_updated_at
          // ============================================================
          const tablesToPull: SyncTableName[] = isAdmin
            ? [
                'categories',
                'suppliers',
                'products',
                'stock_moves',
                'clients',
                'sales',
                'purchases',
                'payments',
                'audit_logs',
                'profiles',
              ]
            : ['categories', 'products', 'stock_moves', 'clients', 'sales', 'payments', 'profiles'];

          let pullFailures = 0;
          let pulledRows = 0;
          let newestServerTs = lastSync;

          for (const tableName of tablesToPull) {
            let query = supabase.from(tableName).select('*');
            if (lastSync) {
              query = query.gt('server_updated_at', lastSync);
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
              const { applied, maxServerTs } = await applyPulledRows(
                tableName,
                remoteRows as RemoteSyncRow[],
              );
              pulledRows += applied;
              if (maxServerTs && (!newestServerTs || maxServerTs > newestServerTs)) {
                newestServerTs = maxServerTs;
              }
            }
          }

          // ============================================================
          // 3. إعادة احتساب الأرصدة والمخزون من الدفاتر بعد أي سحب
          // ============================================================
          if (pulledRows > 0) {
            const [clients, products, suppliers] = await Promise.all([
              db.clients.toArray(),
              db.products.toArray(),
              isAdmin ? db.suppliers.toArray() : Promise.resolve([]),
            ]);
            for (const c of clients) {
              if (c.sync_status !== 'deleted') await recomputeClientDebt(c.id, true);
            }
            for (const p of products) {
              if (p.sync_status !== 'deleted') await recomputeProductStock(p.id, true);
            }
            for (const s of suppliers) {
              if (s.sync_status !== 'deleted') await recomputeSupplierBalance(s.id, true);
            }
          }

          const remainingPending = await countPendingSync();
          set({
            status: remainingPending > 0 ? 'pending' : 'synced',
            lastSyncedAt: pullFailures === 0 ? newestServerTs : lastSync,
            pendingCount: remainingPending,
            errorMessage: pullFailures > 0 ? `تعذر سحب ${pullFailures} جدول — سيعاد المحاولة` : null,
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
    void useSyncStore.getState().syncNow();
  };

  const handleOffline = () => {
    useSyncStore.setState({ isOnline: false, status: 'offline' });
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  const interval = setInterval(() => {
    if (navigator.onLine && isSupabaseConfigured && document.visibilityState === 'visible') {
      void useSyncStore.getState().syncNow();
    }
  }, 60_000);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    clearInterval(interval);
  };
}
