import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Category } from '../db/dexie';
import { createCategory, errMsg, renameCategory, softDeleteCategory } from '../db/ops';
import { ConfirmModal, inputCls, Modal } from './ui';

interface CategoryManagerProps {
  open: boolean;
  onClose: () => void;
}

/** مدير الأصناف — إعادة تسمية وحذف ناعم، مع عدّاد المنتجات المرتبطة */
export function CategoryManager({ open, onClose }: CategoryManagerProps) {
  const categories = useLiveQuery(() => db.categories.toArray(), [], [] as Category[]);
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);

  const active = categories.filter((c) => c.sync_status !== 'deleted');
  const usageCount = (id: string) => products.filter((p) => p.category_id === id && p.sync_status !== 'deleted').length;

  const add = async () => {
    setBusy(true);
    try {
      const cat = await createCategory(newName);
      toast.success(`أُنشئ الصنف «${cat.name}»`);
      setNewName('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async (id: string) => {
    setBusy(true);
    try {
      await renameCategory(id, editName);
      toast.success('عُدّل اسم الصنف');
      setEditingId(null);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await softDeleteCategory(deleting.id);
      toast.success(`حُذف الصنف «${deleting.name}» (حذف ناعم)`);
      setDeleting(null);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal open={open} onClose={onClose} title="إدارة الأصناف">
        <div className="flex gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim()) void add();
            }}
            placeholder="صنف جديد — مثل: كابلات"
            className={inputCls}
          />
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy || !newName.trim()}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> إضافة
          </button>
        </div>

        <ul className="mt-3 divide-y divide-line">
          {active.map((c) => {
            const used = usageCount(c.id);
            return (
              <li key={c.id} className="flex items-center gap-2 py-2">
                {editingId === c.id ? (
                  <>
                    <input
                      autoFocus
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && editName.trim()) void saveRename(c.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={() => void saveRename(c.id)}
                      disabled={busy || !editName.trim()}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-profit transition-colors hover:bg-elevated disabled:opacity-50"
                      aria-label="حفظ الاسم"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated"
                      aria-label="إلغاء"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{c.name}</span>
                    <span className="num shrink-0 text-[11px] text-muted">{used} منتج</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(c.id);
                        setEditName(c.name);
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-fg"
                      aria-label={`تعديل ${c.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(c)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-debt"
                      aria-label={`حذف ${c.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </li>
            );
          })}
          {active.length === 0 && (
            <li className="py-6 text-center text-sm text-muted">لا أصناف بعد — أضف أول صنف فوق.</li>
          )}
        </ul>
      </Modal>

      <ConfirmModal
        open={deleting !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void doDelete()}
        busy={busy}
        title="حذف صنف"
        body={
          deleting
            ? `سيُحذف الصنف «${deleting.name}» حذفًا ناعمًا${usageCount(deleting.id) > 0 ? ` — مع بقاء ${usageCount(deleting.id)} منتج مرتبط به (سيظهر بلا صنف في الفلاتر)` : ''}. هل تريد المتابعة؟`
            : ''
        }
      />
    </>
  );
}
