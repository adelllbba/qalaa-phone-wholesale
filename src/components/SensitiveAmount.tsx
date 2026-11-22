import { formatDZD, formatNumber } from '../utils/format';

interface SensitiveAmountProps {
  value: number;
  className?: string;
  /** false = رقم مجرد بلا عملة (كمّيات) */
  currency?: boolean;
}

/** منسق المبالغ الموحد — tabular-nums + صيغة الدينار (وضع الخصوصية أزيل بأمر القائد) */
export function SensitiveAmount({ value, className, currency = true }: SensitiveAmountProps) {
  const text = currency ? formatDZD(value) : formatNumber(value);
  return <span className={`num inline-block ${className ?? ''}`}>{text}</span>;
}
