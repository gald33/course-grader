import path from 'node:path';

import { expect, test, type APIRequestContext } from '@playwright/test';

/* The instructor scores a team during its presentation with the students' form. */
const API = `http://localhost:${process.env.E2E_BACKEND_PORT ?? 8100}`;
const SHOTS = process.env.E2E_SCREENSHOTS_DIR;

async function send(request: APIRequestContext, method: 'post' | 'put' | 'patch', url: string, data?: unknown) {
  const res = await request[method](`${API}${url}`, { data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBeTruthy();
  return res.json();
}

test('the instructor fills in the students’ form on a phone, and it becomes the grade', async ({ page, request }) => {
  const course = await send(request, 'post', '/api/courses', { code: 'E2E-MINE', name: 'Mine e2e', year: 2026, semester: 'A' });
  const base = `/api/courses/${course.id}/peer`;
  await send(request, 'post', `${base}/setup`);
  for (const [i, name] of ['Alpha', 'Beta'].entries()) {
    const team = await send(request, 'post', `${base}/teams`, { name, project_title: '' });
    const s = await send(request, 'post', `/api/courses/${course.id}/students`, { national_id: `67700000${i}`, name: `S${i}` });
    await send(request, 'put', `${base}/students/${s.student_id ?? s.id}/team`, { team_id: team.id });
  }
  await send(request, 'post', `${base}/teams`, { name: 'Nobody', project_title: '' });
  await send(request, 'patch', `${base}/sessions/12`, { held_on: new Date().toISOString().slice(0, 10) });
  const overview = await (await request.get(`${API}${base}/overview`)).json();
  const final = overview.rounds.find((r: { kind: string }) => r.kind === 'final');
  const beta = final.presentations.find((p: { team_name: string }) => p.team_name === 'Beta');
  await send(request, 'post', `${base}/rounds/${final.id}/actions/open-selection`);
  await send(request, 'patch', `${base}/presentations/${beta.id}`, { move: true, session_number: 12, reason: 'e2e' });
  await send(request, 'post', `${base}/rounds/${final.id}/actions/open-reviewing`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/course/${course.id}?section=peer&tab=mine`);
  // Today's team comes first and is already open; a team without students isn't listed.
  const cards = page.locator('article');
  await expect(cards).toHaveCount(2);
  const card = cards.first();
  await expect(card).toContainText('Beta');
  const score = card.getByLabel('ציון מ-0 עד 100');
  await card.getByRole('button', { name: 'שליחת הביקורת' }).click();
  await expect(card.getByRole('alert')).toBeVisible();
  await score.fill('85');
  await card.getByRole('button', { name: /^4 –/ }).first().click();
  await card.getByLabel(/מה עבד טוב/).fill('הדגמה ברורה');
  // Input that was not sent survives leaving the page.
  await page.reload();
  await expect(score).toHaveValue('85');
  await expect(card).toContainText('not sent');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'my-review.png'), fullPage: true });
  await card.getByRole('button', { name: 'שליחת הביקורת' }).click();
  await expect(card).toContainText('8.5/10');
  await expect(card).not.toContainText('not sent');

  await page.reload();
  await card.getByRole('button', { name: /Beta/ }).click();
  await expect(score).toHaveValue('85');
  await expect(card.getByLabel(/מה עבד טוב/)).toHaveValue('הדגמה ברורה');
  await page.goto(`/course/${course.id}?section=peer&tab=scores`);
  await expect(page.getByLabel('My grade for Beta')).toHaveValue('8.5');

  // The form is shared with the live student page: a student still sends theirs through their own link,
  // and sees nothing of the instructor's.
  await send(request, 'post', `${base}/links/generate`);
  const links = await (await request.get(`${API}${base}/links`)).json();
  const link = links.find((l: { name?: string; student_name?: string }) => (l.name ?? l.student_name) === 'S0');
  await page.goto(`/r/${link.token ?? String(link.url ?? link.path).split('/r/')[1]}?tab=review`);
  const form = page.locator('article', { hasText: 'Beta' });
  await expect(form.getByLabel('ציון מ-0 עד 100')).toHaveValue('');
  await expect(page.getByText('הדגמה ברורה')).toHaveCount(0);
  await form.getByLabel('ציון מ-0 עד 100').fill('70');
  await form.getByRole('button', { name: 'שליחת הביקורת' }).click();
  await expect(page.getByText('1/2 הוגשו')).toBeVisible();
  const reviews = await (await request.get(`${API}${base}/rounds/${final.id}/reviews`)).json();
  expect(reviews.map((r: { scores: { final_score: number } }) => r.scores.final_score)).toEqual([70]);
});
