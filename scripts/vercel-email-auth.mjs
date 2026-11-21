/**
 * دخول Vercel عبر البريد — جولة واحدة مؤتمتة:
 * صفحة الجهاز → Continue with Email → إرسال تحقق → Gmail (دخول Google بهوية الخزنة) → فتح رسالة التحقق → تأكيد.
 * اللقطات توثق كل مرحلة — إن ظهر تحقق هاتف/جهاز من Google يتوقف بأمان مع توثيق الصورة.
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const LOG = process.env.VC_LOG ?? '';
const code = (readFileSync(LOG, 'utf8').match(/user_code=([A-Z-]+)/) ?? [])[1];
if (!code) throw new Error('لا كود جهاز');

const env = Object.fromEntries(
  readFileSync('C:\\Users\\ADE\\AppData\\Local\\Temp\\dep-creds.env', 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split('=')),
);
const EMAIL = env.IDENTITY_EMAIL ?? 'abdaryu6@gmail.com';
const GPASS = env.IDENTITY_PASSWORD;

const browser = await chromium.launch({ headless: false });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
const log = (m) => console.log('[mail]', m);
let n = 0;
const shot = async (name) => {
  n += 1;
  try {
    await page.screenshot({ path: `reports/shots/mail-${String(n).padStart(2, '0')}-${name}.png`, timeout: 8000 });
  } catch {
    // لقطات Google تتعثر أحيانًا على الخطوط — لا تُفشل التدفق
  }
};

try {
  await page.goto(`https://vercel.com/oauth/device?user_code=${code}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  // تابع حتى خيار البريد
  for (let i = 0; i < 10; i++) {
    const emailBtn = page.getByRole('button', { name: /Continue with Email/i }).first();
    if (await emailBtn.isVisible().catch(() => false)) break;
    const cont = page.getByRole('button', { name: /^continue/i }).first();
    if (await cont.isVisible().catch(() => false)) {
      await cont.click().catch(() => undefined);
    }
    await page.waitForTimeout(1000);
  }
  await page.getByRole('button', { name: /Continue with Email/i }).first().click();
  log('اخترت البريد');
  await page.waitForTimeout(800);

  await page.locator('input[type="email"], input[name="email"]').first().fill(EMAIL);
  await page.getByRole('button', { name: /continue|send/i }).first().click();
  log('أُرسل رابط التحقق إلى: ' + EMAIL);
  await shot('sent');
  await page.waitForTimeout(1500);
  await shot('after-send');

  // Gmail — دخول Google بانتظار صارم لكل شاشة
  await page.goto('https://mail.google.com/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  log('Gmail عند: ' + page.url());
  await shot('gmail-1');

  if (page.url().includes('accounts.google.com') || page.url().includes('ServiceLogin')) {
    // شاشة البريد — حقل Google هو identifierId (نوعه text لا email)
    const em = page.locator('#identifierId, input[name="identifier"]').first();
    await em.waitFor({ state: 'visible', timeout: 20000 }).catch(() => undefined);
    await em.fill(EMAIL);
    await shot('gmail-email-filled');
    await page.getByRole('button', { name: /Next|التالي/i }).click().catch(() => page.keyboard.press('Enter'));
    log('أرسلت البريد لـ Google');
    // شاشة كلمة المرور — حقل Passwd
    const pw = page.locator('input[name="Passwd"], input[type="password"]:visible').first();
    await pw.waitFor({ state: 'visible', timeout: 20000 }).catch(() => undefined);
    await pw.fill(GPASS);
    await shot('gmail-pass-filled');
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: /Next|التالي/i }).click().catch(() => page.keyboard.press('Enter'));
    log('أرسلت كلمة مرور Google');
    await page.waitForTimeout(5000);
    await shot('gmail-after-pass');

    // أي شاشة تحقق إضافية؟
    if (page.url().includes('challenge') || page.url().includes('signin/v2') || page.url().includes('伤病') || /verify|checkup/i.test(page.url())) {
      await shot('google-challenge');
      log('⚠ Google طلب تحققًا إضافيًا — اللقطة توثقه وأتوقف بأمان');
      await browser.close();
      process.exitCode = 2;
      process.exit(2);
    }
    // انتظار صندوق الوارد
    await page.waitForSelector('div[role="main"]', { timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(2000);
    await shot('gmail-inbox');
    log('الصندوق عند: ' + page.url());
  }

  // افتح رسالة Vercel
  const vercelMail = page.locator('div[role="main"] span', { hasText: /Vercel/i }).first();
  if (await vercelMail.isVisible().catch(() => false)) {
    await vercelMail.click();
    log('فتحت رسالة Vercel');
    await page.waitForTimeout(2000);
    await shot('vercel-mail');
    // رابط التحقق
    const link = page.locator('a', { hasText: /Verify|Confirm|Log in/i }).first();
    if (await link.isVisible().catch(() => false)) {
      const href = await link.getAttribute('href');
      log('رابط التحقق موجود — فتحه في نفس الجلسة');
      if (href) await page.goto(href, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2500);
      await shot('verified');
      log('المتصفح عند: ' + page.url());
    } else {
      log('لا رابط تحقق ظاهر في الرسالة — اللقطة توثق الوضع');
    }
  } else {
    log('لا رسالة Vercel في الصندوق بعد — أعد الفحص بعد لحظات');
  }
} catch (e) {
  await shot('FAIL');
  console.error('[mail] FAIL:', String(e).slice(0, 200));
  console.error('[mail] URL:', page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}
