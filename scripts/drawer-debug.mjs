/** تشخيص مصغر: متى يُغلق درج المنتج؟ */
import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: false });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://localhost:4175/products', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const drawerState = async () =>
  await page.evaluate(() => ({
    dialogs: document.querySelectorAll('[role="dialog"]').length,
    bodyOverflow: document.body.style.overflow || '(none)',
  }));

console.log('0:', JSON.stringify(await drawerState()));
await page.getByRole('button', { name: '+ إضافة منتج' }).first().click();
await page.waitForTimeout(800);
console.log('1 بعد النقر:', JSON.stringify(await drawerState()));
await page.waitForTimeout(1500);
console.log('2 بعد 1.5s:', JSON.stringify(await drawerState()));
await page.getByPlaceholder('مثل: ساعة ذكية X9').fill('تشخيص');
await page.waitForTimeout(400);
console.log('3 بعد fill:', JSON.stringify(await drawerState()));
await page.getByRole('button', { name: /اختر صنفًا/ }).click();
await page.waitForTimeout(800);
console.log('4 بعد combobox:', JSON.stringify(await drawerState()));
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
console.log('5 بعد Escape:', JSON.stringify(await drawerState()));
await page.screenshot({ path: 'reports/audit/drawer-debug.png' });
await browser.close();
