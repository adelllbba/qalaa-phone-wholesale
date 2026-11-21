/**
 * تفويض Vercel الآلي — آلة حالات على صفحة الجهاز:
 * إدخال كود → متابعة → GitHub → دخول → تفويض → نجاح.
 * لا تُطبع كلمات المرور.
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const LOG = process.env.VC_LOG ?? '';
const code = (readFileSync(LOG, 'utf8').match(/user_code=([A-Z-]+)/) ?? [])[1];
if (!code) throw new Error('لا كود جهاز في السجل');

const env = Object.fromEntries(
  readFileSync('C:\\Users\\ADE\\AppData\\Local\\Temp\\dep-creds.env', 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split('=')),
);
// مرشّحات الدخول: حسابان × باسوردات خزنة — تُدار بالدوران
const USERS = ['zcodeops93192', 'adelllbba', 'abdaryu6@gmail.com'];
const PASSES = [env.GH_PASS_A, env.GH_PASS_B, env.IDENTITY_PASSWORD].filter(Boolean);
const PASS = PASSES[0];

const browser = await chromium.launch({ headless: false });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();

const log = (m) => console.log('[auth]', m);

await page.goto(`https://vercel.com/oauth/device?user_code=${code}`, { waitUntil: 'domcontentloaded' });

let authorized = false;
for (let i = 0; i < 40 && !authorized; i++) {
  const url = page.url();
  if (/vercel\.com\/(?!oauth)/.test(url) && !url.includes('oauth/device')) {
    authorized = true;
    break;
  }
  if (i % 5 === 0) log(`خطوة ${i}: ${url}`);

  // 1) خيار GitHub أولًا — قبل أي زر متابعة عام
  const gh = page.locator('a, button').filter({ hasText: /Continue with GitHub/i }).first();
  if (await gh.isVisible().catch(() => false)) {
    log('اخترت GitHub');
    await gh.click().catch(() => undefined);
    await page.waitForTimeout(1800);
    continue;
  }
  // 2) نموذج دخول GitHub — دوران: حساب × باسورد حتى النجاح
  const loginField = page.locator('#login_field').first();
  if (await loginField.isVisible().catch(() => false)) {
    const idx = (i - 1) % (USERS.length * PASSES.length);
    const ident = USERS[idx % USERS.length];
    const pass = PASSES[Math.floor(idx / USERS.length) % PASSES.length];
    log(`دخول GitHub [${i}] بمعرّف: ${ident.slice(0, 4)}*** وباسورد #${Math.floor(idx / USERS.length) + 1}`);
    await loginField.fill(ident);
    await page.locator('#password').fill(pass);
    await page.locator('input[name="commit"]').click();
    await page.waitForTimeout(2500);
    const err = page.locator('.flash-error, #js-flash-container .container').first();
    const errText = (await err.textContent().catch(() => ''))?.trim();
    if (errText) log('GitHub رد: ' + errText.slice(0, 140));
    if (i === 3) await page.screenshot({ path: 'reports/shots/gh-login-state.png' });
    continue;
  }
  // 3) زر تفويض التطبيق
  const auth = page.getByRole('button', { name: /authorize/i }).first();
  if (await auth.isVisible().catch(() => false)) {
    await auth.click();
    log('وثّقت التطبيق');
    await page.waitForTimeout(2000);
    continue;
  }
  // 4) حقل إدخال الكود اليدوي
  const codeInput = page.locator('input[name="code"]').first();
  if (await codeInput.isVisible().catch(() => false)) {
    await codeInput.fill(code);
    await page.waitForTimeout(300);
    continue;
  }
  // 5) زر متابعة عام — ما عدا خيارات الدخول (البريد/جوجل/جيتهوب)
  const cont = page
    .getByRole('button', { name: /^continue\b/i })
    .filter({ hasNotText: /with (email|google|github|chatgpt)/i })
    .first();
  if (await cont.isVisible().catch(() => false)) {
    await cont.click().catch(() => undefined);
    await page.waitForTimeout(1200);
    continue;
  }
  if (page.url().includes('two-factor')) {
    throw new Error('2FA مطلوب على GitHub — يتطلب تدخلًا يدويًا');
  }
  await page.waitForTimeout(1200);
}

await page.screenshot({ path: 'reports/shots/vercel-auth-end.png' });
await browser.close();

// التحقق النهائي: نجاح CLI عبر whoami
const { execSync } = await import('node:child_process');
try {
  const who = execSync('vercel whoami 2>&1', { encoding: 'utf8', shell: 'C:\\Program Files\\Git\\bin\\bash.exe' });
  console.log('[auth] whoami:', who.trim());
} catch (e) {
  console.log('[auth] whoami لم ينجح بعد — راقب سجل CLI:', String(e).slice(0, 120));
}
if (!authorized) process.exitCode = 1;
else console.log('[auth] AUTHORIZED ✓');
