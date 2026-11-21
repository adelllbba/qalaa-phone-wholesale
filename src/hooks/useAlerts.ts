import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Client, type Product, type Supplier } from '../db/dexie';

export interface AlertsData {
  lowStock: Product[];
  overLimitDebtors: Client[];
  supplierDues: Supplier[];
  count: number;
}

/** مركز التنبيهات الحي — ثلاث حالات فقط تهم تاجر الجملة */
export function useAlerts(): AlertsData {
  return (
    useLiveQuery<AlertsData>(async () => {
      const [products, clients, suppliers] = await Promise.all([
        db.products.toArray(),
        db.clients.toArray(),
        db.suppliers.toArray(),
      ]);
      const lowStock = products
        .filter((p) => p.sync_status !== 'deleted' && p.min_stock_alert > 0 && p.stock_qty <= p.min_stock_alert)
        .sort((a, b) => a.stock_qty - b.stock_qty);
      const overLimitDebtors = clients
        .filter((c) => c.sync_status !== 'deleted' && c.credit_limit > 0 && c.total_debt > c.credit_limit)
        .sort((a, b) => b.total_debt - a.total_debt);
      const supplierDues = suppliers
        .filter((s) => s.sync_status !== 'deleted' && s.total_balance > 0)
        .sort((a, b) => b.total_balance - a.total_balance);
      return {
        lowStock,
        overLimitDebtors,
        supplierDues,
        count: lowStock.length + overLimitDebtors.length + supplierDues.length,
      };
    }, []) ?? { lowStock: [], overLimitDebtors: [], supplierDues: [], count: 0 }
  );
}

/** عدّاد مختصر للشارات (Sidebar/BottomNav) */
export function useAlertsCount(): number {
  const data = useAlerts();
  return data.count;
}
