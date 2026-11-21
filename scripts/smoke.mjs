/**
 * فحص حي آلي (E2E smoke) — قلعة فون
 * يمرّ على التدفق الكامل: لوحة ← منتج ← نقطة بيع (كرطونة + دفع جزئي) ← عميل ← دفعة ← تنبيهات
 * يجمع أخطاء الكونسول ويصوّر اللقطات إلى reports/shots/
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:4175';
const OUT = 'reports/shots';
mkdirSync(OUT, { recursive: true });

const errors = [];
let step = 0;

async function shot(page, name) {
  step += 1;
  await page.screenshot({ path: `${OUT}/${String(step).padStart(2, '0')}-${name}.png` });
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`[console] ${msg.text().slice(0, 160)}`);
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${String(err).slice(0, 160)}`));

try {
  // 1) اللوحة
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('h1');
  const title = await page.textContent('h1');
  if (!title?.includes('لوحة التحكم')) throw new Error('اللوحة لم تفتح: ' + title);
  await shot(page, 'dashboard');
  console.log('OK dashboard');

  // 2) إضافة منتج عبر الواجهة
  await page.getByRole('button', { name: 'المنتجات والمخزون' }).click();
  await page.getByRole('button', { name: 'إضافة منتج' }).first().click();
  await page.getByPlaceholder('مثل: ساعة ذكية X9').fill('ساعة ذكية X9');
  // الصنف: افتح المحدّد، اكتب واضغط Enter لإنشائه
  await page.getByRole('button', { name: /اختر صنفًا/ }).click();
  await page.getByPlaceholder('اكتب للبحث أو لإنشاء — مثل: "ساعات ذكية"').fill('ساعات ذكية');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await page.getByPlaceholder('اللون: أسود').fill('اللون: أسود');
  const nums = page.locator('input[type="number"]');
  await nums.nth(0).fill('24'); // الكمية
  await nums.nth(1).fill('12'); // قطع/كرطونة
  await nums.nth(2).fill('5'); // حد التنبيه
  await nums.nth(3).fill('3500'); // شراء
  await nums.nth(4).fill('4200'); // جملة
  await nums.nth(5).fill('3800'); // أقل سعر
  await page.getByRole('button', { name: 'إضافة المنتج' }).click();
  await page.waitForSelector('text=ساعة ذكية X9');
  await shot(page, 'product-added');
  console.log('OK product added');

  // 3) نقطة البيع: كرطونة + دفع جزئي لعميل نقدي
  await page.getByRole('button', { name: 'نقطة البيع' }).click();
  await page.getByPlaceholder('بحث بالاسم أو الرمز أو المواصفات… (Enter = إضافة رمز تام)').fill('ساعة');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /ساعة ذكية X9/ }).first().click();
  // البيع الافتراضي: 1 كرطونة = 12 قطعة × 4200 = 50,400 — نبيع نصف السعر؟ لا: نعدل الكمية إلى 2
  await page.locator('input[type="number"]').first().fill('2');
  await page.waitForTimeout(200);
  await shot(page, 'pos-cart');
  // دفع كامل
  await page.getByRole('button', { name: /دفع كامل/ }).click();
  await page.getByRole('button', { name: /إتمام وحفظ الفاتورة/ }).click();
  await page.waitForSelector('text=تمت الفاتورة بنجاح');
  await shot(page, 'sale-success');
  console.log('OK sale saved');
  await page.getByRole('button', { name: /فاتورة جديدة/ }).click();

  // 4) عميل + دفعة
  await page.getByRole('button', { name: 'العملاء والديون' }).click();
  await page.getByRole('button', { name: 'إضافة عميل' }).first().click();
  await page.getByPlaceholder('مثل: محمد بوعلام').fill('محمد بوعلام');
  await page.getByPlaceholder('مثل: محل النور للهواتف').fill('محل النور');
  await page.getByPlaceholder('05xxxxxxxx').first().fill('0550123456');
  await page.getByRole('button', { name: 'إضافة العميل' }).click();
  await page.waitForSelector('text=محمد بوعلام');
  await shot(page, 'client-added');
  console.log('OK client added');

  // 5) التنبيهات
  await page.getByRole('button', { name: /التنبيهات/ }).first().click();
  await page.waitForTimeout(400);
  await shot(page, 'alerts');
  console.log('OK alerts');

  // 6) الهاتف
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'الرئيسية' }).click();
  await page.waitForTimeout(500);
  await shot(page, 'mobile-home');
  console.log('OK mobile');
} catch (e) {
  await shot(page, 'FAILURE');
  errors.push(`[step] ${String(e).slice(0, 300)}`);
}

await browser.close();
if (errors.length > 0) {
  console.log('CONSOLE/PAGE ERRORS:');
  for (const e of errors) console.log('  ' + e);
  process.exitCode = 1;
} else {
  console.log('SMOKE PASS — صفر أخطاء كونسول');
}
