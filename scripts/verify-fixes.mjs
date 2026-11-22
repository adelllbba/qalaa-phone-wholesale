/**
 * تحقق حي نهائي: إزالة الخصوصية + تغيير كلمة المرور من اللوحة فعليًا.
 * يغيّر السر إلى مؤقت ثم يعيده إلى سر الخزنة — ويثبت الدخول بكليهما.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'https://qalaa-phone.pages.dev';
const EMAIL = process.env.OWNER_EMAIL ?? 'abdaryu6@gmail.com';
const OLD_PASS = process.env.OWNER_PASSWORD ?? '';
const TEMP_PASS = process.env.TEMP_PASSWORD ?? '';
mkdirSync('reports/verify', { recursive: true });

if (!OLD_PASS || !TEMP_PASS) throw new Error('ناقص: OWNER_PASSWORD أو TEMP_PASSWORD');

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const log = (m) => console.log('[verify]', m);
let n = 0;
const shot = async (name) => {
  n += 1;
  await page.screenshot({ path: `reports/verify/${String(n).padStart(2, '0')}-${name}.png`, timeout: 8000 }).catch(() => undefined);
};

const login = async (pass) => {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const emailField = page.locator('input[type="email"]');
  if (await emailField.isVisible().catch(() => false)) {
    await emailField.fill(EMAIL);
    await page.locator('input[type="password"]').fill(pass);
    await page.getByRole('button', { name: /تسجيل الدخول/ }).click();
    await page.waitForSelector('h1:has-text("لوحة التحكم")', { timeout: 45000 });
    return true;
  }
  return false;
};

try {
  // 1) دخول بالسر المخزن
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  let emailField = page.locator('input[type="email"]');
  if (!(await emailField.isVisible().catch(() => false))) {
    // قد توجد جلسة — خرج أولًا
    await page.getByRole('button', { name: 'تسجيل الخروج' }).click().catch(() => undefined);
    await page.waitForTimeout(800);
  }
  await login(OLD_PASS);
  log('دخول بالسر المخزن ✓');
  await shot('login-old');

  // 2) التحقق: لا زر خصوصية في الهيدر ولا أي عنصر ممشوط
  const privacyButtons = await page.locator('header button[aria-label*="الخصوصية"]').count();
  const blurred = await page.evaluate(() => document.querySelectorAll('.blur-md').length);
  log(`أزرار خصوصية: ${privacyButtons} (المطلوب 0) | عناصر ممشوطة: ${blurred} (المطلوب 0)`);
  if (privacyButtons !== 0 || blurred !== 0) throw new Error('بقايا خصوصية!');

  // 3) الإعدادات → الأمان → تغيير كلمة المرور إلى المؤقت
  await page.keyboard.press('Escape').catch(() => undefined);
  await navSettings(page);
  await page.getByRole('button', { name: 'الأمان' }).click();
  await page.waitForTimeout(400);
  await page.locator('input[type="password"]').first().fill(TEMP_PASS);
  await page.locator('input[type="password"]').nth(1).fill(TEMP_PASS);
  await page.getByRole('button', { name: 'تحديث كلمة المرور' }).click();
  await page.waitForSelector('text=تغيّرت كلمة المرور', { timeout: 8000 });
  log('تغيّرت كلمة المرور من لوحة التحكم ✓');
  await shot('password-changed');

  // 4) خروج ودخول بالسر الجديد — إثبات نهائي
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('header button')].find((b) => (b.getAttribute('aria-label') ?? '') === 'تسجيل الخروج');
    btn?.click();
  });
  await page.waitForTimeout(1500);
  emailField = page.locator('input[type="email"]');
  if (!(await emailField.isVisible().catch(() => false))) {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
  }
  await emailField.fill(EMAIL);
  await page.locator('input[type="password"]').fill(TEMP_PASS);
  await page.getByRole('button', { name: /تسجيل الدخول/ }).click();
  await page.waitForSelector('h1:has-text("لوحة التحكم")', { timeout: 45000 });
  log('دخول بالسر الجديد ✓✓');
  await shot('login-new-pass');

  // 5) إعادة السر إلى سر الخزنة
  await page.keyboard.press('Escape').catch(() => undefined);
  await navSettings(page);
  await page.getByRole('button', { name: 'الأمان' }).click();
  await page.waitForTimeout(400);
  await page.locator('input[type="password"]').first().fill(OLD_PASS);
  await page.locator('input[type="password"]').nth(1).fill(OLD_PASS);
  await page.getByRole('button', { name: 'تحديث كلمة المرور' }).click();
  await page.waitForSelector('text=تغيّرت كلمة المرور', { timeout: 8000 });
  log('عاد السر المخزن ✓ — كل شيء موثق ومغلق');
  await shot('restored');
} catch (e) {
  await shot('FAIL');
  console.error('[verify] FAIL:', String(e).slice(0, 250));
  console.error('[verify] URL:', page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}

async function navSettings(page) {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: 'الإعدادات' }).first().click();
  await page.waitForTimeout(600);
}
