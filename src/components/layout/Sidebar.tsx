import { Castle, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { NAV_ITEMS, type PageId } from './nav';
import { useUIStore } from '../../stores/ui';
import { useAuthStore } from '../../stores/auth';
import { useAlertsCount } from '../../hooks/useAlerts';
import { cn } from '../../utils/cn';

interface SidebarProps {
  page: PageId;
  onNavigate: (p: PageId) => void;
}

/** الشريط الجانبي — سطح المكتب فقط، يظهر يمينًا تلقائيًا (RTL: أول عنصر في flex) */
export function Sidebar({ page, onNavigate }: SidebarProps) {
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const role = useAuthStore((s) => s.role);
  const alertsCount = useAlertsCount();

  const items = NAV_ITEMS.filter((i) => role !== 'assistant' || !i.adminOnly);

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-l border-line bg-surface transition-[width] duration-200 md:flex',
        collapsed ? 'w-[68px]' : 'w-60',
      )}
    >
      {/* الهوية */}
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/15">
          <Castle className="h-4.5 w-4.5 text-primary" strokeWidth={1.75} />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight">قلعة فون</p>
            <p className="truncate text-[11px] leading-tight text-muted">إدارة الجملة</p>
          </div>
        )}
      </div>

      {/* التنقل */}
      <nav className="flex-1 space-y-1 overflow-y-auto p-2">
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
              title={collapsed ? item.label : undefined}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors',
                collapsed && 'justify-center px-0',
                active
                  ? 'border-s-2 border-s-primary bg-elevated text-fg'
                  : 'border-s-2 border-s-transparent text-muted hover:bg-elevated/60 hover:text-fg',
              )}
            >
              <Icon className="h-4.5 w-4.5 shrink-0" strokeWidth={1.75} />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {badge !== null && (
                <span
                  className={cn(
                    'num ms-auto shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                    collapsed ? 'absolute' : '',
                    'bg-warn/15 text-warn',
                  )}
                >
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* الطي */}
      <div className="border-t border-line p-2">
        <button
          type="button"
          onClick={toggleSidebar}
          title={collapsed ? 'توسيع القائمة' : 'طي القائمة'}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] text-muted transition-colors hover:bg-elevated/60 hover:text-fg',
            collapsed && 'justify-center px-0',
          )}
        >
          {collapsed ? (
            <PanelRightOpen className="h-4.5 w-4.5 shrink-0" strokeWidth={1.75} />
          ) : (
            <>
              <PanelRightClose className="h-4.5 w-4.5 shrink-0" strokeWidth={1.75} />
              <span>طي القائمة</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
