/**
 * الفحص الشامل الآلي — نموذج تنقل صحيح: كل خطوة تبدأ من صفحتها.
 * بيانات موسومة بـ«تجريبي» تُنظف ذاتيًا عبر الحذف الذري نفسه.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:4175';
const OUT = 'reports/audit';
mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
let shotN = 0;

async function shot(page, name) {
  shotN += 1;
  await page.screenshot({ path: `${OUT}/${String(shotN).padStart(2, '0')}-${name}.png`, timeout: 8000 }).catch(() => undefined);
}

async function stepRun(page, name, fn) {
  // تصفير إشعارات sonner المتراكمة — كانت تحجب نقرات الشريط العلوي
  await page.evaluate(() => {
    document.querySelectorAll('[data-sonner-toast]').forEach((t) => t.remove());
  }).catch(() => undefined);
  await page.waitForTimeout(150);
  const before = consoleErrors.length;
  try {
    await fn(page);
    const newErrs = consoleErrors.slice(before);
    results.push({ name, ok: newErrs.length === 0, note: newErrs.join(' | ').slice(0, 160) });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, note: String(e).slice(0, 200) });
    console.log(`FAIL  ${name} → ${String(e).slice(0, 160)}`);
    await shot(page, `FAIL-${name.slice(0, 24)}`);
  }
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 140)); });
page.on('pageerror', (e) => consoleErrors.push('[pageerror] ' + String(e).slice(0, 140)));

await page.addInitScript(() => {
  window.__printFrames = () => document.querySelectorAll('iframe').length;
  const realOpen = window.open;
  window.open = (u, ...a) => { window.__lastOpen = String(u).slice(0, 140); return realOpen.call(window, u, ...a); };
});

const nav = async (label) => {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: label }).first().click();
  await page.waitForTimeout(600);
};
const clickBtn = async (name, opts = {}) => {
  await page.getByRole('button', { name }).first().click(opts);
  await page.waitForTimeout(400);
};

/* ═══ 0. دخول المالك ═══ */
await stepRun(page, 'دخول-المالك', async () => {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const loginField = page.locator('input[type="email"]');
  if (await loginField.isVisible().catch(() => false)) {
    await loginField.fill('abdaryu6@gmail.com');
    await page.locator('input[type="password"]').fill(process.env.OWNER_PASSWORD ?? '');
    await page.getByRole('button', { name: /تسجيل الدخول/ }).click();
    await page.waitForSelector('h1:has-text("لوحة التحكم")', { timeout: 20000 });
  } else {
    const t = await page.textContent('h1');
    if (!t?.includes('لوحة التحكم')) throw new Error('لا دخول ولا لوحة: ' + t);
  }
});

/* ═══ 1. لوحة القيادة ═══ */
await stepRun(page, 'لوحة-تفتح-مع-الإجراءات', async () => {
  const t = await page.textContent('h1');
  if (!t?.includes('لوحة التحكم')) throw new Error('h1=' + t);
  for (const qa of ['+ فاتورة بيع', '+ إضافة منتج', '+ دفعة عميل', '+ فاتورة شراء', '+ إضافة عميل']) {
    if ((await page.getByRole('button', { name: qa }).count()) === 0) throw new Error('زر غائب: ' + qa);
  }
});
await stepRun(page, 'فلاتر-الوقت-تقلب-دون-انهيار', async () => {
  for (const r of ['هذا الأسبوع', 'هذا الشهر', 'الكل', 'اليوم']) {
    await clickBtn(r);
    await page.waitForTimeout(250);
  }
});

/* ═══ 2. المنتجات — من اللوحة: زر سريع يفتح الدرج مباشرة ═══ */
await stepRun(page, 'سريع-إضافة-منتج-يفتح-الدرج', async () => {
  await clickBtn('+ إضافة منتج');
  await page.waitForSelector('[role="dialog"] >> text=اسم المنتج *', { timeout: 8000 });
});
await stepRun(page, 'منتج-أ-يُحفظ-بصنف-مُنشأ', async () => {
  await page.getByPlaceholder('مثل: ساعة ذكية X9').fill('تجريبي-منتج-أ');
  await page.getByRole('button', { name: /اختر صنفًا/ }).click();
  await page.getByPlaceholder('اكتب للبحث أو لإنشاء').fill('تجريبي-أصناف');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const nums = page.locator('[role="dialog"] input[type="number"]');
  await nums.nth(0).fill('30');
  await nums.nth(1).fill('10');
  await nums.nth(2).fill('6');
  await nums.nth(3).fill('1000');
  await nums.nth(4).fill('1400');
  await nums.nth(5).fill('1200');
  await page.getByRole('button', { name: 'إضافة المنتج' }).click();
  await page.waitForSelector('text=تجريبي-منتج-أ', { timeout: 8000 });
});
await stepRun(page, 'منتج-ب-ناقص-يُحفظ', async () => {
  await clickBtn('+ إضافة منتج');
  await page.getByPlaceholder('مثل: ساعة ذكية X9').fill('تجريبي-منتج-ب');
  const nums = page.locator('[role="dialog"] input[type="number"]');
  await nums.nth(0).fill('3');
  await nums.nth(2).fill('5');
  await nums.nth(3).fill('500');
  await nums.nth(4).fill('700');
  await page.getByRole('button', { name: 'إضافة المنتج' }).click();
  await page.waitForSelector('text=تجريبي-منتج-ب', { timeout: 8000 });
});
await stepRun(page, 'فلتر-النواقص-يعزل-الناقص', async () => {
  await clickBtn(/نواقص المخزون فقط/);
  await page.waitForTimeout(400);
  const b = await page.locator('text=تجريبي-منتج-ب').count();
  const a = await page.locator('text=تجريبي-منتج-أ').count();
  if (b === 0 || a !== 0) throw new Error(`ب=${b} أ=${a}`);
  await clickBtn(/نواقص المخزون فقط/);
});
await stepRun(page, 'مخزون-سريع-بالكرطونة-يرفع-إلى-50', async () => {
  const row = page.locator('tr, div').filter({ hasText: 'تجريبي-منتج-أ' }).last();
  await row.getByRole('button', { name: /تعديل سريع/ }).click();
  await page.locator('div.absolute input[type="number"]').first().fill('2');
  await page.getByRole('button', { name: 'إضافة' }).last().click();
  await page.waitForTimeout(600);
  const t = await row.textContent();
  if (!t.includes('50')) throw new Error('المخزون ليس 50: ' + t?.slice(0, 90));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
});
await stepRun(page, 'تعديل-منتج-يحفظ-الاسم', async () => {
  const row = page.locator('tr, div').filter({ hasText: 'تجريبي-منتج-أ' }).first();
  await row.getByRole('button', { name: 'تعديل' }).first().click();
  await page.getByPlaceholder('مثل: ساعة ذكية X9').fill('تجريبي-منتج-أ معدل');
  await page.getByRole('button', { name: 'حفظ التعديل' }).click();
  await page.waitForSelector('text=تجريبي-منتج-أ معدل', { timeout: 8000 });
});
await stepRun(page, 'مدير-الأصناف-إضافة-وتسمية', async () => {
  await clickBtn('إدارة الأصناف');
  await page.getByPlaceholder('صنف جديد — مثل: كابلات').fill('تجريبي-صنف-2');
  await clickBtn('إضافة');
  await page.waitForSelector('text=تجريبي-صنف-2', { timeout: 6000 });
  await page.locator('[role="dialog"] li').filter({ hasText: 'تجريبي-صنف-2' }).getByRole('button', { name: /تعديل تجريبي-صنف-2/ }).click();
  await page.locator('[role="dialog"] li').filter({ hasText: 'تجريبي-صنف-2' }).locator('input').fill('تجريبي-صنف-2-جديد');
  await page.locator('[role="dialog"] li').filter({ hasText: 'تجريبي-صنف-2-جديد' }).getByRole('button', { name: 'حفظ الاسم' }).click();
  await page.waitForSelector('text=تجريبي-صنف-2-جديد', { timeout: 6000 });
  await clickBtn('إغلاق');
});

/* ═══ 3. نقطة البيع — من اللوحة: مسجل + يدوي + خصم + دفع جزئي ═══ */
await stepRun(page, 'بيع-مسجل-كرطونات-خصم-ودفع-كامل', async () => {
  await nav('نقطة البيع');
  await page.getByPlaceholder('بحث بالاسم أو الرمز أو المواصفات… (Enter = إضافة رمز تام)').fill('تجريبي-منتج-أ');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /تجريبي-منتج-أ/ }).first().click();
  // 3 كرطونات ×10 × 1400 = 42,000 — الخصم 200 → 41,800
  await page.locator('main input[type="number"]').nth(2).fill('200');
  await page.waitForTimeout(300);
  const t = await page.locator('text=/الإجمالي/').locator('..').textContent();
  if (!t?.includes('41,800')) throw new Error('الإجمالي خاطئ: ' + t);
});
await stepRun(page, 'بيع-يدوي-باسم-نقدي-يُضاف', async () => {
  await clickBtn(/صنف يدوي/);
  await page.getByPlaceholder('اسم الصنف اليدوي *').fill('تجريبي-خدمة-تركيب');
  await page.locator('main input[type="number"]').last().fill('300');
  await page.getByPlaceholder('اسم عميل نقدي (يدوي، اختياري)').fill('تجريبي-زبون-عابر');
});
await stepRun(page, 'حفظ-البيع-النجاح-والطباعة', async () => {
  await clickBtn(/إتمام وحفظ الفاتورة/);
  await page.waitForSelector('text=تمت الفاتورة بنجاح', { timeout: 8000 });
  const before = await page.evaluate(() => document.querySelectorAll('iframe').length);
  await clickBtn(/طباعة حراري/);
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => document.querySelectorAll('iframe').length);
  if (after <= before) throw new Error('iframe الطباعة لم يُنشأ');
});
await stepRun(page, 'واتساب-رابط-صحيح-بالاسم-اليدوي', async () => {
  await clickBtn(/إرسال عبر واتساب/);
  await page.waitForTimeout(600);
  const last = await page.evaluate(() => window.__lastOpen ?? '');
  if (!last.includes('wa.me')) throw new Error('لا wa.me: ' + last);
  if (!last.includes('تجريبي-زبون-عابر')) throw new Error('الاسم اليدوي غائب');
  await clickBtn(/فاتورة جديدة/);
});

/* ═══ 4. العملاء والديون — من اللوحة ═══ */
await stepRun(page, 'عميل-تجريبي-سقف-ورصيد-افتتاحي', async () => {
  await nav('العملاء والديون');
  await clickBtn('+ إضافة عميل');
  await page.getByPlaceholder('مثل: محمد بوعلام').fill('تجريبي-عميل');
  await page.getByPlaceholder('مثل: محل النور للهواتف').fill('تجريبي-محل');
  await page.getByPlaceholder('05xxxxxxxx').first().fill('0555111222');
  const nums = page.locator('[role="dialog"] input[type="number"]');
  await nums.nth(0).fill('5000');
  await nums.nth(1).fill('800');
  await page.getByRole('button', { name: 'إضافة العميل' }).click();
  await page.waitForSelector('text=تجريبي-عميل', { timeout: 8000 });
  await page.waitForTimeout(500);
  const t = await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().textContent();
  if (!t?.includes('800')) throw new Error('الافتتاحي غير ظاهر: ' + t?.slice(0, 120));
});
await stepRun(page, 'بيع-آجل-للعميل-من-نقطة-البيع', async () => {
  await nav('نقطة البيع');
  const sel = page.locator('main select').first();
  const opts = await sel.locator('option').allTextContents();
  const label = opts.find((o) => o.includes('تجريبي-عميل'));
  if (!label) throw new Error('العميل غير موجود بالقائمة');
  await sel.selectOption({ label });
  await page.getByPlaceholder('بحث بالاسم أو الرمز أو المواصفات… (Enter = إضافة رمز تام)').fill('تجريبي-منتج-أ');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /تجريبي-منتج-أ/ }).first().click();
  // تحويل الوحدة إلى قطعة: قطعتان × 1400 = 2,800 آجل كامل
  await page.getByRole('button', { name: 'قطعة' }).first().click();
  await page.waitForTimeout(200);
  await page.waitForTimeout(200);
  await clickBtn(/آجل \(دين كامل\)/);
  await clickBtn(/إتمام وحفظ الفاتورة/);
  await page.waitForSelector('text=تمت الفاتورة بنجاح', { timeout: 8000 });
  await clickBtn(/فاتورة جديدة/);
});
await stepRun(page, 'دين-العميل-أصبح-3600', async () => {
  await nav('العملاء والديون');
  await page.waitForTimeout(500);
  const t = await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().textContent();
  if (!t?.includes('3,600')) throw new Error('الدين ليس 3,600: ' + t?.slice(0, 130));
});
await stepRun(page, 'دفعة-تخصم-إلى-2600', async () => {
  await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().getByRole('button', { name: 'تسجيل دفعة' }).click();
  await page.locator('[role="dialog"] input[type="number"]').fill('1000');
  await clickBtn('تسجيل الدفعة');
  await page.waitForTimeout(700);
  const t = await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().textContent();
  if (!t?.includes('2,600')) throw new Error('الدين ليس 2,600: ' + t?.slice(0, 130));
});
await stepRun(page, 'كشف-العميل-افتتاحي-وخط-زمني-طباعة', async () => {
  await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().getByRole('button', { name: 'كشف الحساب' }).click();
  await page.waitForSelector('text=رصيد افتتاحي', { timeout: 6000 });
  const before = await page.evaluate(() => document.querySelectorAll('iframe').length);
  await clickBtn('حراري');
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => document.querySelectorAll('iframe').length);
  if (after <= before) throw new Error('iframe الطباعة لم يُنشأ');
  await clickBtn('إغلاق');
});
await stepRun(page, 'تعديل-عميل-يحفظ-المحل', async () => {
  await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().getByRole('button', { name: 'تعديل' }).click();
  await page.getByPlaceholder('مثل: محل النور للهواتف').fill('تجريبي-محل-2');
  await page.getByRole('button', { name: 'حفظ التعديل' }).click();
  await page.waitForSelector('text=تجريبي-محل-2', { timeout: 8000 });
});

/* ═══ 5. الموردون والمشتريات — درج داخل درج ═══ */
await stepRun(page, 'مورد-تجريبي-يُنشأ', async () => {
  await nav('الموردون والمشتريات');
  await clickBtn('+ إضافة مورد');
  await page.getByPlaceholder('مثل: مؤسسة الجلفة للتوريد').fill('تجريبي-مورد');
  await page.getByPlaceholder('05xxxxxxxx').fill('0566778899');
  await page.getByRole('button', { name: 'إضافة المورد' }).click();
  await page.waitForSelector('text=تجريبي-مورد', { timeout: 8000 });
});
await stepRun(page, 'فاتورة-شراء-منتج-جديد-من-داخل-الدرج', async () => {
  await page.locator('div').filter({ hasText: 'تجريبي-مورد' }).last().getByRole('button', { name: 'فاتورة شراء' }).click();
  await clickBtn(/منتج جديد/);
  await page.getByPlaceholder('مثل: ساعة ذكية X9').fill('تجريبي-منتج-ج');
  const nums = page.locator('[role="dialog"] input[type="number"]');
  await nums.nth(0).fill('40');
  await nums.nth(3).fill('600');
  await nums.nth(4).fill('900');
  await page.getByRole('button', { name: 'إضافة المنتج' }).click();
  await page.waitForSelector('text=تجريبي-منتج-ج', { timeout: 8000 });
  await page.locator('main input[type="number"]').first().fill('10');
  await page.waitForTimeout(300);
  await clickBtn(/حفظ الفاتورة وتزويد المخزون/);
  await page.waitForSelector('text=سُجّلت فاتورة الشراء', { timeout: 8000 });
});
await stepRun(page, 'مخزون-الجديد-40-والرصيد-6000', async () => {
  await nav('المنتجات والمخزون');
  await page.waitForTimeout(400);
  const p = await page.locator('tr, div').filter({ hasText: 'تجريبي-منتج-ج' }).last().textContent();
  if (!p?.includes('40')) throw new Error('المخزون ليس 40: ' + p?.slice(0, 100));
  await nav('الموردون والمشتريات');
  const s = await page.locator('div').filter({ hasText: 'تجريبي-مورد' }).last().textContent();
  if (!s?.includes('6,000')) throw new Error('الرصيد ليس 6,000: ' + s?.slice(0, 100));
});
await stepRun(page, 'دفعة-مورد-إلى-4500-وكشف-يفتح', async () => {
  await page.locator('div').filter({ hasText: 'تجريبي-مورد' }).last().getByRole('button', { name: 'تسجيل دفعة' }).click();
  await page.locator('[role="dialog"] input[type="number"]').fill('1500');
  await clickBtn('تسجيل الدفعة');
  await page.waitForTimeout(700);
  const t = await page.locator('div').filter({ hasText: 'تجريبي-مورد' }).last().textContent();
  if (!t?.includes('4,500')) throw new Error('الرصيد ليس 4,500: ' + t?.slice(0, 130));
  await page.locator('div').filter({ hasText: 'تجريبي-مورد' }).last().getByRole('button', { name: 'كشف الحساب' }).click();
  await page.waitForSelector('text=رصيد افتتاحي', { timeout: 6000 });
  await clickBtn('إغلاق');
});

/* ═══ 6. لوحة القيادة — الحذف الذري العاكس ═══ */
await stepRun(page, 'حذف-دفعة-يعيد-دين-العميل', async () => {
  await nav('لوحة التحكم');
  const row = page.locator('li').filter({ hasText: 'دفعة من عميل' }).first();
  await row.getByRole('button', { name: /حذف/ }).first().click();
  await clickBtn('حذف وعكس الآثار');
  await page.waitForTimeout(800);
  await nav('العملاء والديون');
  const t = await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().textContent();
  if (!t?.includes('3,600')) throw new Error('الدين لم يعس 3,600: ' + t?.slice(0, 130));
});
await stepRun(page, 'حذف-فاتورة-بيع-يعيد-المخزون-والدين', async () => {
  await nav('لوحة التحكم');
  const row = page.locator('li').filter({ hasText: /فاتورة QF-/ }).first();
  await row.getByRole('button', { name: /حذف/ }).first().click();
  await clickBtn('حذف وعكس الآثار');
  await page.waitForTimeout(800);
  await nav('العملاء والديون');
  const t = await page.locator('div').filter({ hasText: 'تجريبي-عميل' }).last().textContent();
  if (!t?.includes('800')) throw new Error('دين العميل لم يعس 800: ' + t?.slice(0, 130));
  await nav('المنتجات والمخزون');
  const p = await page.locator('tr, div').filter({ hasText: 'تجريبي-منتج-أ' }).first().textContent();
  if (!p?.includes('20')) throw new Error('المخزون لم يعس 20: ' + p?.slice(0, 110));
});

/* ═══ 7. التنبيهات والإعدادات ═══ */
await stepRun(page, 'تنبيهات-ثلاثة-تبويبات-تعمل', async () => {
  await nav('التنبيهات');
  await clickBtn(/ديون فوق السقف/);
  await clickBtn(/مستحقات الموردين/);
  await clickBtn(/نواقص المخزون/);
});
await stepRun(page, 'إعدادات-هوية-تُحفظ', async () => {
  await nav('الإعدادات');
  await page.getByPlaceholder('0550 00 00 00').fill('0770000000');
  await clickBtn('حفظ الهوية');
  await page.waitForSelector('text=حُفظت هوية المتجر', { timeout: 6000 });
});
await stepRun(page, 'تصدير-النسخة-ينزل', async () => {
  const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await clickBtn(/تحميل النسخة الاحتياطية/);
  if (!(await dl)) throw new Error('لا تنزيل');
});
await stepRun(page, 'مزامنة-الآن-تعمل', async () => {
  await nav('المزامنة السحابية').catch(() => nav('الإعدادات'));
  await clickBtn(/مزامنة الآن/);
  await page.waitForTimeout(1500);
});

/* ═══ 8. الهاتف ═══ */
await stepRun(page, 'هاتف-390-كل-التبويبات', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  for (const t of ['الرئيسية', 'البيع', 'المنتجات', 'العملاء', 'التنبيهات']) {
    await page.locator('nav').last().getByRole('button', { name: t }).click();
    await page.waitForTimeout(350);
  }
  await shot(page, 'mobile-final');
  await page.setViewportSize({ width: 1440, height: 900 });
});

/* ═══ 9. التنظيف ═══ */
await stepRun(page, 'تنظيف-البيانات-التجريبية', async () => {
  await nav('المنتجات والمخزون');
  for (const name of ['تجريبي-منتج-أ معدل', 'تجريبي-منتج-ب', 'تجريبي-منتج-ج']) {
    const row = page.locator('tr, div').filter({ hasText: name }).first();
    if (await row.isVisible().catch(() => false)) {
      await row.getByRole('button', { name: /حذف/ }).last().click();
      await clickBtn('حذف');
      await page.waitForTimeout(400);
    }
  }
  await nav('العملاء والديون');
  const cRow = page.locator('div').filter({ hasText: 'تجريبي-عميل' }).first();
  if (await cRow.isVisible().catch(() => false)) {
    await cRow.getByRole('button', { name: /حذف/ }).last().click();
    await clickBtn('حذف');
    await page.waitForTimeout(400);
  }
});

await shot(page, 'final-state');
await browser.close();

const fails = results.filter((r) => !r.ok);
console.log('\n═════ نتيجة الفحص الشامل ═════');
console.log(`إجمالي: ${results.length} | نجح: ${results.length - fails.length} | فشل: ${fails.length}`);
for (const f of fails) console.log('  FAIL:', f.name, '→', f.note);
console.log('أخطاء كونسول أثناء الجولة:', consoleErrors.length);
if (fails.length > 0 || consoleErrors.length > 0) process.exitCode = 1;
else console.log('AUDIT PASS');
