import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { type Supplier } from '../db/dexie';
import { createSupplierPayment, errMsg, round2 } from '../db/ops';
import { SensitiveAmount } from './SensitiveAmount';
import { Field, Modal, inputCls } from './ui';
import { cn } from '../utils/cn';

interface PaymentModalProps {
  open: boolean;
  onClose: () => void;
  supplier: Supplier | null;
}

/** تسجيل دفعة سريعة للمورد — تنقص رصيده ذريًا (السالب = دفعة مقدمة) */
export function PaymentModal({ open, onClose, supplier }: PaymentModalProps) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAmount('');
    setNote('');
  }, [open, supplier]);

  const balance = supplier?.total_balance ?? 0;

  const save = async () => {
    if (!supplier) return;
    const n = Number(amount.replace(',', '.'));
    setBusy(true);
    try {
      await createSupplierPayment(supplier.id, n, note);
      toast.success(`سُجّلت الدفعة — رصيد «${supplier.name}» الآن ${round2(balance - n)}`);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`تسجيل دفعة — ${supplier?.name ?? ''}`}>
      {supplier && (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-line bg-bg px-3 py-2.5">
            <span className="text-xs text-muted">الرصيد المستحق حاليًا</span>
            <SensitiveAmount
              value={balance}
              className={cn(
                'text-sm font-bold',
                balance > 0 && 'text-debt',
                balance < 0 && 'text-profit',
              )}
            />
          </div>

          <Field label="مبلغ الدفعة (د.ج) *" hint="يجب أن يكون أكبر من صفر">
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={cn(inputCls, 'num')}
                dir="ltr"
              />
              {balance > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(balance))}
                  className="h-9 shrink-0 rounded-md border border-line px-2.5 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/10"
                >
                  كامل الرصيد
                </button>
              )}
            </div>
          </Field>

          <Field label="ملاحظة (اختياري)">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثل: دفعة نقدية باليد"
              className={inputCls}
            />
          </Field>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy || !(Number(amount.replace(',', '.')) > 0)}
              className="flex h-10 flex-1 items-center justify-center rounded-md bg-profit text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              تسجيل الدفعة
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="flex h-10 items-center rounded-md border border-line px-4 text-sm text-muted transition-colors hover:bg-elevated hover:text-fg"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
