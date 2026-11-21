import type { LucideIcon } from 'lucide-react';

interface PlaceholderProps {
  title: string;
  description: string;
  icon: LucideIcon;
}

/** صفحة مرحلية نظيفة — الطريق موجود والعمل يعمل، والبناء يأتي في مرحلة لاحقة */
export function Placeholder({ title, description, icon: Icon }: PlaceholderProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-elevated">
        <Icon className="h-6 w-6 text-muted" strokeWidth={1.5} />
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      <span className="mt-1 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted">
        قيد البناء
      </span>
    </div>
  );
}
