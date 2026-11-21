import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { type Client } from '../db/dexie';
import { createClient, errMsg, updateClient } from '../db/ops';
import { Field, SlideOver, inputCls } from './ui';
import { cn } from '../utils/cn';

interface ClientDrawerProps {
  open: boolean;
  onClose: () => void;
  /** null = إضافة */
  client: Client | null;
}

export function ClientDrawer({ open, onClose, client }: ClientDrawerProps) {
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [sameAsPhone, setSameAsPhone] = useState(false);
  const [creditLimit, setCreditLimit] = useState('0');
  const [opening, setOpening] = useState('0');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (client) {
      setName(client.name);
      setShopName(client.shop_name);
      setPhone(client.phone);
      setWhatsapp(client.whatsapp);
      setSameAsPhone(client.whatsapp === client.phone && client.phone !== '');
      setCreditLimit(String(client.credit_limit));
    } else {
      setName('');
      setShopName('');
      setPhone('');
      setWhatsapp('');
      setSameAsPhone(false);
      setCreditLimit('0');
      setOpening('0');
    }
  }, [open, client]);

  useEffect(() => {
    if (sameAsPhone) setWhatsapp(phone);
  }, [sameAsPhone, phone]);

  const save = async () => {
    setBusy(true);
    try {
      if (client) {
        await updateClient(client.id, {
          name,
          shop_name: shopName,
          phone,
          whatsapp,
          credit_limit: Number(creditLimit.replace(',', '.')) || 0,
        });
        toast.success(`حُفظ تعديل «${name}»`);
      } else {
        const c = await createClient(
          { name, shop_name: shopName, phone, whatsapp, credit_limit: Number(creditLimit.replace(',', '.')) || 0 },
          Number(opening.replace(',', '.')) || 0,
        );
        toast.success(`أُضيف العميل «${c.name}»`);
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
      title={client ? 'تعديل عميل' : 'إضافة عميل'}
      subtitle={client ? client.name : 'الرصيد الافتتاحي يُسجّل ويظهر في كشف الحساب'}
    >
      <div className="space-y-4">
        <Field label="اسم العميل *">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثل: محمد بوعلام"
            className={inputCls}
          />
        </Field>
        <Field label="اسم المحل (اختياري)">
          <input
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="مثل: محل النور للهواتف"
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
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">رقم الواتساب</span>
            {phone && (
              <button
                type="button"
                onClick={() => setSameAsPhone((v) => !v)}
                className={cn(
                  'rounded px-1.5 py-0.5 text-[11px] font-semibold transition-colors',
                  sameAsPhone ? 'bg-profit/10 text-profit' : 'text-primary hover:bg-primary/10',
                )}
              >
                {sameAsPhone ? '✓ نفس رقم الهاتف' : 'نفس رقم الهاتف'}
              </button>
            )}
          </div>
          <input
            value={whatsapp}
            onChange={(e) => {
              setWhatsapp(e.target.value);
              setSameAsPhone(false);
            }}
            dir="ltr"
            placeholder="05xxxxxxxx"
            className={cn(inputCls, 'num text-end', sameAsPhone && 'opacity-60')}
          />
        </div>
        <Field label="سقف الدين المسموح (د.ج)" hint="0 = بلا سقف — التنبيه يظهر عند تجاوز السقف المحدد">
          <input
            type="number"
            min={0}
            value={creditLimit}
            onChange={(e) => setCreditLimit(e.target.value)}
            className={cn(inputCls, 'num')}
            dir="ltr"
          />
        </Field>
        {!client && (
          <Field label="رصيد افتتاحي (دين قديم، اختياري)">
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
            {client ? 'حفظ التعديل' : 'إضافة العميل'}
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
