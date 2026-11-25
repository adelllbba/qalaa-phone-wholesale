/**
 * قاعدة البيانات المحلية (Offline-First) — Dexie v4
 * العقد مع supabase/schema.sql: نفس الحقول، UUID، updated_at، sync_status.
 *
 * قواعد invariant موثّقة (تُفرض في db/ops.ts):
 * - الأرصدة المشتقة (total_debt / total_balance / remaining_amount / stock_qty) تُكتب
 *   عبر مسار واحد فقط داخل db.transaction — لا كتابة يدوية متفرقة.
 * - الحذف = tombstone (sync_status='deleted')، لا مسح فعلي قبل المزامنة.
 * - كل جدول يحمل updated_at — شرط مقارنة last-write-wins.
 */
import Dexie, { type EntityTable } from 'dexie';

export type SyncStatus = 'synced' | 'pending' | 'deleted';
export type Role = 'admin' | 'assistant';
export type PaymentEntityType = 'client' | 'supplier';

export interface Profile {
  id: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface Category {
  id: string;
  name: string;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  notes: string;
  total_balance: number;
  /** الرصيد الافتتاحي عند الإنشاء — يُعرض في كشف الحساب ويخدم إعادة الاحتساب */
  opening_balance?: number;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface Client {
  id: string;
  name: string;
  shop_name: string;
  phone: string;
  whatsapp: string;
  credit_limit: number;
  total_debt: number;
  /** الرصيد الافتتاحي عند الإنشاء — يُعرض في كشف الحساب */
  opening_balance?: number;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  category_id: string | null;
  supplier_id: string | null;
  specs: Record<string, string>;
  cost_price: number;
  wholesale_price: number;
  min_price: number;
  stock_qty: number;
  units_per_carton: number;
  min_stock_alert: number;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface SaleItem {
  /** منتج من الكتالوج — null = سطر يدوي (صنف حرة بلا مخزون) */
  product_id: string | null;
  name: string;
  /** الكميات تُخزَّن بالقطع دائمًا */
  qty: number;
  unit_price: number;
  unit_cost: number;
  /** عدد الكراتين كما بِيعت (اختياري — للعرض والطباعة) */
  qty_cartons?: number;
}

export interface Sale {
  id: string;
  invoice_number: string;
  client_id: string | null;
  /** اسم عميل نقدي مُدخل يدويًا — يظهر في الوصل والطباعة والواتساب */
  client_name?: string;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  total: number;
  paid_amount: number;
  remaining_amount: number;
  profit: number;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface Payment {
  id: string;
  entity_type: PaymentEntityType;
  entity_id: string;
  amount: number;
  note: string;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
}

export interface PurchaseItem {
  product_id: string;
  name: string;
  /** الكميات تُخزَّن بالقطع دائمًا — الكراتين سجلّ عرض فقط */
  qty: number;
  unit_cost: number;
  /** عدد الكراتين كما أدخله المستخدم (اختياري — للعرض والتاريخ) */
  qty_cartons?: number;
}

export interface Purchase {
  id: string;
  supplier_id: string | null;
  items: PurchaseItem[];
  total: number;
  paid_amount: number;
  remaining_amount: number;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
}

export type StockMoveReason =
  | 'opening'
  | 'purchase'
  | 'sale'
  | 'adjust'
  | 'sale_reversal'
  | 'purchase_reversal';

/** دفتر حركات المخزون الإلحاقي — يمنع تضييع خصومات الأجهزة المتعددة في LWW */
export interface StockMove {
  id: string;
  product_id: string;
  delta: number;
  reason: StockMoveReason;
  ref_id: string | null;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
}

/** سجل التدقيق — يوثّق الحذف والتعديلات الحساسة (الفاعل + التاريخ + التفاصيل) */
export interface AuditLog {
  id: string;
  actor_id: string;
  actor_role: Role;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
}

/** UUID — randomUUID متاح في السياق الآمن فقط (PWA = HTTPS/localhost)، مع بديل احتياطي للـ LAN dev */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** طابع كتابة موحّد لكل تعديل — sync_status يبدأ pending دائمًا */
export function stamp() {
  return { updated_at: new Date().toISOString(), sync_status: 'pending' as SyncStatus };
}

type QalaaDB = Dexie & {
  profiles: EntityTable<Profile, 'id'>;
  categories: EntityTable<Category, 'id'>;
  products: EntityTable<Product, 'id'>;
  suppliers: EntityTable<Supplier, 'id'>;
  clients: EntityTable<Client, 'id'>;
  sales: EntityTable<Sale, 'id'>;
  payments: EntityTable<Payment, 'id'>;
  purchases: EntityTable<Purchase, 'id'>;
  stock_moves: EntityTable<StockMove, 'id'>;
  audit_logs: EntityTable<AuditLog, 'id'>;
};

export const db = new Dexie('qalaa-phone') as QalaaDB;

// المفاتيح الأساسية = UUID نصّي (id وليس ++id) — مطابقة 1:1 مع Supabase
db.version(1).stores({
  profiles: 'id, role, is_active',
  categories: 'id, name, updated_at, sync_status',
  products: 'id, name, sku, category_id, supplier_id, stock_qty, updated_at, sync_status',
  suppliers: 'id, name, phone, updated_at, sync_status',
  clients: 'id, name, phone, updated_at, sync_status',
  sales: 'id, invoice_number, client_id, created_at, updated_at, sync_status',
  payments: 'id, entity_type, entity_id, created_at, updated_at, sync_status',
  purchases: 'id, supplier_id, created_at, updated_at, sync_status',
});

// الإصدار 2: فهرسة sync_status على profiles — يشترطها رفع الملفات الشخصية في المزامنة
db.version(2).stores({
  profiles: 'id, role, is_active, updated_at, sync_status',
});

// الإصدار 3: دفتر حركات المخزون الإلحاقي + سجل التدقيق
db.version(3)
  .stores({
    stock_moves: 'id, product_id, ref_id, created_at, updated_at, sync_status',
    audit_logs: 'id, actor_id, entity_type, entity_id, created_at, updated_at, sync_status',
  })
  .upgrade(async (tx) => {
    const products = await tx.table('products').toArray();
    const nowIso = new Date().toISOString();
    const moves: StockMove[] = [];
    for (const p of products as Product[]) {
      if (p.sync_status !== 'deleted' && p.stock_qty > 0) {
        moves.push({
          id: newId(),
          product_id: p.id,
          delta: p.stock_qty,
          reason: 'opening',
          ref_id: null,
          created_at: nowIso,
          updated_at: nowIso,
          sync_status: 'pending',
        });
      }
    }
    if (moves.length > 0) {
      await tx.table('stock_moves').bulkAdd(moves);
    }
  });

/** عدد السجلات المعلّقة المزامنة (شاملة tombstones وprofiles) — يغذّي حبة الحالة في الهيدر */
export async function countPendingSync(): Promise<number> {
  const tables = [
    db.categories,
    db.products,
    db.suppliers,
    db.clients,
    db.sales,
    db.payments,
    db.purchases,
    db.stock_moves,
    db.audit_logs,
    db.profiles,
  ];
  const counts = await Promise.all(
    tables.map((t) => t.where('sync_status').anyOf(['pending', 'deleted']).count()),
  );
  return counts.reduce((a, b) => a + b, 0);
}
