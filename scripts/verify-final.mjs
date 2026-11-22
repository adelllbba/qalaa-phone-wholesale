/**
 * تحقق حي نهائي — جلسة محقونة عبر localStorage (بلا نموذج دخول هش):
 * 1) API login بسر الخزنة → حقن الجلسة → لوحة التحكم → لا زر خصوصية → تغيير السر من الأمان
 * 2) API login بالسر الجديد → إثبات الخادم
 * 3) استعادة سر الخزنة عبر service key → تحقق نهائي
 * السران ينتهيان كما بدآ: QALAA-OWNER-PASSWORD في الخزنة.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'https://qalaa-phone.pages.dev';
const URL_SUPA = process.env.SUPA_URL ?? '';
const ANON = process.env.SUPA_ANON ?? '';
const SERVICE = process.env.SUPA_SERVICE ?? '';
const EMAIL = 'abdaryu6@gmail.com';
const OWNER_PASS = process.env.OWNER_PASSWORD ?? '';
const TEMP_PASS = process.env.TEMP_PASSWORD ?? '';
const REF = 'qshflxreukuuuurampkz';
const STORAGE_KEY = `sb-${REF}-auth-token`;
mkdirSync('reports/verify', { recursive: true });

if (!URL_SUPA || !ANON || !SERVICE || !OWNER_PASS || !TEMP_PASS) throw new Error('ناقص متغيرات');

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const log = (m) => console.log('[verify]', m);
let n = 0;
const shot = async (name) => {
  n += 1;
  await page.screenshot({ path: `reports/verify/${String(n).padStart(2, '0')}-${name}.png`, timeout: 8000 }).catch(() => undefined);
};

const apiLogin = async (pass) => {
  const res = await fetch(`${URL_SUPA}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: pass }),
  });
  const d = await res.json();
  if (!d.access_token) throw new Error('API login فشل: ' + JSON.stringify(d).slice(0, 150));
  return d;
};

/** حقن جلسة supabase-js في localStorage — يسترجعها التطبيق عند الإقلاع */
async function injectSession(session) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
  await page.evaluate(
    ([key, sess]) => {
      window.localStorage.setItem(key, JSON.stringify(sess));
    },
    [STORAGE_KEY, session],
  );
}

const h1 = async () => (await page.textContent('h1').catch(() => '')) ?? '';

try {
  // ═══ المرحلة 1: حقن جلسة المالك → لوحة التحكم مباشرة ═══
  const ownerSession = await apiLogin(OWNER_PASS);
  await injectSession(ownerSession);
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(2000);
  const t1 = await h1();
  log('بعد الحقن: h1=' + t1);
  await shot('01-injected-dashboard');
  if (!t1.includes('لوحة التحكم')) throw new Error('الجلسة المحقونة لم تفتح اللوحة');

  // ═══ المرحلة 2: الخصوصية أزيلت كليًا ═══
  const privacyButtons = await page.locator('header button[aria-label*="الخصوصية"]').count();
  const blurred = await page.evaluate(() => document.querySelectorAll('.blur-md').length);
  log(`خصوصية: أزرار=${privacyButtons} ممشوط=${blurred} (المطلوب 0/0)`);
  if (privacyButtons !== 0 || blurred !== 0) throw new Error('بقايا خصوصية!');

  // ═══ المرحلة 3: تغيير السر من لوحة التحكم إلى المؤقت ═══
  await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('button')];
    tabs.find((b) => b.textContent?.trim() === 'الأمان')?.click();
  });
  await page.waitForTimeout(500);
  await page.locator('input[type="password"]').first().fill(TEMP_PASS);
  await page.locator('input[type="password"]').nth(1).fill(TEMP_PASS);
  await page.getByRole('button', { name: 'تحديث كلمة المرور' }).click();
  await page.waitForSelector('text=تغيّرت كلمة المرور', { timeout: 10000 });
  log('تغيّر السر من لوحة التحكم ✓');
  await shot('02-password-changed');

  // ═══ المرحلة 4: الدخول بالسر الجديد عبر API (إثبات الخادم) ═══
  const reLogin = await apiLogin(TEMP_PASS);
  log('دخول API بالسر الجديد ✓ (sub=' + reLogin.user.id.slice(0, 8) + ')');

  // ═══ المرحلة 5: استعادة سر الخزنة عبر service key (admin) ═══
  const restoreRes = await fetch(`${URL_SUPA}/auth/v1/admin/users/${reLogin.user.id}`, {
    method: 'PUT',
    headers: { apikey: ANON, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: OWNER_PASS }),
  });
  if (!restoreRes.ok) throw new Error('استعادة السر المخزن فشلت: ' + restoreRes.status);
  log('استعادة سر الخزنة ✓ (200)');

  // ═══ المرحلة 6: تحقق نهائي بالسر المخزن ═══
  const finalLogin = await apiLogin(OWNER_PASS);
  log('الدخول النهائي بالسر المخزن ✓ (sub=' + finalLogin.user.id.slice(0, 8) + ')');
  await shot('03-final-verified');
  log('═ كل المراحل نجحت ═');
} catch (e) {
  await shot('FAIL');
  console.error('[verify] FAIL:', String(e).slice(0, 250));
  console.error('[verify] URL:', page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}
