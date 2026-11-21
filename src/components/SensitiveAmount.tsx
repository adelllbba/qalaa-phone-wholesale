import { useUIStore } from '../stores/ui';
import { cn } from '../utils/cn';
import { formatDZD, formatNumber } from '../utils/format';

interface SensitiveAmountProps {
  value: number;
  className?: string;
  /** false = رقم مجرد بلا عملة (كمّيات) */
  currency?: boolean;
}

/**
 * مبلغ حساس — يُمشَّط عند تفعيل وضع الخصوصية (عين غريبة تمر على الشاشة)
 * أو عندما يكون المستخدم مساعدًا (الخصوصية مفروضة عليه).
 */
export function SensitiveAmount({ value, className, currency = true }: SensitiveAmountProps) {
  const privacyMode = useUIStore((s) => s.privacyMode);
  const text = currency ? formatDZD(value) : formatNumber(value);
  return (
    <span
      className={cn(
        'num inline-block transition-all duration-200',
        privacyMode && 'select-none blur-md',
        className,
      )}
      title={privacyMode ? 'قيمة مخفية — وضع الخصوصية مفعّل' : undefined}
      aria-hidden={privacyMode || undefined}
    >
      {text}
    </span>
  );
}
