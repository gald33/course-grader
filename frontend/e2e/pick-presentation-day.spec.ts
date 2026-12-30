import path from 'node:path';

import { expect, test, type APIRequestContext } from '@playwright/test';

/* A team marks the day it presents: one question at the top of the student's
 * page, one big button per day, saved for the whole team. Uses its own course
 * so it never touches the seeded one. */
const API = `http://localhost:${process.env.E2E_BACKEND_PORT ?? 8100}`;
const SHOTS = process.env.E2E_SCREENSHOTS_DIR;

async function send(request: APIRequestContext, method: 'post' | 'put' | 'patch', url: string, data?: unknown) {
  const res = await request[method](`${API}${url}`, { data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBeTruthy();
  return res.json();
}

test('a student picks the day for the whole team, on a phone', async ({ page, request }) => {
  const course = await send(request, 'post', '/api/courses', { code: 'E2E-DAY', name: 'Day e2e', year: 2026, semester: 'A' });
  const base = `/api/courses/${course.id}/peer`;
  await send(request, 'post', `${base}/setup`);
  const team = await send(request, 'post', `${base}/teams`, { name: 'Alpha', project_title: '' });
  const ids: number[] = [];
  for (const [i, name] of ['Noa', 'Dan', 'Loner'].entries()) {
    const s = await send(request, 'post', `/api/courses/${course.id}/students`, { national_id: `66600000${i}`, name });
    ids.push(s.student_id ?? s.id);
  }
  for (const id of ids.slice(0, 2)) await send(request, 'put', `${base}/students/${id}/team`, { team_id: team.id });
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  await send(request, 'patch', `${base}/sessions/12`, { held_on: day(0) });
  await send(request, 'patch', `${base}/sessions/13`, { held_on: day(7) });
  const overview = await (await request.get(`${API}${base}/overview`)).json();
  const final = overview.rounds.find((r: { kind: string }) => r.kind === 'final');
  await send(request, 'post', `${base}/rounds/${final.id}/actions/open-selection`);
  await send(request, 'post', `${base}/links/generate`);
  const links = await (await request.get(`${API}${base}/links`)).json();
  const url = (name: string) => {
    const link = links.find((l: { name?: string; student_name?: string }) => (l.name ?? l.student_name) === name);
    return `/r/${link.token ?? String(link.url ?? link.path).split('/r/')[1]}`;
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url('Noa'));
  const card = page.getByTestId('pick-day').first();
  await expect(card.getByRole('heading', { name: 'מתי הצוות שלכם מציג?' })).toBeVisible();
  await expect(card.getByRole('button')).toHaveCount(2);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pick-before.png') });
  await card.getByRole('button', { name: /^היום/ }).click();
  await expect(card.getByRole('button', { name: /היום/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toContainText('הצוות שלכם מציג היום.');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pick-after.png') });

  // A teammate sees the same choice and can change it.
  await page.goto(url('Dan'));
  await expect(card.getByRole('button', { name: /היום/ })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: /בשבוע הבא/ }).click();
  await expect(card).toContainText('הצוות שלכם מציג בשבוע הבא.');

  // The instructor opened the round before class and does nothing more: a team that picks today can be
  // reviewed right away by the others, on the same page.
  await send(request, 'post', `${base}/rounds/${final.id}/actions/open-reviewing`);
  await page.goto(url('Dan'));
  await card.getByRole('button', { name: /^היום/ }).click();
  await expect(card).toContainText('הצוות שלכם מציג היום.');
  await page.goto(url('Loner'));
  await page.getByRole('dialog').getByRole('button', { name: 'אחר כך' }).click();
  await page.getByRole('button', { name: /נשארה ביקורת אחת/ }).click();
  await expect(page.getByRole('heading', { name: /^היום/ })).toBeVisible();
  await expect(page.getByText('Alpha').first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'review-today.png'), fullPage: true });
  await page.goto(url('Loner'));

  // The instructor's page says so, and offers no switch that would open every team at once.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/course/${course.id}?section=peer`);
  await expect(page.getByTestId('final-opens-by-day')).toBeVisible();
  await expect(page.getByText('no presentation accepts reviews')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /All presentations|Open all presentations/ })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url('Loner'));

  // Without a team, every visit opens with one question: which team is yours? It works after the deadline.
  await send(request, 'put', `${base}/team-settings`, { teams_deadline: '2020-01-01T00:00:00Z' });
  await page.goto(url('Loner'));
  const popup = page.getByRole('dialog', { name: 'באיזה צוות אתם?' });
  await expect(popup).toBeVisible();
  await popup.getByRole('button', { name: 'אחר כך' }).click();
  await expect(popup).toHaveCount(0);
  await expect(card).toContainText('קודם מצטרפים לצוות');
  await card.getByRole('button', { name: 'להצטרפות לצוות' }).click();
  await expect(page.getByRole('tab', { name: 'צוות' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('הצוות שלי')).toBeVisible();
  await page.goto(url('Loner'));
  await expect(popup.getByRole('button', { name: 'הצטרפות לצוות' })).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pick-team.png') });
  await popup.getByLabel('הצוות שלי').selectOption('Alpha');
  await popup.getByRole('button', { name: 'הצטרפות לצוות' }).click();
  await expect(popup).toHaveCount(0);
  await expect(page.getByText('הצוות שלך: Alpha')).toBeVisible();
  await expect(card.getByRole('button', { name: /היום/ })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByText('הצוות שלך: Alpha')).toBeVisible();
  await expect(popup).toHaveCount(0);
});
