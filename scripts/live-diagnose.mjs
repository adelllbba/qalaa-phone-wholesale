/**
 * تشخيص حي على النسخة المنشورة: زر الخصوصية + حالة الجلسة + الفريق.
 * يستخدم حساب المالك من متغيرات البيئة.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'https://qalaa-phone.pages.dev';
const EMAIL = process.env.OWNER_EMAIL ?? 'abdaryu6@gmail.com';
const PASS = process.env.OWNER_PASSWORD ?? '';
mkdirSync('reports/diagnose', { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const log = (m) => console.log('[diag]', m);
let n = 0;
const shot = async (name) => {
  n += 1;
  await page.screenshot({ path: `reports/diagnose/${String(n).padStart(2, '0')}-${name}.png`, timeout: 8000 }).catch(() => undefined);
};

try {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1500);
  log('URL بعد الفتح: ' + page.url());
  await shot('open');

  const h1 = await page.textContent('h1').catch(() => '(لا h1)');
  log('h1: ' + h1);

  // لو ظهر جدار الدخول — سجل الدخول
  const emailField = page.locator('input[type="email"]');
  if (await emailField.isVisible().catch(() => false)) {
    log('جدار الدخول ظاهر — أسجل دخول المالك');
    await emailField.fill(EMAIL);
    await page.locator('input[type="password"]').fill(PASS);
    await page.getByRole('button', { name: /تسجيل الدخول/ }).click();
    // التقاط أي رسالة خطأ من الإشعارات ثم انتظار اللوحة حتى 40 ثانية
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(2000);
      const toast = await page.locator('[data-sonner-toast]').textContent().catch(() => '');
      if (toast && toast.trim()) log('إشعار: ' + toast.trim().slice(0, 120));
      const t = await page.textContent('h1').catch(() => '');
      if (t?.includes('لوحة التحكم')) break;
      if (i === 8) await shot('login-wait');
    }
    const t = await page.textContent('h1').catch(() => '');
    log('h1 بعد الدخول: ' + t);
    if (!t?.includes('لوحة التحكم')) throw new Error('الدخول لم يصل اللوحة');
    log('دخول ناجح');
    await shot('after-login');
  }

  // فحص زر الخصوصية في الهيدر
  const privacyBtn = page.locator('header button[aria-label*="الخصوصية"], header button[title*="الخصوصية"]').first();
  const privacyVisible = await privacyBtn.isVisible().catch(() => false);
  log('زر الخصوصية ظاهر: ' + privacyVisible);
  if (!privacyVisible) {
    // عدّ أزرار الهيدر كلها لرؤية ما هو موجود
    const headerButtons = await page.locator('header button').allTextContents();
    const labels = await page.locator('header button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.getAttribute('title') ?? e.textContent?.trim().slice(0, 20)));
    log('أزرار الهيدر: ' + JSON.stringify(labels));
  }

  // فعليًا: انقر الزر وراقب العتمة
  if (privacyVisible) {
    const blurredBefore = await page.evaluate(() => document.querySelectorAll('.blur-md').length);
    log('عناصر ممشوطة قبل النقر: ' + blurredBefore);
    await privacyBtn.click();
    await page.waitForTimeout(600);
    const blurredAfter = await page.evaluate(() => document.querySelectorAll('.blur-md').length);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('qalaa-ui') || '{}'));
    log(`بعد النقر: ممشوط=${blurredAfter} | qalaa-ui=${JSON.stringify(stored.state ?? stored)}`);
    await shot('privacy-toggled');
    // أعد الحالة
    await privacyBtn.click();
    await page.waitForTimeout(400);
  } else {
    await shot('privacy-missing');
  }

  // الإعدادات: هل يوجد تغيير كلمة مرور؟
  await nav2(page, 'الإعدادات');
  const settingsText = await page.locator('main').textContent();
  const hasPasswordChange = /كلمة المرور|تغيير كلمة/.test(settingsText ?? '');
  log('تغيير كلمة المرور موجود في الإعدادات: ' + hasPasswordChange);
  await shot('settings');

  // حالة الجلسة والتخزين
  const auth = await page.evaluate(() => JSON.parse(localStorage.getItem('qalaa-auth') || '{}'));
  log('qalaa-auth المخزن: ' + JSON.stringify(auth.state ?? {}).slice(0, 200));
} catch (e) {
  await shot('FAIL');
  console.error('[diag] FAIL:', String(e).slice(0, 250));
  console.error('[diag] URL:', page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}

async function nav2(page, label) {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: label }).first().click();
  await page.waitForTimeout(600);
}
