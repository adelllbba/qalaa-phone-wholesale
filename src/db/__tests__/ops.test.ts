import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../dexie';
import {
  adjustStock,
  createClient,
  createClientPayment,
  createProduct,
  createPurchase,
  createSale,
  createSupplier,
  deletePayment,
  deletePurchase,
  deleteSale,
  recomputeClientDebt,
  recomputeProductStock,
  softDeleteClient,
  softDeleteProduct,
  updatePayment,
} from '../ops';
import { applyPulledRows } from '../../services/syncEngine';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('ops.ts & syncEngine invariants', () => {
  it('records stock_moves on product creation and adjustStock, and recomputes stock', async () => {
    const p = await createProduct({
      name: 'شاحن سريع 65W',
      sku: 'CHG-65',
      category_id: null,
      supplier_id: null,
      specs: {},
      cost_price: 1000,
      wholesale_price: 1500,
      min_price: 1300,
      stock_qty: 20,
      units_per_carton: 10,
      min_stock_alert: 5,
    });

    await adjustStock(p.id, -3);
    const updated = await db.products.get(p.id);
    expect(updated?.stock_qty).toBe(17);

    const moves = await db.stock_moves.where('product_id').equals(p.id).toArray();
    expect(moves).toHaveLength(2);
    expect(moves.reduce((a, m) => a + m.delta, 0)).toBe(17);

    // تشويه الرقم يدويًا ثم إعادة الاحتساب من دفتر الحركات
    await db.products.update(p.id, { stock_qty: 999 });
    const recomputed = await recomputeProductStock(p.id);
    expect(recomputed).toBe(17);
  });

  it('blocks softDeleteProduct when stock_qty > 0 and allows when stock_qty === 0', async () => {
    const p = await createProduct({
      name: 'سماعة بلوتوث',
      sku: 'EAR-1',
      category_id: null,
      supplier_id: null,
      specs: {},
      cost_price: 800,
      wholesale_price: 1200,
      min_price: 1000,
      stock_qty: 5,
      units_per_carton: 1,
      min_stock_alert: 1,
    });

    await expect(softDeleteProduct(p.id)).rejects.toThrow(/مخزون/);
    await adjustStock(p.id, -5);
    await softDeleteProduct(p.id, { id: 'admin-1', role: 'admin' });

    const deleted = await db.products.get(p.id);
    expect(deleted?.sync_status).toBe('deleted');
    const logs = await db.audit_logs.toArray();
    expect(logs.some((l) => l.action === 'delete_product' && l.entity_id === p.id)).toBe(true);
  });

  it('blocks deletePurchase if purchased stock was partially sold (no silent truncation)', async () => {
    const sup = await createSupplier({ name: 'مورد العلمة', phone: '0550000001', notes: '' });
    const p = await createProduct({
      name: 'كابل USB-C',
      sku: 'CBL-1',
      category_id: null,
      supplier_id: sup.id,
      specs: {},
      cost_price: 200,
      wholesale_price: 350,
      min_price: 300,
      stock_qty: 0,
      units_per_carton: 1,
      min_stock_alert: 2,
    });

    const pur = await createPurchase({
      supplier_id: sup.id,
      lines: [{ product_id: p.id, qty_pieces: 10, unit_cost: 220 }],
      paid_amount: 1000,
    });

    expect((await db.products.get(p.id))?.stock_qty).toBe(10);
    expect((await db.products.get(p.id))?.cost_price).toBe(220);
    expect((await db.suppliers.get(sup.id))?.total_balance).toBe(1200);

    // بيع 4 قطع من المخزون (المتبقي 6 < 10)
    await createSale({
      client_id: null,
      lines: [{ product_id: p.id, qty_pieces: 4, unit_price: 350 }],
      paid_amount: 1400,
    });

    await expect(deletePurchase(pur.purchaseId)).rejects.toThrow(/تم بيع أو استهلاك/);
    expect((await db.purchases.get(pur.purchaseId))?.sync_status).toBe('pending');
  });

  it('tracks client debt accurately across createSale, createClientPayment, updatePayment, deletePayment, and deleteSale', async () => {
    const client = await createClient({ name: 'محمد', credit_limit: 50000 }, 2000);
    const p = await createProduct({
      name: 'شاشة حماية',
      sku: 'SCR-1',
      category_id: null,
      supplier_id: null,
      specs: {},
      cost_price: 100,
      wholesale_price: 200,
      min_price: 150,
      stock_qty: 50,
      units_per_carton: 10,
      min_stock_alert: 5,
    });

    const { sale } = await createSale({
      client_id: client.id,
      lines: [
        { product_id: p.id, qty_pieces: 20, unit_price: 200, unit: 'carton', qty_cartons: 2 },
        { name: 'تغليف خاص', qty_pieces: 1, unit_price: 500 },
      ],
      paid_amount: 1500,
    });

    // الإجمالي = 4000 + 500 = 4500، الباقي = 3000، الربح = (200-100)*20 = 2000 (اليدوي مستثنى)
    expect(sale.total).toBe(4500);
    expect(sale.remaining_amount).toBe(3000);
    expect(sale.profit).toBe(2000);
    expect((await db.clients.get(client.id))?.total_debt).toBe(5000); // 2000 افتتاحي + 3000 باقي
    expect((await db.products.get(p.id))?.stock_qty).toBe(30);

    // تسجيل دفعة 1000 -> الدين يصبح 4000
    await createClientPayment(client.id, 1000, 'دفعة أولى');
    expect((await db.clients.get(client.id))?.total_debt).toBe(4000);

    // تعديل الدفعة إلى 1500 -> الدين يجب أن ينقص إلى 3500
    const pay = (await db.payments.toArray())[0];
    await updatePayment(pay.id, { amount: 1500, note: 'تصحيح' });
    expect((await db.clients.get(client.id))?.total_debt).toBe(3500);
    expect(await recomputeClientDebt(client.id)).toBe(3500);

    // حذف العميل ممنوع وعليه دين
    await expect(softDeleteClient(client.id)).rejects.toThrow(/رصيد\/دين قائم/);

    // حذف الدفعة -> يعيد الدين إلى 5000
    await deletePayment(pay.id);
    expect((await db.clients.get(client.id))?.total_debt).toBe(5000);

    // حذف البيع -> يعيد 20 قطعة للمخزون (50) وينزع 3000 من الدين (2000)
    await deleteSale(sale.id);
    expect((await db.products.get(p.id))?.stock_qty).toBe(50);
    expect((await db.clients.get(client.id))?.total_debt).toBe(2000);
  });

  it('enforces client credit_limit unless admin explicitly sets allowOverLimit', async () => {
    const client = await createClient({ name: 'علي', credit_limit: 1000 }, 0);
    const p = await createProduct({
      name: 'بطارية',
      sku: 'BAT-1',
      category_id: null,
      supplier_id: null,
      specs: {},
      cost_price: 500,
      wholesale_price: 800,
      min_price: 700,
      stock_qty: 10,
      units_per_carton: 1,
      min_stock_alert: 1,
    });

    await expect(
      createSale({
        client_id: client.id,
        lines: [{ product_id: p.id, qty_pieces: 2, unit_price: 800 }],
        paid_amount: 0,
      }),
    ).rejects.toThrow(/تجاوز سقف الدين/);

    const res = await createSale({
      client_id: client.id,
      lines: [{ product_id: p.id, qty_pieces: 2, unit_price: 800 }],
      paid_amount: 0,
      allowOverLimit: true,
      actor: { id: 'admin-1', role: 'admin' },
    });
    expect(res.sale.remaining_amount).toBe(1600);
    const logs = await db.audit_logs.toArray();
    expect(logs.some((l) => l.action === 'sale_over_limit')).toBe(true);
  });

  it('protects local pending work from remote tombstones/updates and recomputes stock from multi-device stock_moves', async () => {
    const client = await createClient({ name: 'عميل متنازع' }, 0);
    // client لديه sync_status === 'pending' محليًا
    await applyPulledRows('clients', [
      {
        id: client.id,
        name: 'محذوف بعيدًا',
        shop_name: '',
        phone: '',
        whatsapp: '',
        credit_limit: 0,
        total_debt: 0,
        updated_at: '2099-01-01T00:00:00.000Z',
        server_updated_at: '2099-01-01T00:00:00.000Z',
        sync_status: 'deleted',
      },
    ]);
    // يجب أن يظل محفوظًا محليًا ولا يُحذف لأنه pending
    expect((await db.clients.get(client.id))?.sync_status).toBe('pending');

    // محاكاة حركتي بيع من جهازين مختلفين لنفس المنتج
    const p = await createProduct({
      name: 'هاتف A1',
      sku: 'PHN-A1',
      category_id: null,
      supplier_id: null,
      specs: {},
      cost_price: 20000,
      wholesale_price: 25000,
      min_price: 23000,
      stock_qty: 10,
      units_per_carton: 1,
      min_stock_alert: 2,
    });

    await applyPulledRows('stock_moves', [
      {
        id: 'move-device-b',
        product_id: p.id,
        delta: -3,
        reason: 'sale',
        ref_id: null,
        created_at: '2026-11-25T07:00:00.000Z',
        updated_at: '2026-11-25T07:00:00.000Z',
        server_updated_at: '2026-11-25T07:00:00.000Z',
        sync_status: 'synced',
      },
      {
        id: 'move-device-c',
        product_id: p.id,
        delta: -2,
        reason: 'sale',
        ref_id: null,
        created_at: '2026-11-25T07:01:00.000Z',
        updated_at: '2026-11-25T07:01:00.000Z',
        server_updated_at: '2026-11-25T07:01:00.000Z',
        sync_status: 'synced',
      },
    ]);

    const finalQty = await recomputeProductStock(p.id, true);
    expect(finalQty).toBe(5); // 10 - 3 - 2 = 5
  });
});
