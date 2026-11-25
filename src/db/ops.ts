/**
 * طبقة العمليات — المسار الوحيد للكتابة (البناء الكامل: المرحلتان 2+3+5)
 *
 * القواعد المعمارية المفروضة:
 * - كل كتابة تحمل stamp(): updated_at + sync_status='pending'.
 * - الأرصدة المشتقة (total_balance / total_debt / stock_qty) تُكتب داخل
 *   db.transaction('rw') حصرًا.
 * - payments.entity_id متعدد الأشكال — التحقق المرجعي داخل نفس المعاملة.
 * - الحذف الآمن: tombstone + عكس ذري للأرصدة (أمر الخبير، المرحلة 5).
 * - لا `any` — أنواع صارمة في كل توقيع.
 *
 * مراجعات مدمجة: المستشار (سقوف 1e12/1e9، معاملات TOCTOU، تجريد الحقول
 * المشتقة من البقع الحرة، bulkGet، إنذار min_price) + الفحص الأمني.
 */
import {
  db,
  newId,
  stamp,
  type AuditLog,
  type Category,
  type Client,
  type Payment,
  type Product,
  type Purchase,
  type PurchaseItem,
  type Role,
  type Sale,
  type SaleItem,
  type StockMove,
  type Supplier,
} from './dexie';

export interface AuditActor {
  id: string;
  role: Role;
}

const DEFAULT_ACTOR: AuditActor = { id: 'system', role: 'admin' };

async function recordAuditTx(
  actor: AuditActor | undefined,
  action: string,
  entity_type: string,
  entity_id: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  const a = actor ?? DEFAULT_ACTOR;
  const entry: AuditLog = {
    id: newId(),
    actor_id: a.id,
    actor_role: a.role,
    action,
    entity_type,
    entity_id,
    details,
    created_at: now(),
    ...stamp(),
  };
  await db.audit_logs.add(entry);
}

const now = (): string => new Date().toISOString();
export const round2 = (n: number): number => Math.round(n * 100) / 100;

const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const normText = (s: string): string => s.replace(INVISIBLE, '').trim().toLowerCase();

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : 'خطأ غير متوقع';
}

const MONEY_MAX = 1e12;
const QTY_MAX = 1e9;

function assertNum(
  n: number,
  label: string,
  { min = 0, max = MONEY_MAX, integer = false } = {},
): void {
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${label}: قيمة غير صالحة`);
  if (integer && !Number.isInteger(n)) throw new Error(`${label}: يجب أن يكون عددًا صحيحًا`);
}

/* ============================================================
   الأصناف (categories)
   ============================================================ */

export async function createCategory(rawName: string): Promise<Category> {
  const name = rawName.replace(INVISIBLE, '').trim();
  if (!normText(name)) throw new Error('اسم الصنف مطلوب');
  return db.transaction('rw', db.categories, async (): Promise<Category> => {
    const all = await db.categories.toArray();
    const clash = all.some((c) => c.sync_status !== 'deleted' && normText(c.name) === normText(name));
    if (clash) throw new Error('يوجد صنف بنفس الاسم');
    const cat: Category = { id: newId(), name, ...stamp() };
    await db.categories.add(cat);
    return cat;
  });
}

export async function renameCategory(id: string, rawName: string): Promise<void> {
  const name = rawName.replace(INVISIBLE, '').trim();
  await db.transaction('rw', db.categories, async (): Promise<void> => {
    const current = await db.categories.get(id);
    if (!current) throw new Error('الصنف غير موجود');
    const all = await db.categories.toArray();
    const clash = all.some(
      (c) => c.sync_status !== 'deleted' && normText(c.name) === normText(name) && c.id !== id,
    );
    if (clash) throw new Error('يوجد صنف بنفس الاسم');
    await db.categories.put({ ...current, name, ...stamp() });
  });
}

export async function softDeleteCategory(id: string): Promise<void> {
  await db.transaction('rw', db.categories, async (): Promise<void> => {
    const current = await db.categories.get(id);
    if (!current) throw new Error('الصنف غير موجود');
    await db.categories.put({ ...current, ...stamp(), sync_status: 'deleted' });
  });
}

/* ============================================================
   المنتجات (products)
   ============================================================ */

export type ProductDraft = Omit<Product, 'id' | 'updated_at' | 'sync_status'>;
export type ProductPatch = Partial<Omit<Product, 'id' | 'updated_at' | 'sync_status'>>;

function assertProductFields(d: {
  name: string;
  cost_price: number;
  wholesale_price: number;
  min_price: number;
  units_per_carton: number;
  min_stock_alert: number;
}): void {
  if (!d.name.trim()) throw new Error('اسم المنتج مطلوب');
  assertNum(d.cost_price, 'سعر الشراء');
  assertNum(d.wholesale_price, 'سعر الجملة');
  assertNum(d.min_price, 'أقل سعر');
  assertNum(d.units_per_carton, 'الوحدات في الكرطونة', { integer: true, min: 1, max: QTY_MAX });
  assertNum(d.min_stock_alert, 'حد التنبيه', { max: QTY_MAX });
}

async function assertSkuFreeTx(sku: string, excludeId?: string): Promise<void> {
  const clean = sku.trim();
  if (!clean) return;
  const clash = await db.products
    .where('sku')
    .equals(clean)
    .filter((p) => p.sync_status !== 'deleted' && p.id !== excludeId)
    .count();
  if (clash > 0) throw new Error(`رمز المنتج «${clean}» مستخدم مسبقًا`);
}

export async function createProduct(draft: ProductDraft): Promise<Product> {
  assertProductFields(draft);
  assertNum(draft.stock_qty, 'المخزون', { max: QTY_MAX });
  return db.transaction('rw', db.products, db.stock_moves, async (): Promise<Product> => {
    await assertSkuFreeTx(draft.sku);
    const ts = stamp();
    const product: Product = {
      ...draft,
      name: draft.name.replace(INVISIBLE, '').trim(),
      sku: draft.sku.trim(),
      id: newId(),
      ...ts,
    };
    await db.products.add(product);
    if (product.stock_qty > 0) {
      await db.stock_moves.add({
        id: newId(),
        product_id: product.id,
        delta: product.stock_qty,
        reason: 'opening',
        ref_id: null,
        created_at: ts.updated_at,
        ...ts,
      });
    }
    return product;
  });
}

export async function updateProduct(id: string, patch: ProductPatch): Promise<void> {
  await db.transaction('rw', db.products, async (): Promise<void> => {
    const current = await db.products.get(id);
    if (!current) throw new Error('المنتج غير موجود');
    // المخزون يُعدَّل حصرًا عبر adjustStock — لا سبق كتابة قديم يدهسه
    const { stock_qty: _stock, ...rest } = patch;
    const merged: Product = { ...current, ...rest, ...stamp() };
    assertProductFields(merged);
    await assertSkuFreeTx(merged.sku, id);
    await db.products.put(merged);
  });
}

export async function softDeleteProduct(id: string, actor?: AuditActor): Promise<void> {
  await db.transaction('rw', db.products, db.audit_logs, async (): Promise<void> => {
    const current = await db.products.get(id);
    if (!current || current.sync_status === 'deleted') throw new Error('المنتج غير موجود');
    if (current.stock_qty > 0) {
      throw new Error(`لا يمكن حذف «${current.name}» وفيه مخزون (${current.stock_qty} قطعة) — صفّر الكمية أولًا`);
    }
    await db.products.put({ ...current, ...stamp(), sync_status: 'deleted' });
    await recordAuditTx(actor, 'delete_product', 'product', id, { name: current.name });
  });
}

export async function adjustStock(id: string, deltaPieces: number): Promise<number> {
  if (!Number.isFinite(deltaPieces) || deltaPieces === 0) throw new Error('الكمية غير صالحة');
  if (!Number.isInteger(deltaPieces) || Math.abs(deltaPieces) > QTY_MAX)
    throw new Error('الكمية يجب أن تكون قطعًا صحيحة');
  return db.transaction('rw', db.products, db.stock_moves, async (): Promise<number> => {
    const p = await db.products.get(id);
    if (!p || p.sync_status === 'deleted') throw new Error('المنتج غير موجود');
    const newQty = Math.max(0, p.stock_qty + deltaPieces);
    const actualDelta = newQty - p.stock_qty;
    const ts = stamp();
    await db.products.put({ ...p, stock_qty: newQty, ...ts });
    if (actualDelta !== 0) {
      await db.stock_moves.add({
        id: newId(),
        product_id: p.id,
        delta: actualDelta,
        reason: 'adjust',
        ref_id: null,
        created_at: ts.updated_at,
        ...ts,
      });
    }
    return newQty;
  });
}

/* ============================================================
   الموردون (suppliers)
   ============================================================ */

export interface SupplierDraft {
  name: string;
  phone: string;
  notes: string;
}

export async function createSupplier(draft: SupplierDraft, openingBalance = 0): Promise<Supplier> {
  if (!draft.name.trim()) throw new Error('اسم المورد مطلوب');
  assertNum(openingBalance, 'الرصيد الافتتاحي');
  // فحص التكرار داخل معاملة — نفس حماية العملاء والأصناف
  return db.transaction('rw', db.suppliers, async (): Promise<Supplier> => {
    const all = await db.suppliers.toArray();
    const clash = all.some((s) => s.sync_status !== 'deleted' && normText(s.name) === normText(draft.name));
    if (clash) throw new Error('يوجد مورد بنفس الاسم');
    const supplier: Supplier = {
      id: newId(),
      name: draft.name.replace(INVISIBLE, '').trim(),
      phone: draft.phone.trim(),
      notes: draft.notes,
      total_balance: round2(openingBalance),
      opening_balance: round2(openingBalance), // سجل دائم — يظهر في كشف الحساب
      ...stamp(),
    };
    await db.suppliers.add(supplier);
    return supplier;
  });
}

export type SupplierPatch = Partial<Omit<Supplier, 'id' | 'updated_at' | 'sync_status'>>;

export async function updateSupplier(id: string, patch: SupplierPatch): Promise<void> {
  await db.transaction('rw', db.suppliers, async (): Promise<void> => {
    const current = await db.suppliers.get(id);
    if (!current) throw new Error('المورد غير موجود');
    const { total_balance: _bal, ...rest } = patch;
    await db.suppliers.put({ ...current, ...rest, ...stamp() });
  });
}

/* ============================================================
   المشتريات (purchases) — تزويد المخزون، معاملة ذرية واحدة
   ============================================================ */

export interface PurchaseLineInput {
  product_id: string;
  qty_pieces: number;
  unit_cost: number;
  qty_cartons?: number;
}

export interface NewPurchaseInput {
  supplier_id: string;
  lines: PurchaseLineInput[];
  paid_amount: number;
}

export interface PurchaseResult {
  purchaseId: string;
  total: number;
  remaining: number;
  piecesAdded: number;
  priceWarnings: string[];
}

export async function createPurchase(input: NewPurchaseInput): Promise<PurchaseResult> {
  const { supplier_id, lines, paid_amount } = input;
  if (lines.length === 0) throw new Error('أضف منتجًا واحدًا على الأقل');
  assertNum(paid_amount, 'المبلغ المدفوع');

  return db.transaction(
    'rw',
    [db.suppliers, db.products, db.purchases, db.stock_moves],
    async (): Promise<PurchaseResult> => {
      const supplier = await db.suppliers.get(supplier_id);
      if (!supplier || supplier.sync_status === 'deleted') throw new Error('المورد غير موجود أو محذوف');

      for (const line of lines) {
        assertNum(line.qty_pieces, 'الكمية', { integer: true, min: 1, max: QTY_MAX });
        assertNum(line.unit_cost, 'سعر الشراء');
      }

      const merged = new Map<string, { pieces: number; cost: number; cartons?: number }>();
      for (const line of lines) {
        const prev = merged.get(line.product_id);
        if (prev) {
          prev.pieces += line.qty_pieces;
          prev.cost = line.unit_cost;
          prev.cartons = (prev.cartons ?? 0) + (line.qty_cartons ?? 0) || undefined;
        } else {
          merged.set(line.product_id, {
            pieces: line.qty_pieces,
            cost: line.unit_cost,
            cartons: line.qty_cartons,
          });
        }
      }

      const products = await db.products.bulkGet([...merged.keys()]);
      const items: PurchaseItem[] = [];
      const priceWarnings: string[] = [];
      let total = 0;
      let piecesAdded = 0;
      const mutated: Product[] = [];
      const purchaseId = newId();
      const ts = stamp();
      const moves: StockMove[] = [];

      for (const p of products) {
        if (!p || p.sync_status === 'deleted') throw new Error('أحد المنتجات غير موجود أو محذوف');
        const line = merged.get(p.id);
        if (!line) continue;

        total += line.pieces * line.cost;
        piecesAdded += line.pieces;
        items.push({
          product_id: p.id,
          name: p.name,
          qty: line.pieces,
          unit_cost: line.cost,
          qty_cartons: line.cartons,
        });

        const updated: Product = {
          ...p,
          stock_qty: p.stock_qty + line.pieces,
          cost_price: line.cost,
          ...ts,
        };
        mutated.push(updated);
        moves.push({
          id: newId(),
          product_id: p.id,
          delta: line.pieces,
          reason: 'purchase',
          ref_id: purchaseId,
          created_at: ts.updated_at,
          ...ts,
        });

        if (p.min_price > 0 && line.cost > p.min_price) {
          priceWarnings.push(p.name);
        }
      }

      total = round2(total);
      if (!Number.isFinite(total) || total > MONEY_MAX) throw new Error('إجمالي الفاتورة خارج الحد المسموح');
      if (paid_amount > total) throw new Error('المدفوع يتجاوز إجمالي الفاتورة — سجّل الفائض كدفعة مستقلة');
      const remaining = round2(Math.max(0, total - paid_amount));

      const purchase: Purchase = {
        id: purchaseId,
        supplier_id,
        items,
        total,
        paid_amount: round2(paid_amount),
        remaining_amount: remaining,
        created_at: ts.updated_at,
        ...ts,
      };

      await db.products.bulkPut(mutated);
      await db.stock_moves.bulkAdd(moves);
      await db.purchases.add(purchase);

      await db.suppliers.put({
        ...supplier,
        total_balance: round2(supplier.total_balance + remaining),
        ...ts,
      });

      return { purchaseId: purchase.id, total, remaining, piecesAdded, priceWarnings };
    },
  );
}

/** حذف فاتورة شراء آمن — يمنع الحذف إن بِيع جزء منها (لا إخفاء للاستهلاك) + عكس ذري */
export async function deletePurchase(id: string, actor?: AuditActor): Promise<void> {
  await db.transaction(
    'rw',
    [db.purchases, db.products, db.suppliers, db.stock_moves, db.audit_logs],
    async (): Promise<void> => {
      const pc = await db.purchases.get(id);
      if (!pc || pc.sync_status === 'deleted') throw new Error('الفاتورة غير موجودة أو محذوفة سابقًا');

      const merged = new Map<string, number>();
      for (const it of pc.items) merged.set(it.product_id, (merged.get(it.product_id) ?? 0) + it.qty);

      const products = await db.products.bulkGet([...merged.keys()]);
      const mutated: Product[] = [];
      const moves: StockMove[] = [];
      const ts = stamp();

      for (const p of products) {
        if (!p) continue;
        const needed = merged.get(p.id) ?? 0;
        if (needed > p.stock_qty) {
          throw new Error(
            `لا يمكن حذف فاتورة الشراء: تم بيع أو استهلاك جزء من «${p.name}» (المتوفر ${p.stock_qty} من أصل ${needed} قطعة)`,
          );
        }
        mutated.push({ ...p, stock_qty: p.stock_qty - needed, ...ts });
        if (needed > 0) {
          moves.push({
            id: newId(),
            product_id: p.id,
            delta: -needed,
            reason: 'purchase_reversal',
            ref_id: id,
            created_at: ts.updated_at,
            ...ts,
          });
        }
      }

      const supplier = pc.supplier_id ? await db.suppliers.get(pc.supplier_id) : undefined;
      if (supplier && supplier.sync_status !== 'deleted') {
        await db.suppliers.put({
          ...supplier,
          total_balance: round2(supplier.total_balance - pc.remaining_amount),
          ...ts,
        });
      }

      await db.products.bulkPut(mutated);
      if (moves.length > 0) await db.stock_moves.bulkAdd(moves);
      await db.purchases.put({ ...pc, ...ts, sync_status: 'deleted' });
      await recordAuditTx(actor, 'delete_purchase', 'purchase', id, {
        total: pc.total,
        supplier_id: pc.supplier_id,
      });
    },
  );
}

/* ============================================================
   الدفعات للموردين (payments)
   ============================================================ */

export async function createSupplierPayment(
  supplierId: string,
  amount: number,
  note = '',
): Promise<void> {
  assertNum(amount, 'مبلغ الدفعة', { min: 0.01 });
  await db.transaction('rw', db.suppliers, db.payments, async (): Promise<void> => {
    const supplier = await db.suppliers.get(supplierId);
    if (!supplier || supplier.sync_status === 'deleted') throw new Error('المورد غير موجود');

    const payment: Payment = {
      id: newId(),
      entity_type: 'supplier',
      entity_id: supplier.id,
      amount: round2(amount),
      note: note.trim(),
      created_at: now(),
      ...stamp(),
    };
    await db.payments.add(payment);

    const newBalance = round2(supplier.total_balance - amount);
    if (!Number.isFinite(newBalance) || Math.abs(newBalance) > MONEY_MAX)
      throw new Error('الرصيد الناتج خارج الحد المسموح');
    await db.suppliers.put({
      ...supplier,
      total_balance: newBalance,
      ...stamp(),
    });
  });
}

/* ============================================================
   العملاء (clients)
   ============================================================ */

export interface ClientDraft {
  name: string;
  shop_name?: string;
  phone?: string;
  whatsapp?: string;
  credit_limit?: number;
}

export type ClientPatch = Partial<
  Omit<Client, 'id' | 'updated_at' | 'sync_status' | 'total_debt' | 'opening_balance'>
>;

export async function createClient(draft: ClientDraft, openingBalance = 0): Promise<Client> {
  const name = draft.name.replace(INVISIBLE, '').trim();
  if (!name) throw new Error('اسم العميل مطلوب');
  const creditLimit = draft.credit_limit ?? 0;
  assertNum(creditLimit, 'سقف الدين');
  assertNum(openingBalance, 'الرصيد الافتتاحي');

  return db.transaction('rw', db.clients, async (): Promise<Client> => {
    const all = await db.clients.toArray();
    const clash = all.some((c) => c.sync_status !== 'deleted' && normText(c.name) === normText(name));
    if (clash) throw new Error('يوجد عميل بنفس الاسم');

    const client: Client = {
      id: newId(),
      name,
      shop_name: (draft.shop_name ?? '').replace(INVISIBLE, '').trim(),
      phone: (draft.phone ?? '').trim(),
      whatsapp: (draft.whatsapp ?? '').trim(),
      credit_limit: round2(creditLimit),
      total_debt: round2(openingBalance),
      opening_balance: round2(openingBalance),
      ...stamp(),
    };
    await db.clients.add(client);
    return client;
  });
}

export async function updateClient(id: string, patch: ClientPatch): Promise<void> {
  await db.transaction('rw', db.clients, async (): Promise<void> => {
    const current = await db.clients.get(id);
    if (!current) throw new Error('العميل غير موجود');
    if (patch.name !== undefined) {
      const cleanName = patch.name.replace(INVISIBLE, '').trim();
      if (!cleanName) throw new Error('اسم العميل مطلوب');
      const all = await db.clients.toArray();
      const clash = all.some(
        (c) => c.sync_status !== 'deleted' && normText(c.name) === normText(cleanName) && c.id !== id,
      );
      if (clash) throw new Error('يوجد عميل بنفس الاسم');
    }
    if (patch.credit_limit !== undefined) {
      assertNum(patch.credit_limit, 'سقف الدين');
    }

    await db.clients.put({
      ...current,
      ...patch,
      name: patch.name ? patch.name.replace(INVISIBLE, '').trim() : current.name,
      shop_name: patch.shop_name !== undefined ? patch.shop_name.replace(INVISIBLE, '').trim() : current.shop_name,
      phone: patch.phone !== undefined ? patch.phone.trim() : current.phone,
      whatsapp: patch.whatsapp !== undefined ? patch.whatsapp.trim() : current.whatsapp,
      credit_limit: patch.credit_limit !== undefined ? round2(patch.credit_limit) : current.credit_limit,
      ...stamp(),
    });
  });
}

export async function softDeleteClient(id: string, actor?: AuditActor): Promise<void> {
  await db.transaction('rw', db.clients, db.audit_logs, async (): Promise<void> => {
    const current = await db.clients.get(id);
    if (!current || current.sync_status === 'deleted') throw new Error('العميل غير موجود');
    if (Math.abs(current.total_debt) > 0.01) {
      throw new Error(
        `لا يمكن حذف «${current.name}» وله رصيد/دين قائم (${formatDZDLocal(current.total_debt)}) — صفِّ الحساب أولًا`,
      );
    }
    await db.clients.put({ ...current, ...stamp(), sync_status: 'deleted' });
    await recordAuditTx(actor, 'delete_client', 'client', id, { name: current.name });
  });
}

/* ============================================================
   الدفعات من العملاء (payments)
   ============================================================ */

export async function createClientPayment(
  clientId: string,
  amount: number,
  note = '',
): Promise<void> {
  assertNum(amount, 'مبلغ الدفعة', { min: 0.01 });
  await db.transaction('rw', db.clients, db.payments, async (): Promise<void> => {
    const client = await db.clients.get(clientId);
    if (!client || client.sync_status === 'deleted') throw new Error('العميل غير موجود أو محذوف');

    const payment: Payment = {
      id: newId(),
      entity_type: 'client',
      entity_id: client.id,
      amount: round2(amount),
      note: note.trim(),
      created_at: now(),
      ...stamp(),
    };
    await db.payments.add(payment);

    // تتبّع دقيق: السالب = رصيد دائن لصالح الزبون (دفعة مقدمة) — بلا تقييد
    const newDebt = round2(client.total_debt - amount);
    if (!Number.isFinite(newDebt) || Math.abs(newDebt) > MONEY_MAX)
      throw new Error('الدين الناتج خارج الحد المسموح');

    await db.clients.put({
      ...client,
      total_debt: newDebt,
      ...stamp(),
    });
  });
}

/* ============================================================
   مبيعات الجملة الذكية (sales) — معاملة ذرية متكاملة
   ============================================================ */

export interface SaleLineInput {
  /** منتج مسجل — فارغ = سطر يدوي (صنف غير مخزني يُباع حرة) */
  product_id?: string;
  /** الاسم اليدوي للسطر اليدوي */
  name?: string;
  qty_pieces: number;
  unit_price: number;
  unit?: 'piece' | 'carton';
  qty_cartons?: number;
}

export interface NewSaleInput {
  client_id: string | null; // null = عميل نقدي (مباشر)
  /** اسم عميل نقدي يدوي — يظهر على الوصل والواتساب */
  walk_in_name?: string;
  lines: SaleLineInput[];
  discount?: number;
  paid_amount: number;
  /** السماح بتجاوز سقف الدين — للمدير فقط */
  allowOverLimit?: boolean;
  actor?: AuditActor;
}

export interface SaleResult {
  sale: Sale;
  warnings: string[];
}

function todayInvoicePrefix(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `QF-${y}${m}${day}-`;
}

export async function generateInvoiceNumber(): Promise<string> {
  const prefix = todayInvoicePrefix();
  const todaySales = await db.sales.where('invoice_number').startsWith(prefix).toArray();
  let maxSeq = 0;
  for (const s of todaySales) {
    const num = parseInt(s.invoice_number.slice(prefix.length), 10);
    if (!isNaN(num) && num > maxSeq) maxSeq = num;
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export async function createSale(input: NewSaleInput): Promise<SaleResult> {
  const { client_id, lines, discount = 0, paid_amount } = input;
  if (!lines || lines.length === 0) throw new Error('أضف منتجًا واحدًا على الأقل للفاتورة');
  assertNum(discount, 'قيمة الخصم');
  assertNum(paid_amount, 'المبلغ المدفوع');

  for (const line of lines) {
    assertNum(line.qty_pieces, 'الكمية المباعة', { integer: true, min: 1, max: QTY_MAX });
    assertNum(line.unit_price, 'سعر البيع');
    // السطر اليدوي يحتاج اسمًا — سطر المنتج المسجل يأخذ الاسم من الكتالوج
    if (!line.product_id && !(line.name ?? '').trim()) {
      throw new Error('السطر اليدوي يحتاج اسم الصنف');
    }
  }

  return db.transaction(
    'rw',
    [db.sales, db.products, db.clients, db.stock_moves, db.audit_logs],
    async (): Promise<SaleResult> => {
      let client: Client | null = null;
      if (client_id) {
        const found = await db.clients.get(client_id);
        if (!found || found.sync_status === 'deleted') {
          throw new Error('العميل المحدد غير موجود أو تم حذفه');
        }
        client = found;
      }

      // دمج أسطر المنتجات المسجلة (آخر سعر يحكم) — الأسطر اليدوية تبقى مستقلة
      const merged = new Map<string, { pieces: number; price: number; cartons?: number }>();
      for (const line of lines) {
        if (!line.product_id) continue;
        const prev = merged.get(line.product_id);
        if (prev) {
          prev.pieces += line.qty_pieces;
          prev.price = line.unit_price;
          prev.cartons = (prev.cartons ?? 0) + (line.qty_cartons ?? 0) || undefined;
        } else {
          merged.set(line.product_id, {
            pieces: line.qty_pieces,
            price: line.unit_price,
            cartons: line.qty_cartons,
          });
        }
      }

      const products = await db.products.bulkGet([...merged.keys()]);
      const items: SaleItem[] = [];
      const warnings: string[] = [];
      const mutatedProducts: Product[] = [];
      let subtotal = 0;
      let totalCost = 0;

      // الأسطر اليدوية أولًا — بلا مخزون ولا تكلفة معلومة:
      // إيرادها يدخل الإجمالي، وربحها يُستثنى من صافي الربح (قرار المستشار:
      // احتسابها بهامش 100% يضخم كل مؤشرات الربح)
      let adhocRevenue = 0;
      for (const line of lines) {
        if (line.product_id) continue;
        const name = (line.name ?? '').trim().slice(0, 80);
        subtotal += line.qty_pieces * line.unit_price;
        adhocRevenue += line.qty_pieces * line.unit_price;
        items.push({
          product_id: null,
          name,
          qty: line.qty_pieces,
          unit_price: line.unit_price,
          unit_cost: 0,
          ...(line.qty_cartons ? { qty_cartons: line.qty_cartons } : {}),
        });
      }

      for (const p of products) {
        if (!p || p.sync_status === 'deleted') throw new Error('أحد المنتجات غير موجود أو محذوف');
        const line = merged.get(p.id);
        if (!line) continue;

        // التحقق الحاسم من توفر المخزون
        if (line.pieces > p.stock_qty) {
          throw new Error(
            `الكمية المطلوبة للمنتج «${p.name}» (${line.pieces}) تتجاوز المخزون المتوفر (${p.stock_qty} قطعة)`,
          );
        }
        // تحذيرات التفاوض
        if (p.min_price > 0 && line.price < p.min_price) {
          warnings.push(`«${p.name}» بيع بأقل من الحد الأدنى (${formatDZDLocal(p.min_price)})`);
        }
        if (line.price < p.cost_price) {
          warnings.push(`«${p.name}» بيع بأقل من تكلفة الشراء!`);
        }

        const lineTotal = line.pieces * line.price;
        subtotal += lineTotal;
        totalCost += line.pieces * p.cost_price;
        items.push({
          product_id: p.id,
          name: p.name,
          qty: line.pieces,
          unit_price: line.price,
          unit_cost: p.cost_price, // لقطة تكلفة اللحظة — ربح تاريخي دقيق
          ...(line.cartons ? { qty_cartons: line.cartons } : {}),
        });

        mutatedProducts.push({
          ...p,
          stock_qty: p.stock_qty - line.pieces, // خصم القطع دائمًا
          ...stamp(),
        });
      }

      // الخصم داخل [0, subtotal] — لا إجماليات سالبة تفسد الربح
      const safeDiscount = Math.min(Math.max(0, round2(discount)), round2(subtotal));
      const total = round2(subtotal - safeDiscount);
      if (!Number.isFinite(total) || total > MONEY_MAX) throw new Error('إجمالي الفاتورة خارج الحد المسموح');
      if (paid_amount < 0 || paid_amount > total)
        throw new Error('المدفوع يجب أن يكون بين الصفر والإجمالي');
      const remaining = round2(total - paid_amount);
      // حصن الكاش الأشباح (المجلس): بيع نقدي بلا عميل يجب أن يكون مسددًا كاملًا —
      // الباقي بلا دائن يضيع من الحساب
      if (!client && remaining > 0) {
        throw new Error('البيع النقدي يجب أن يكون مدفوعًا بالكامل — سجّل العميل أولًا للبيع الآجل');
      }
      // صافي الربح يخص إيراد الأسطر اليدوية (تكلفتها مجهولة) — لا تضخيم وهمي
      const profit = round2(total - adhocRevenue - totalCost);

      // التحقق من سقف الدين قبل أي كتابة
      if (client && remaining > 0) {
        const projectedDebt = round2(client.total_debt + remaining);
        if (!Number.isFinite(projectedDebt) || Math.abs(projectedDebt) > MONEY_MAX)
          throw new Error('الدين الناتج خارج الحد المسموح');
        if (client.credit_limit > 0 && projectedDebt > client.credit_limit && !input.allowOverLimit) {
          throw new Error(
            `تجاوز سقف الدين المسموح للعميل «${client.name}» (${formatDZDLocal(client.credit_limit)}) — ارفع المدفوع أو اطلب موافقة المدير`,
          );
        }
      }

      // توليد رقم الفاتورة داخل المعاملة — لا سباق نقرة مزدوجة
      const prefix = todayInvoicePrefix();
      const todaySales = await db.sales.where('invoice_number').startsWith(prefix).toArray();
      let maxSeq = 0;
      for (const s of todaySales) {
        const num = parseInt(s.invoice_number.slice(prefix.length), 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
      const invoice_number = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;

      const saleId = newId();
      const ts = stamp();
      const walkInName = (input.walk_in_name ?? '').replace(INVISIBLE, '').trim().slice(0, 80);
      const sale: Sale = {
        id: saleId,
        invoice_number,
        client_id: client?.id ?? null,
        ...(client ? {} : walkInName ? { client_name: walkInName } : {}),
        items,
        subtotal: round2(subtotal),
        discount: safeDiscount,
        total,
        paid_amount: round2(paid_amount),
        remaining_amount: remaining,
        profit,
        created_at: ts.updated_at,
        ...ts,
      };

      const moves: StockMove[] = [];
      for (const [productId, line] of merged.entries()) {
        moves.push({
          id: newId(),
          product_id: productId,
          delta: -line.pieces,
          reason: 'sale',
          ref_id: saleId,
          created_at: ts.updated_at,
          ...ts,
        });
      }

      await db.products.bulkPut(mutatedProducts);
      if (moves.length > 0) await db.stock_moves.bulkAdd(moves);
      await db.sales.add(sale);

      // دين العميل: الباقي يضاف ذريًا (المستفيد = العميل المسجّل فقط)
      if (client && remaining > 0) {
        const newDebt = round2(client.total_debt + remaining);
        await db.clients.put({ ...client, total_debt: newDebt, ...ts });
        if (client.credit_limit > 0 && newDebt > client.credit_limit && input.allowOverLimit) {
          await recordAuditTx(input.actor, 'sale_over_limit', 'sale', saleId, {
            client_id: client.id,
            new_debt: newDebt,
            credit_limit: client.credit_limit,
          });
        }
      }

      return { sale, warnings };
    },
  );
}

/** حذف فاتورة بيع آمن (للمدير) — tombstone + عكس ذري: إعادة القطع للمخزون ونزع الدين */
export async function deleteSale(id: string, actor?: AuditActor): Promise<void> {
  await db.transaction(
    'rw',
    [db.sales, db.products, db.clients, db.stock_moves, db.audit_logs],
    async (): Promise<void> => {
      const sale = await db.sales.get(id);
      if (!sale || sale.sync_status === 'deleted') throw new Error('الفاتورة غير موجودة أو محذوفة سابقًا');

      const merged = new Map<string, number>();
      // الأسطر اليدوية (product_id null) لا مخزون لها — تُتخطى عند العكس
      for (const it of sale.items) if (it.product_id) merged.set(it.product_id, (merged.get(it.product_id) ?? 0) + it.qty);

      const products = await db.products.bulkGet([...merged.keys()]);
      const mutated: Product[] = [];
      const moves: StockMove[] = [];
      const ts = stamp();

      for (const p of products) {
        if (!p) continue;
        const qty = merged.get(p.id) ?? 0;
        mutated.push({ ...p, stock_qty: p.stock_qty + qty, ...ts });
        if (qty > 0) {
          moves.push({
            id: newId(),
            product_id: p.id,
            delta: qty,
            reason: 'sale_reversal',
            ref_id: id,
            created_at: ts.updated_at,
            ...ts,
          });
        }
      }

      const client = sale.client_id ? await db.clients.get(sale.client_id) : undefined;
      if (client && client.sync_status !== 'deleted' && sale.remaining_amount > 0) {
        await db.clients.put({
          ...client,
          total_debt: round2(client.total_debt - sale.remaining_amount),
          ...ts,
        });
      }

      await db.products.bulkPut(mutated);
      if (moves.length > 0) await db.stock_moves.bulkAdd(moves);
      await db.sales.put({ ...sale, ...ts, sync_status: 'deleted' });
      await recordAuditTx(actor, 'delete_sale', 'sale', id, {
        invoice_number: sale.invoice_number,
        total: sale.total,
      });
    },
  );
}

/* ============================================================
   حذف الدفعات — عكس ذري (للمدير)
   ============================================================ */

export async function deletePayment(id: string, actor?: AuditActor): Promise<void> {
  await db.transaction(
    'rw',
    [db.payments, db.clients, db.suppliers, db.audit_logs],
    async (): Promise<void> => {
      const payment = await db.payments.get(id);
      if (!payment || payment.sync_status === 'deleted')
        throw new Error('الدفعة غير موجودة أو محذوفة سابقًا');

      const ts = stamp();
      if (payment.entity_type === 'client') {
        const client = await db.clients.get(payment.entity_id);
        if (client && client.sync_status !== 'deleted') {
          await db.clients.put({
            ...client,
            total_debt: round2(client.total_debt + payment.amount),
            ...ts,
          });
        }
      } else {
        const supplier = await db.suppliers.get(payment.entity_id);
        if (supplier && supplier.sync_status !== 'deleted') {
          await db.suppliers.put({
            ...supplier,
            total_balance: round2(supplier.total_balance + payment.amount),
            ...ts,
          });
        }
      }

      await db.payments.put({ ...payment, ...ts, sync_status: 'deleted' });
      await recordAuditTx(actor, 'delete_payment', 'payment', id, {
        entity_type: payment.entity_type,
        amount: payment.amount,
      });
    },
  );
}

/** تعديل دفعة — عكس الأثر القديم وتطبيق الجديد في معاملة واحدة (مرونة أمر القائد) */
export async function updatePayment(
  id: string,
  patch: { amount: number; note: string },
  actor?: AuditActor,
): Promise<void> {
  assertNum(patch.amount, 'المبلغ الجديد', { min: 0.01 });
  await db.transaction(
    'rw',
    [db.payments, db.clients, db.suppliers, db.audit_logs],
    async (): Promise<void> => {
      const payment = await db.payments.get(id);
      if (!payment || payment.sync_status === 'deleted')
        throw new Error('الدفعة غير موجودة أو محذوفة سابقًا');

      const ts = stamp();
      // الأثر الصافي = الحالي + القديمة (عكس) − الجديدة (تطبيق) — تحقق واحد قبل أي كتابة
      if (payment.entity_type === 'client') {
        const client = await db.clients.get(payment.entity_id);
        if (client && client.sync_status !== 'deleted') {
          const newDebt = round2(client.total_debt + payment.amount - patch.amount);
          if (!Number.isFinite(newDebt) || Math.abs(newDebt) > MONEY_MAX)
            throw new Error('الدين الناتج خارج الحد المسموح');
          await db.clients.put({ ...client, total_debt: newDebt, ...ts });
        }
      } else {
        const supplier = await db.suppliers.get(payment.entity_id);
        if (supplier && supplier.sync_status !== 'deleted') {
          const newBalance = round2(supplier.total_balance + payment.amount - patch.amount);
          if (!Number.isFinite(newBalance) || Math.abs(newBalance) > MONEY_MAX)
            throw new Error('الرصيد الناتج خارج الحد المسموح');
          await db.suppliers.put({ ...supplier, total_balance: newBalance, ...ts });
        }
      }

      await db.payments.put({
        ...payment,
        amount: round2(patch.amount),
        note: patch.note.trim(),
        ...ts,
      });
      await recordAuditTx(actor, 'update_payment', 'payment', id, {
        old_amount: payment.amount,
        new_amount: round2(patch.amount),
      });
    },
  );
}

/* ============================================================
   الملفات الشخصية (profiles) — المسار الموحد لكتابتها (فحص القبول P2)
   ============================================================ */

export interface ProfileUpsert {
  id: string;
  full_name: string;
  role: 'admin' | 'assistant';
  is_active: boolean;
}

/** إضافة/تحديث ملف شخصي عبر الطبقة الموحدة — pending للمزامنة */
export async function upsertProfile(profile: ProfileUpsert): Promise<void> {
  await db.transaction('rw', db.profiles, async (): Promise<void> => {
    const existing = await db.profiles.get(profile.id);
    await db.profiles.put({
      id: profile.id,
      full_name: profile.full_name.trim(),
      role: profile.role,
      is_active: profile.is_active,
      created_at: existing?.created_at ?? now(),
      ...stamp(),
    });
  });
}

/** تفعيل/تعطيل عضو — الطابع يتقدم والمسار موحد */
export async function setProfileActive(id: string, isActive: boolean): Promise<void> {
  await db.transaction('rw', db.profiles, async (): Promise<void> => {
    const current = await db.profiles.get(id);
    if (!current) throw new Error('الملف الشخصي غير موجود');
    await db.profiles.put({ ...current, is_active: isActive, ...stamp() });
  });
}

/* ============================================================
   إعادة احتساب الأرصدة من الدفتر (للمزامنة بين الأجهزة)
   المستشار: لا توثق total_debt/total_balance المرفوعة — أعد احتسابها
   ============================================================ */

/** دين العميل = الافتتاحي + Σ بوابي المبيعات − Σ دفعاته (من الدفتر المحلي الكامل) */
export async function recomputeClientDebt(clientId: string, markSynced = false): Promise<number | null> {
  return db.transaction('rw', [db.clients, db.sales, db.payments], async (): Promise<number | null> => {
    const client = await db.clients.get(clientId);
    if (!client || client.sync_status === 'deleted') return null;
    const sales = await db.sales.where('client_id').equals(clientId).toArray();
    const payments = await db.payments.where('entity_id').equals(clientId).toArray();
    const activeSales = sales.filter((s) => s.sync_status !== 'deleted');
    const activePayments = payments.filter(
      (p) => p.sync_status !== 'deleted' && p.entity_type === 'client',
    );
    const debt = round2(
      (client.opening_balance ?? 0) +
        activeSales.reduce((a, s) => a + s.remaining_amount, 0) -
        activePayments.reduce((a, p) => a + p.amount, 0),
    );
    if (round2(debt) !== round2(client.total_debt)) {
      await db.clients.put({
        ...client,
        total_debt: debt,
        ...(markSynced ? { sync_status: 'synced' as const } : stamp()),
      });
    }
    return debt;
  });
}

/** رصيد المورد = الافتتاحي + Σ بوابي المشتريات − Σ دفعاته */
export async function recomputeSupplierBalance(supplierId: string, markSynced = false): Promise<number | null> {
  return db.transaction('rw', [db.suppliers, db.purchases, db.payments], async (): Promise<number | null> => {
    const supplier = await db.suppliers.get(supplierId);
    if (!supplier || supplier.sync_status === 'deleted') return null;
    const purchases = await db.purchases.where('supplier_id').equals(supplierId).toArray();
    const payments = await db.payments.where('entity_id').equals(supplierId).toArray();
    const activePurchases = purchases.filter((p) => p.sync_status !== 'deleted');
    const activePayments = payments.filter(
      (p) => p.sync_status !== 'deleted' && p.entity_type === 'supplier',
    );
    const balance = round2(
      (supplier.opening_balance ?? 0) +
        activePurchases.reduce((a, p) => a + p.remaining_amount, 0) -
        activePayments.reduce((a, p) => a + p.amount, 0),
    );
    if (round2(balance) !== round2(supplier.total_balance)) {
      await db.suppliers.put({
        ...supplier,
        total_balance: balance,
        ...(markSynced ? { sync_status: 'synced' as const } : stamp()),
      });
    }
    return balance;
  });
}

/** رصيد المخزون = Σ حركات stock_moves للمنتج (يمنع تضييع المبيعات المتزامنة في LWW) */
export async function recomputeProductStock(productId: string, markSynced = false): Promise<number | null> {
  return db.transaction('rw', [db.products, db.stock_moves], async (): Promise<number | null> => {
    const product = await db.products.get(productId);
    if (!product || product.sync_status === 'deleted') return null;
    const moves = await db.stock_moves.where('product_id').equals(productId).toArray();
    const activeMoves = moves.filter((m) => m.sync_status !== 'deleted');
    if (activeMoves.length === 0) return product.stock_qty;
    const qty = Math.max(0, activeMoves.reduce((a, m) => a + m.delta, 0));
    if (qty !== product.stock_qty) {
      await db.products.put({
        ...product,
        stock_qty: qty,
        ...(markSynced ? { sync_status: 'synced' as const } : stamp()),
      });
    }
    return qty;
  });
}

function formatDZDLocal(n: number): string {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)} د.ج`;
}
