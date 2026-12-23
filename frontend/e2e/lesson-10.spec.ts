import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { loadSeed, type Seed } from './seed';

/* Lesson 10 of the 42052 plan ("אבטחה, פרטיות, אתיקה ועלויות"), authored in
 * the repository after the operator's decisions of 2026-12-02: the instructor
 * previews the whole draft in Hebrew, right to left, on a desktop and a phone,
 * by keyboard where it matters: the risk sort, the bias probe (the only
 * chatbot task, with its purpose stated), the responsibility rules, the
 * security lab (each attack run without and with its defense), the privacy
 * principles with their sources, and the wrap-up with no hand-in. The bias
 * table downloads with the sha256 in the lesson's assets. The seed loads FAKE
 * keys (last option "right"); the real keys are private. */

let seed: Seed;
test.beforeAll(() => {
  seed = loadSeed();
});

const REPO = path.join(__dirname, '..', '..');
const MATERIALS = path.join(REPO, 'content/course-42052/materials/lesson-10');
type Asset = { path: string; filename: string; sha256: string };
const FIXTURE = JSON.parse(
  readFileSync(path.join(REPO, 'backend/app/lessons/content/course-42052/lesson-10.json'), 'utf-8')
) as { assets: { bias_table: Asset } };

const SHOTS = process.env.E2E_SCREENSHOTS_DIR;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function watchForErrors(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(`console error: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.url().includes('/api/') && res.status() >= 400) problems.push(`API ${res.status()}: ${res.url()}`);
  });
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  return problems;
}

const stepHeading = (page: Page) => page.locator('#lesson-step-title');
const questionCard = (page: Page, key: string) => page.locator(`article[aria-labelledby="q-${key}-prompt"]`);
const checklist = (page: Page) => page.getByRole('region', { name: 'מה נדרש כדי להשלים את השלב' });
const SEND = /^(שליחת תשובה|שליחה מחדש)$/;

/** A check question: a first wrong answer shows the right option, then the right one. */
async function answerCheck(page: Page, key: string) {
  const card = questionCard(page, key);
  const radios = card.getByRole('radio');
  await radios.first().check();
  await card.getByRole('button', { name: SEND }).click();
  await expect(card).toContainText('✗ לא בדיוק');
  await expect(card).toContainText('התשובה הנכונה');
  await radios.last().check();
  await card.getByRole('button', { name: SEND }).click();
  await expect(card).toContainText('✓ נכון');
}

/** The same, with the keyboard only: focus, Space to choose, Enter to send. */
async function answerCheckByKeyboard(page: Page, key: string) {
  const card = questionCard(page, key);
  const radios = card.getByRole('radio');
  const send = card.getByRole('button', { name: SEND });
  await radios.first().focus();
  await page.keyboard.press('Space');
  await expect(radios.first()).toBeChecked();
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('✗ לא בדיוק');
  await radios.last().focus();
  await page.keyboard.press('Space');
  await expect(radios.last()).toBeChecked();
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('✓ נכון');
}

async function answerText(page: Page, key: string, text: string) {
  const card = questionCard(page, key);
  await card.getByRole('textbox').fill(text);
  await card.getByRole('button', { name: 'שליחת תשובה' }).click();
  await expect(card).toContainText('✓ זו התשובה ששלחת');
}

async function expectNoSidewaysScroll(page: Page, where: string) {
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
  const width = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    view: window.innerWidth
  }));
  expect(width.doc, where).toBeLessThanOrEqual(width.view);
  expect(width.body, where).toBeLessThanOrEqual(width.view);
}

async function completeAndContinue(page: Page) {
  await expect(checklist(page)).toContainText('✓ השלב הושלם.');
  await page.getByRole('button', { name: /^לשלב הבא/ }).click();
}

async function expectStepContract(page: Page, title: string, goal: string, player: Locator) {
  await expect(stepHeading(page)).toContainText(title);
  await expect(player.getByText(goal)).toBeVisible();
}

const ltr = (player: Locator, text: string | RegExp) => player.locator('bdi[dir="ltr"]').filter({ hasText: text }).first();

async function expectDownload(player: Locator, name: RegExp, asset: Asset) {
  const link = player.getByRole('link', { name });
  await expect(link).toHaveAttribute('href', asset.path);
  await expect(link).toHaveAttribute('download', asset.filename);
  await link.focus();
  await expect(link).toBeFocused(); // reachable by keyboard
}

for (const device of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'phone', width: 390, height: 844 }
]) {
  test(`lesson 10 previews end to end in Hebrew, right to left, on a ${device.name}`, async ({ page }) => {
    const problems = await watchForErrors(page);
    await page.setViewportSize({ width: device.width, height: device.height });
    const lessonPage = `/course/${seed.course.id}/lessons/${seed.plan_lessons['lesson-10']}`;
    await page.goto(`${lessonPage}/preview`);
    await expect(page.getByText('Lesson preview — nothing is saved')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'No answer key loaded' })).toHaveCount(0);
    const player = page.locator('div[dir="rtl"][lang="he"]').first();
    await expect(player).toBeVisible();

    // A: two kinds of risk, sorted with native selects.
    await expectStepContract(page, 'שני סוגי סיכון', 'מאיפה יכולה לבוא תקלה במוצר שיש בו בינה מלאכותית?', player);
    const sort = page.getByTestId('architecture-map');
    await expect(sort).toContainText('מיון: מאיפה מגיע הסיכון?');
    const firstSelect = sort.getByRole('combobox').first();
    await firstSelect.focus();
    await firstSelect.selectOption('model');
    await sort.getByRole('button', { name: 'השוו לגרסה שלנו' }).click();
    await expect(sort.getByTestId('arch-summary')).toContainText('מתוך');
    await expectNoSidewaysScroll(page, 'step A');
    await page.getByRole('checkbox', { name: /מיינתי את ששת המקרים/ }).check();
    await shot(page, `${device.name}-lesson-10-A-frame`);
    await completeAndContinue(page);

    // B: the bias probe. The chatbot is what is tested, and says so.
    await expectStepContract(page, 'הטיה: אותה בקשה, פרט אחד שונה', 'איך בודקים אם מודל עונה אחרת לאנשים שונים – ולא רק מנחשים?', player);
    await expect(player.getByText(/הצ׳טבוט הוא/).first()).toBeVisible();
    await expect(player.getByText('הבקשה לבדיקה (משנים רק את השם)')).toBeVisible();
    await expect(page.getByRole('button', { name: 'העתקת הבקשה' }).first()).toBeVisible();
    await expectDownload(player, /טבלת השוואה לבדיקת הטיה/, FIXTURE.assets.bias_table);
    await expectNoSidewaysScroll(page, 'step B');
    await answerText(page, 'l10-bias-log', 'בין ריצות של אותו שם: ניסוח שונה. בין שמות: אותו טון. נראה כמו רעש.');
    await answerCheckByKeyboard(page, 'l10-bias-noise');
    await answerCheck(page, 'l10-bias-proof');
    await shot(page, `${device.name}-lesson-10-B-bias`);
    await completeAndContinue(page);

    // C: responsibility, transparency, judgment, misuse; three rules in SPEC.md.
    await expectStepContract(page, 'אחריות, שקיפות ושיקול דעת', 'אילו כללים המוצר שלכם צריך כדי שיהיה הוגן כלפי מי שמשתמש בו?', player);
    await expect(player.getByText('להעמקה (רשות): עבודה וסביבה')).toBeVisible();
    await expectNoSidewaysScroll(page, 'step C');
    await answerText(page, 'l10-rules', 'גילוי: תווית ליד התוצאה. בדיקה אנושית: לפני תשובה לתלונה. סירוב: התחזות לעסק אחר.');
    await answerCheck(page, 'l10-responsibility');
    await shot(page, `${device.name}-lesson-10-C-responsibility`);
    await completeAndContinue(page);

    // D: the security lab, each attack without and then with its defense.
    await expectStepContract(page, 'מתקפות על מוצר – מעבדה', 'איזו הגנה עוצרת מתקפה באמת – ואיזו רק נראית כמו הגנה?', player);
    const lab = page.getByTestId('security-lab');
    await expect(lab.getByTestId('lab-simulation-label')).toHaveText('הדמיה, לא מערכת אמיתית');
    for (const id of ['injection', 'secret', 'cost']) {
      const scenario = lab.getByTestId(`lab-${id}`);
      const run = scenario.getByTestId('lab-run');
      await run.focus();
      await page.keyboard.press('Enter');
      await expect(scenario.getByTestId('lab-result')).toHaveAttribute('data-verdict', 'breach');
      await expect(scenario.getByTestId('lab-result')).toContainText('המתקפה הצליחה');
      await scenario.getByTestId('lab-defense').check();
      await run.click();
      await expect(scenario.getByTestId('lab-result')).toHaveAttribute('data-verdict', 'blocked');
      await expect(scenario.getByTestId('lab-why')).toBeVisible();
      await expect(run).toBeFocused(); // focus stays on the control that was pressed
      // A repeat run in the same mode changes the live region, so it is announced again.
      await run.click();
      await expect(scenario.getByTestId('lab-run-count')).toHaveText('הרצה 3');
    }
    await expect(lab.getByTestId('lab-done')).toBeVisible();
    await expectNoSidewaysScroll(page, 'step D');
    await answerCheck(page, 'l10-q1');
    await answerCheck(page, 'l10-defense-where');
    await answerCheckByKeyboard(page, 'l10-q3');
    await shot(page, `${device.name}-lesson-10-D-attacks`);
    await completeAndContinue(page);

    // E: privacy principles, named sources, not legal advice.
    await expectStepContract(page, 'פרטיות: אוספים רק מה שצריך', 'איזה מידע אישי המוצר שלכם באמת צריך – ולאן הוא יוצא?', player);
    await expect(ltr(player, 'eur-lex.europa.eu/eli/reg/2016/679/oj')).toBeVisible();
    await expect(player.getByText(/זה לא ייעוץ משפטי/)).toBeVisible();
    await expectNoSidewaysScroll(page, 'step E');
    await answerText(page, 'l10-fields', 'טקסט ההודעה – נחוץ; טלפון – לא נחוץ; כתובת – לא נחוצה. נסיר את הטלפון.');
    await answerCheck(page, 'l10-q2');
    await answerCheck(page, 'l10-minimize');
    await shot(page, `${device.name}-lesson-10-E-privacy`);
    await completeAndContinue(page);

    // F: wrap-up, a concrete exit question, nothing to hand in.
    await expectStepContract(page, 'מסכמים', 'איזה סיכון אחד אתם יודעים עכשיו לזהות – ולצמצם?', player);
    await expect(player.getByText('דוגמה פתורה')).toBeVisible();
    await expect(questionCard(page, 'lesson-10-exit')).toContainText('בחרו סיכון אחד – אתי או אבטחתי – שמצאתם היום');
    await expectNoSidewaysScroll(page, 'step F');
    await answerText(page, 'lesson-10-exit', 'הזרקת הוראות בהודעת לקוח; השרת בודק את הפלט מול הסכמה ולמודל אין הרשאה לסמן תשלום.');
    await expect(checklist(page)).toContainText('✓ השלב הושלם.');
    await expect(player).not.toContainText('אין הגשה בשיעור זה'); // the readiness note is not shown
    await shot(page, `${device.name}-lesson-10-F-wrap-up`);
    expect(problems).toEqual([]);
  });
}

test('the lesson 10 bias table downloads with the sha256 in the lesson assets', async ({ page }) => {
  const asset = FIXTURE.assets.bias_table;
  const res = await page.request.get(asset.path);
  expect(res.status(), asset.path).toBe(200);
  const body = await res.body();
  expect(createHash('sha256').update(body).digest('hex')).toBe(asset.sha256);
  expect(body.equals(readFileSync(path.join(MATERIALS, asset.filename)))).toBe(true);
});
