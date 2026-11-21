import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const rawKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

/** التحقق مما إذا كانت إعدادات Supabase متوفرة وصحيحة وليست مجرد نصوص توضيحية */
export const isSupabaseConfigured: boolean = Boolean(
  rawUrl &&
    rawKey &&
    !rawUrl.includes('YOUR-PROJECT') &&
    !rawKey.includes('YOUR-ANON') &&
    (rawUrl.startsWith('https://') || rawUrl.startsWith('http://')),
);

const DUMMY_URL = 'https://offline-demo.supabase.co';
const DUMMY_KEY = 'offline-demo-anon-key-qalaa-phone';

/**
 * عميل Supabase الرئيسي (Offline-First)
 * عند غياب المتغيرات، يعمل بوضع Demo Mode محلي دون أن ينهار التطبيق.
 */
export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? rawUrl : DUMMY_URL,
  isSupabaseConfigured ? rawKey : DUMMY_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
  },
);

/**
 * عميل Supabase ثانوي غير مستمر (Zero-Backend Free Tier Pattern)
 * يُستخدم لإنشاء حسابات المساعدين دون تسجيل خروج المدير الحالي
 */
export function createSecondaryClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  return createClient(rawUrl, rawKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
