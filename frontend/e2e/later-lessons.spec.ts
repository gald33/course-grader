import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { loadSeed, type Seed } from './seed';

/* The later 42052 lessons authored in the repository (8 on; lesson 10 has its
 * own walkthrough): the instructor previews each draft end to end, on a
 * desktop and a phone. Driven by the lesson's own JSON: every step's title and
 * goal show, every question is answered, nothing scrolls sideways, each step
 * completes, and each download has the declared sha256. FAKE keys: the last
 * option counts as right. */

const LESSONS = ['lesson-08', 'lesson-09', 'lesson-11', 'lesson-12', 'lesson-13'];

type Block = { type: string; question?: string; key?: string; label?: string; asset?: string; blocks?: Block[] };
type Lesson = {
  title: string;
  assets: Record<string, { path: string; filename: string; sha256: string }>;
  steps: { key: string; letter: string; title: string; goal: string; blocks: Block[] }[];
  questions: Record<string, { type: string }>;
};
const CONTENT = path.join(__dirname, '..', '..', 'backend/app/lessons/content/course-42052');
const load = (slug: string) => JSON.parse(readFileSync(path.join(CONTENT, `${slug}.json`), 'utf-8')) as Lesson;
const flat = (blocks: Block[]): Block[] => blocks.flatMap((b) => [b, ...flat(b.blocks ?? [])]);
const plain = (text: string) => text.replace(/\[\[|\]\]|\*\*|`/g, '');

let seed: Seed;
test.beforeAll(() => {
  seed = loadSeed();
});

const SHOTS = process.env.E2E_SCREENSHOTS_DIR;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

for (const slug of LESSONS) {
  for (const device of [
    { name: 'desktop', width: 1280, height: 900 },
    { name: 'phone', width: 390, height: 844 }
  ]) {
    test(`${slug} previews end to end on a ${device.name}`, async ({ page }) => {
      const lesson = load(slug);
      const problems: string[] = [];
      page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
      page.on('response', (res) => {
        if (res.url().includes('/api/') && res.status() >= 400) problems.push(`API ${res.status()}: ${res.url()}`);
      });
      await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
        route.fulfill({ status: 200, contentType: 'text/css', body: '' })
      );
      await page.setViewportSize({ width: device.width, height: device.height });
      await page.goto(`/course/${seed.course.id}/lessons/${seed.plan_lessons[slug]}/preview`);
      await expect(page.getByText('Lesson preview — nothing is saved')).toBeVisible();
      await expect(page.getByRole('alert').filter({ hasText: 'No answer key loaded' })).toHaveCount(0);
      const player = page.locator('div[dir="rtl"][lang="he"]').first();

      for (const [i, step] of lesson.steps.entries()) {
        await expect(page.locator('#lesson-step-title')).toContainText(plain(step.title));
        await expect(player).toContainText(plain(step.goal));
        await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
        const width = await page.evaluate(() => [document.documentElement.scrollWidth, document.body.scrollWidth, window.innerWidth]);
        expect(Math.max(width[0], width[1]), `step ${step.letter}`).toBeLessThanOrEqual(width[2]);

        for (const block of flat(step.blocks)) {
          if (block.type === 'ack') await player.getByRole('checkbox', { name: plain(block.label!) }).check();
          if (block.type === 'download') {
            const asset = lesson.assets[block.asset!];
            await expect(player.locator(`a[href="${asset.path}"]`)).toHaveAttribute('download', asset.filename);
          }
          if (block.type !== 'question') continue;
          const card = page.locator(`article[aria-labelledby="q-${block.question}-prompt"]`);
          if (lesson.questions[block.question!].type === 'free_text') {
            await card.getByRole('textbox').fill('תשובה לדוגמה, ארוכה מספיק כדי לעמוד באורך המינימלי של כל שאלה פתוחה בכל אחד מהשיעורים האלה.');
            await card.getByRole('button', { name: 'שליחת תשובה' }).click();
            await expect(card).toContainText('✓ זו התשובה ששלחת');
          } else {
            await expect(card).not.toContainText('התשובה הנכונה');
            await card.getByRole('radio').last().check();
            await card.getByRole('button', { name: 'שליחת תשובה' }).click();
            await expect(card).toContainText('✓ נכון');
          }
        }
        await shot(page, `${slug}-${device.name}-${step.letter}`);
        await expect(page.getByRole('region', { name: 'מה נדרש כדי להשלים את השלב' })).toContainText('✓ השלב הושלם.');
        if (i < lesson.steps.length - 1) await page.getByRole('button', { name: /^לשלב הבא/ }).click();
      }
      await expect(page.getByRole('dialog', { name: /^כל הכבוד!/ })).toBeVisible();
      expect(problems).toEqual([]);
    });
  }

  test(`${slug}: its downloads match the declared sha256`, async ({ page }) => {
    for (const asset of Object.values(load(slug).assets)) {
      const res = await page.request.get(asset.path);
      expect(res.status(), asset.path).toBe(200);
      expect(createHash('sha256').update(await res.body()).digest('hex')).toBe(asset.sha256);
    }
  });
}

test('lesson 8: the storage lab shows what survives a refresh and a restart', async ({ page }) => {
  await page.goto(`/course/${seed.course.id}/lessons/${seed.plan_lessons['lesson-08']}/preview`);
  const lab = page.getByTestId('storage-lab');
  const records = lab.getByTestId('storage-records');
  const add = lab.getByRole('button', { name: 'הוספת הזמנה' });
  const refresh = lab.getByRole('button', { name: 'רענון העמוד' });
  const restart = lab.getByRole('button', { name: 'כיבוי השרת והפעלה מחדש' });
  for (const [place, afterRefresh, afterRestart] of [
    ['רק בדפדפן', false, false],
    ['בזיכרון של השרת', true, false],
    ['בקובץ (מסד נתונים)', true, true]
  ] as const) {
    await lab.getByRole('radio', { name: place }).check();
    for (const [action, kept] of [[refresh, afterRefresh], [restart, afterRestart]] as const) {
      await add.focus();
      await page.keyboard.press('Enter');
      await expect(records).toBeVisible();
      await action.click();
      await expect(lab.getByTestId('storage-event')).toContainText(kept ? '✓ ההזמנות נשארו' : '✗ ההזמנות נעלמו');
      await expect(records).toHaveCount(kept ? 1 : 0);
    }
  }
});

test('lesson 8: the map marks where the API key lives, by keyboard', async ({ page }) => {
  await page.goto(`/course/${seed.course.id}/lessons/${seed.plan_lessons['lesson-08']}/preview`);
  const map = page.getByTestId('where-map');
  const key = map.getByRole('button', { name: /מפתח ה-/ });
  await key.focus();
  await page.keyboard.press('Enter');
  await expect(key).toHaveAttribute('aria-pressed', 'true');
  for (const [place, here] of [['folder', true], ['server', true], ['browser', false], ['github', false], ['database', false], ['ai', false]] as const) {
    await expect(map.getByTestId(`where-${place}`)).toHaveAttribute('data-here', String(here));
  }
  await expect(map.getByText('✓ נמצא כאן')).toHaveCount(2);
  await expect(map.getByTestId('where-note')).toContainText('.env');
  if (SHOTS) await map.screenshot({ path: path.join(SHOTS, 'where-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  if (SHOTS) await map.screenshot({ path: path.join(SHOTS, 'where-phone.png') });
});
