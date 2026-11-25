import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../utils/cn';

/* ============================================================
   عناصر واجهة مشتركة — طويلة العمر ومقتصدة
   ============================================================ */

export const inputCls =
  'h-9 w-full rounded-md border border-line bg-bg px-3 text-sm text-fg outline-none transition-colors placeholder:text-muted focus:border-primary/60 disabled:opacity-50';

export const btnGhost =
  'flex items-center gap-1.5 rounded-md border border-line px-2.5 h-9 text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-fg disabled:opacity-50';

export const btnPrimary =
  'flex items-center gap-1.5 rounded-md bg-primary px-3 h-9 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50';

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export function Field({ label, hint, error, children }: FieldProps) {
  return (
    <div className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-[11px] text-debt">{error}</span>}
    </div>
  );
}

/** إغلاق بـ Escape — للقوائم والنوافذ العائمة */
export function useEscape(onClose: () => void, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, onClose]);
}

/* ------------------------------------------------------------
   Drawer جانبي — يدخل من اليسار (نهاية RTL)، الشريط الجانبي يمين
   ------------------------------------------------------------ */

interface SlideOverProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  wide?: boolean;
  /** حارس متداخل: إن رجعت true لا يغلق — لنافذة مفتوحة فوق هذه */
  guardClose?: () => boolean;
  /** منع الإغلاق العرضي بالنقر على الخلفية افتراضيًا لحماية البيانات المدخلة */
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

export function SlideOver({
  open,
  onClose,
  title,
  subtitle,
  wide,
  guardClose,
  closeOnBackdrop = false,
  children,
}: SlideOverProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(guardClose?.() ?? false)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prevFocus?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, guardClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={closeOnBackdrop ? onClose : undefined}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          'animate-drawer absolute inset-y-0 left-0 flex w-full flex-col border-e border-line bg-surface shadow-2xl outline-none',
          wide ? 'sm:max-w-xl' : 'sm:max-w-md',
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h2 className="text-sm font-bold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------
   Modal صغيرة مركزية
   ------------------------------------------------------------ */

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

export function Modal({ open, onClose, title, closeOnBackdrop = false, children }: ModalProps) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={closeOnBackdrop ? onClose : undefined}
      />
      <div
        ref={boxRef}
        tabIndex={-1}
        className="relative flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------
   تأكيد الإجراء الخطير — بديل عربي أنيق عن window.confirm
   ------------------------------------------------------------ */

interface ConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  body: string;
  confirmLabel?: string;
  busy?: boolean;
}

export function ConfirmModal({ open, onCancel, onConfirm, title, body, confirmLabel = 'حذف', busy }: ConfirmModalProps) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <p className="text-sm leading-relaxed text-muted">{body}</p>
      <div className="mt-5 flex justify-start gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="flex h-9 items-center gap-1.5 rounded-md bg-debt px-3.5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {confirmLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={btnGhost}>
          إلغاء
        </button>
      </div>
    </Modal>
  );
}
