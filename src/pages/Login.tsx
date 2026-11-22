import { useState } from 'react';
import { Castle, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../stores/auth';
import { isSupabaseConfigured } from '../lib/supabase';

/** شاشة الدخول — جدار حماية النسخة السحابية، ودخول تجريبي للوضع المستقل فقط */
export function LoginPage() {
  const loginWithSupabase = useAuthStore((s) => s.loginWithSupabase);
  const loginAsDemo = useAuthStore((s) => s.loginAsDemo);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const res = await loginWithSupabase(email, password);
    if (!res.success) toast.error(res.error ?? 'فشل تسجيل الدخول');
    else toast.success('أهلاً بعودتك 👋');
    setLoading(false);
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg px-4">
      <div className="w-full max-w-sm">
        {/* الهوية */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-xl bg-primary/15">
            <Castle className="h-7 w-7 text-primary" strokeWidth={1.5} />
          </div>
          <h1 className="text-xl font-bold">قلعة فون</h1>
          <p className="mt-1 text-xs text-muted">نظام إدارة الجملة الاحترافي — يعمل بلا إنترنت ويتزامن سحابيًا</p>
        </div>

        <form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">البريد الإلكتروني</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              dir="ltr"
              placeholder="admin@example.com"
              className="num h-10 w-full rounded-md border border-line bg-bg px-3 text-sm outline-none transition-colors placeholder:text-muted focus:border-primary/60"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">كلمة المرور</span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              dir="ltr"
              placeholder="••••••••"
              className="h-10 w-full rounded-md border border-line bg-bg px-3 text-sm outline-none transition-colors placeholder:text-muted focus:border-primary/60"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-white shadow-xs transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading ? (
              <span>جارٍ التحقق…</span>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>تسجيل الدخول والمزامنة</span>
              </>
            )}
          </button>

          {!isSupabaseConfigured && (
            <div className="mt-5 border-t border-line pt-4 text-center">
              <p className="text-xs text-muted">أو استخدم الوضع التجريبي السريع:</p>
              <div className="mt-2 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    loginAsDemo('admin', 'أحمد (المدير)');
                    toast.success('تم الدخول بالوضع التجريبي (مدير)');
                  }}
                  className="text-xs text-primary underline underline-offset-4 hover:opacity-80"
                >
                  دخول تجريبي كمدير
                </button>
                <span className="text-muted">·</span>
                <button
                  type="button"
                  onClick={() => {
                    loginAsDemo('assistant', 'سمير (مساعد)');
                    toast.success('تم الدخول بالوضع التجريبي (مساعد)');
                  }}
                  className="text-xs text-primary underline underline-offset-4 hover:opacity-80"
                >
                  دخول تجريبي كمساعد
                </button>
              </div>
            </div>
          )}
        </form>

        <p className="mt-5 text-center text-[11px] leading-relaxed text-muted">
          {isSupabaseConfigured
            ? 'الوضع السحابي مفعّل — بياناتك تتزامن بين أجهزتك تلقائيًا'
            : 'الوضع المحلي: البيانات تُحفظ في هذا الجهاز فقط — أضف مفاتيح Supabase في .env للمزامنة'}
        </p>
        <p className="mt-2 text-center text-[11px] text-muted">
          قلعة فون — نظام محلي دائم (Offline-First) محمي ومزامن سحابياً
        </p>
      </div>
    </main>
  );
}
