import { NAV_ITEMS, type PageId } from './nav';
import { useAuthStore } from '../../stores/auth';
import { useAlertsCount } from '../../hooks/useAlerts';
import { cn } from '../../utils/cn';

interface BottomNavProps {
  page: PageId;
  onNavigate: (p: PageId) => void;
}

/** شريط التنقل السفلي — الهاتف فقط، 5 تبويبات أساسية */
export function BottomNav({ page, onNavigate }: BottomNavProps) {
  const role = useAuthStore((s) => s.role);
  const alertsCount = useAlertsCount();
  const items = NAV_ITEMS.filter((i) => i.mobile && (role !== 'assistant' || !i.adminOnly));

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur md:hidden"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 6px)' }}
    >
      <div className="grid grid-cols-5">
        {items.map((item) => {
          const active = item.id === page;
          const Icon = item.icon;
          const badge = item.id === 'alerts' && alertsCount > 0 ? alertsCount : null;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center gap-1 pt-2 pb-1 text-[10px] font-medium transition-colors',
                active ? 'text-primary' : 'text-muted hover:text-fg',
              )}
            >
              <span className="relative">
                <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.75} />
                {badge !== null && (
                  <span className="num absolute -top-1.5 -start-2 rounded-full bg-warn px-1 text-[9px] font-bold text-white">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </span>
              <span>{item.short}</span>
              <span
                className={cn(
                  'h-0.5 w-6 rounded-full transition-colors',
                  active ? 'bg-primary' : 'bg-transparent',
                )}
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
