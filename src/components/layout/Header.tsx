import { useLiveQuery } from 'dexie-react-hooks';
import { Eye, EyeOff, LogOut, Moon, Sun } from 'lucide-react';
import { countPendingSync } from '../../db/dexie';
import { useUIStore } from '../../stores/ui';
import { useAuthStore } from '../../stores/auth';
import { useSyncStore } from '../../services/syncEngine';
import { cn } from '../../utils/cn';

interface HeaderProps {
  title: string;
}

/** حبة حالة المزامنة — قابلة للنقر لمزامنة فورية، حيّة من Dexie + حالة المحرك */
function SyncPill() {
  const pending = useLiveQuery(() => countPendingSync(), []);
  const status = useSyncStore((s) => s.status);
  const syncNow = useSyncStore((s) => s.syncNow);
  const errorMessage = useSyncStore((s) => s.errorMessage);

  const label =
    status === 'syncing'
      ? 'جارٍ المزامنة…'
      : status === 'error'
        ? 'خطأ مزامنة'
        : status === 'offline'
          ? 'أوفلاين — محفوظ محليًا'
          : pending === undefined
            ? 'جارٍ الفحص…'
            : pending === 0
              ? 'متزامن'
              : `بانتظار المزامنة (${pending})`;

  const tone =
    status === 'error'
      ? 'border-debt/40 text-debt'
      : status === 'offline'
        ? 'border-line text-muted'
        : status === 'syncing'
          ? 'border-primary/40 text-primary'
          : pending !== undefined && pending > 0
            ? 'border-warn/40 text-warn'
            : 'border-line text-muted';

  const dot =
    status === 'error'
      ? 'bg-debt'
      : status === 'syncing'
        ? 'animate-pulse bg-primary'
        : pending !== undefined && pending > 0
          ? 'animate-pulse bg-warn'
          : 'bg-profit';

  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      title={errorMessage ?? 'انقر للمزامنة الآن'}
      className={cn(
        'num flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors hover:bg-elevated',
        tone,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} />
      {label}
    </button>
  );
}

function HeaderButton({
  onClick,
  title,
  active,
  children,
}: {
  onClick: () => void;
  title: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={cn(
        'flex h-8 w-8 items-center justify-center rounded-md border transition-colors',
        active
          ? 'border-primary/40 bg-primary/10 text-primary'
          : 'border-line text-muted hover:bg-elevated hover:text-fg',
      )}
    >
      {children}
    </button>
  );
}

/** الهيدر العلوي: عنوان الصفحة + المزامنة + الخصوصية + الثيم + الخروج */
export function Header({ title }: HeaderProps) {
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const privacyMode = useUIStore((s) => s.privacyMode);
  const togglePrivacy = useUIStore((s) => s.togglePrivacy);
  const role = useAuthStore((s) => s.role);
  const logout = useAuthStore((s) => s.logout);
  const userName = useAuthStore((s) => s.user?.name);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-bg/80 px-4 backdrop-blur md:px-6">
      <h1 className="text-sm font-semibold">{title}</h1>

      <div className="flex items-center gap-2">
        <SyncPill />

        {/* المساعد: الخصوصية مفروضة عليه دائمًا — شارة بلا زر تفعيل */}
        {role === 'assistant' ? (
          <span
            className="flex h-8 w-8 items-center justify-center rounded-md border border-primary/40 bg-primary/10 text-primary"
            title="وضع الخصوصية مفروض على المساعد"
          >
            <EyeOff className="h-4 w-4" />
          </span>
        ) : (
          <HeaderButton
            onClick={togglePrivacy}
            title={privacyMode ? 'إيقاف وضع الخصوصية' : 'تفعيل وضع الخصوصية — إخفاء المبالغ'}
            active={privacyMode}
          >
            {privacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </HeaderButton>
        )}

        <HeaderButton
          onClick={toggleTheme}
          title={theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </HeaderButton>

        <button
          type="button"
          onClick={() => void logout()}
          title={`تسجيل الخروج (${userName ?? ''})`}
          aria-label="تسجيل الخروج"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-elevated hover:text-debt"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
