import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, ChevronDown, Plus, Tag } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Category } from '../db/dexie';
import { createCategory, errMsg } from '../db/ops';
import { useEscape } from './ui';
import { cn } from '../utils/cn';

interface CreatableCategorySelectProps {
  value: string | null;
  onChange: (id: string | null) => void;
}

/**
 * اختيار صنف مرن — بلا أي تصلّب:
 * يعرض الأصناف الحيّة، ويقبل كتابة اسم جديد وإنشاءه فورًا (Enter أو زر الإضافة).
 */
export function CreatableCategorySelect({ value, onChange }: CreatableCategorySelectProps) {
  const categories = useLiveQuery(() => db.categories.toArray(), [], [] as Category[]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEscape(() => setOpen(false), open);

  const active = categories.filter((c) => c.sync_status !== 'deleted');
  const selected = active.find((c) => c.id === value) ?? null;
  const q = query.trim().toLowerCase();
  const filtered = q ? active.filter((c) => c.name.toLowerCase().includes(q)) : active;
  const exact = q ? active.find((c) => c.name.toLowerCase() === q) : undefined;
  const canCreate = q.length > 0 && !exact;

  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  const create = async () => {
    setBusy(true);
    try {
      const cat = await createCategory(query);
      toast.success(`أُنشئ الصنف «${cat.name}»`);
      onChange(cat.id);
      setOpen(false);
      setQuery('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-9 w-full items-center gap-2 rounded-md border border-line bg-bg px-3 text-sm transition-colors',
          open && 'border-primary/60',
        )}
      >
        <Tag className="h-3.5 w-3.5 shrink-0 text-muted" />
        <span className={cn('flex-1 truncate text-start', !selected && 'text-muted')}>
          {selected ? selected.name : 'اختر صنفًا أو اكتب اسمًا جديدًا'}
        </span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <>
          {/* طبقة إمساك النقر خارج القائمة */}
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-line bg-surface shadow-xl">
            <div className="border-b border-line p-2">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (exact) pick(exact.id);
                    else if (canCreate) void create();
                  }
                }}
                placeholder='اكتب للبحث أو لإنشاء — مثل: "ساعات ذكية"'
                className="h-8 w-full rounded-md border border-line bg-bg px-2.5 text-[13px] outline-none placeholder:text-muted focus:border-primary/60"
              />
            </div>

            <div className="max-h-56 overflow-y-auto p-1">
              {selected && (
                <button
                  type="button"
                  onClick={() => pick(null)}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-muted transition-colors hover:bg-elevated"
                >
                  <span className="flex h-3.5 w-3.5 items-center justify-center text-muted">×</span>
                  بدون صنف
                </button>
              )}
              {filtered.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => pick(c.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] transition-colors hover:bg-elevated',
                    c.id === value ? 'font-semibold text-fg' : 'text-fg/90',
                  )}
                >
                  <Check className={cn('h-3.5 w-3.5', c.id === value ? 'text-primary' : 'text-transparent')} />
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
              {filtered.length === 0 && !canCreate && (
                <p className="px-2.5 py-3 text-center text-xs text-muted">لا أصناف مطابقة</p>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={() => void create()}
                  disabled={busy}
                  className="mt-1 flex w-full items-center gap-2 rounded-md border border-dashed border-primary/40 bg-primary/5 px-2.5 py-2 text-[13px] font-semibold text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  إضافة صنف جديد: «{query.trim()}»
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
