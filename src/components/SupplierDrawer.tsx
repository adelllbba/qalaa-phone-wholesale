import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { type Supplier } from '../db/dexie';
import { createSupplier, errMsg, updateSupplier } from '../db/ops';
import { Field, SlideOver, inputCls } from './ui';
import { cn } from '../utils/cn';

interface SupplierDrawerProps {
  open: boolean;
  onClose: () => void;
  /** null = إضافة */
  supplier: Supplier | null;
}

export function SupplierDrawer({ open, onClose, supplier }: SupplierDrawerProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [opening, setOpening] = useState('0');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (supplier) {
      setName(supplier.name);
      setPhone(supplier.phone);
      setNotes(supplier.notes);
    } else {
      setName('');
      setPhone('');
      setNotes('');
      setOpening('0');
    }
  }, [open, supplier]);

  const save = async () => {
    setBusy(true);
    try {
      if (supplier) {
        await updateSupplier(supplier.id, { name, phone, notes });
        toast.success(`حُفظ تعديل «${name}»`);
      } else {
        const s = await createSupplier({ name, phone, notes }, Number(opening) || 0);
        toast.success(`أُضيف المورد «${s.name}»`);
      }
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title={supplier ? 'تعديل مورد' : 'إضافة مورد'}
      subtitle={supplier ? supplier.name : 'الرصيد الافتتاحي يُسجّل ويظهر في كشف الحساب'}
    >
      <div className="space-y-4">
        <Field label="اسم المورد *">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثل: مؤسسة الجلفة للتوريد"
            className={inputCls}
          />
        </Field>
        <Field label="الهاتف">
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            dir="ltr"
            placeholder="05xxxxxxxx"
            className={cn(inputCls, 'num text-end')}
          />
        </Field>
        <Field label="ملاحظات (اختياري)">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className={cn(inputCls, 'h-auto py-2 leading-relaxed')}
            placeholder="شروط التسديد، أسماء الأصناف التي يوردها…"
          />
        </Field>
        {!supplier && (
          <Field label="رصيد افتتاحي مستحق للمورد (اختياري)" hint="دين قديم عليك للمورد قبل استعمال النظام">
            <input
              type="number"
              min={0}
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
              className={cn(inputCls, 'num')}
              dir="ltr"
            />
          </Field>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="flex h-10 flex-1 items-center justify-center rounded-md bg-primary text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {supplier ? 'حفظ التعديل' : 'إضافة المورد'}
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
    </SlideOver>
  );
}
