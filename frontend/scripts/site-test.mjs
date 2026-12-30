// Use every team's live site like a visitor would, and write down what happened.
//
// The AI grader cannot open a site. This opens each one in a real browser, tries
// its controls and forms, asks it for something twice, and looks at it on a phone.
// The same steps for every team. The report and its screenshots (a PDF) go to
// the grader with --upload; without it they are only saved, to read first.
//
//   cd frontend && INSTRUCTOR_TOKEN=... node scripts/site-test.mjs \
//     --api https://course-grader-api.vercel.app --course 3 --round 15 [--team "name"] [--out dir] [--upload]
//
// Everything the browser loads must be on the public internet (guarded-proxy.mjs), so a
// team's page cannot reach this computer or its network. It never presses anything that looks like
// deleting, paying, sending mail or signing out, and types an obvious test text.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from '@playwright/test';

import { startGuardedProxy } from './guarded-proxy.mjs';

const { values: arg } = parseArgs({
  options: { api: { type: 'string' }, course: { type: 'string' }, round: { type: 'string' }, team: { type: 'string' }, out: { type: 'string', default: 'site-tests' }, upload: { type: 'boolean', default: false }, 'allow-private': { type: 'boolean', default: false }, 'proxy-resolves': { type: 'boolean', default: false }, limit: { type: 'string', default: '180' } }
});
if (!arg.api || !arg.course || !arg.round) throw new Error('Usage: --api URL --course ID --round ID [--team NAME] [--out DIR] [--upload]');
const headers = { 'x-instructor-token': process.env.INSTRUCTOR_TOKEN ?? '' };
const base = `${arg.api}/api/courses/${arg.course}/peer`;

const CONTROLS = 'button:visible,[role=button]:visible,[role=tab]:visible,[onclick]:visible,summary:visible,input[type=submit]:visible,nav a:visible';
const NEVER = /מחק|מחיק|הסר חשבון|התנתק|יציאה|תשלום|שלם|רכישה|קנה|שלח מייל|delete|remove account|log ?out|sign ?out|pay|checkout|buy|unsubscribe|send (e-?)?mail/i;
const CLOSE = /^\s*(✕|×|✖|X|סגור|סגירה|ביטול|close|cancel)\s*$/i;
const SAMPLE = 'בדיקה אוטומטית: אני רוצה רעיון לארוחת ערב קלה';
const MAX_CONTROLS = 25;
const TEAM_SECONDS = 75; // for trying the controls
const HARD_LIMIT_SECONDS = Number(arg.limit); // for everything; a page stuck in a loop answers nothing

const flat = (s) => s.replace(/\s+/g, ' ').trim();
const added = (before, after) => {
  const old = new Set(before.split('\n').map(flat));
  return after.split('\n').map(flat).filter((l) => l && !old.has(l)).slice(0, 6).join(' / ').slice(0, 400);
};

/** Tests one site in a browser of its own, so stopping it is always possible. */
async function testSite(url, launch) {
  const out = { log: [], shots: [] };
  const browser = await launch();
  let timer;
  const limit = new Promise((done) => {
    timer = setTimeout(() => { out.log.push(`The test was stopped after ${HARD_LIMIT_SECONDS} seconds: the page stopped answering.`); done(); }, HARD_LIMIT_SECONDS * 1000);
  });
  await Promise.race([visit(browser, url, out).catch((e) => out.log.push(`The test stopped: ${e.message.split('\n')[0].slice(0, 200)}`)), limit]);
  clearTimeout(timer);
  const result = { log: [...out.log], shots: [...out.shots] };
  await Promise.race([browser.close().catch(() => {}), new Promise((done) => setTimeout(done, 5000))]);
  return result;
}

async function visit(browser, url, { log, shots }) {
  const errors = [], dialogs = [];
  const until = Date.now() + TEAM_SECONDS * 1000;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL' });
  const page = await context.newPage();
  page.setDefaultTimeout(2000);
  page.on('pageerror', (e) => errors.push(`script error: ${e.message.slice(0, 160)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 160)}`));
  page.on('response', (r) => r.status() >= 500 && errors.push(`server error ${r.status()} from ${new URL(r.url()).pathname}`));
  page.on('dialog', async (d) => { dialogs.push(d.message().slice(0, 120)); await d.dismiss().catch(() => {}); });
  const text = () => page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
  const shot = async (what, p = page) => {
    if (shots.length < 9) shots.push({ what, png: await p.screenshot() });
  };
  const open = async () => { await page.goto(url, { waitUntil: 'load', timeout: 30_000 }); await page.waitForTimeout(1200); };
  // An app that asks a model or a server needs longer than a page that only shows and hides.
  const settle = async (before, patience) => {
    for (const end = Date.now() + patience; Date.now() < end; ) {
      await page.waitForTimeout(400);
      const now = await text();
      if (added(before, now) && !/טוען|חושב|loading|thinking|generating|…$/i.test(added(before, now))) return now;
    }
    return text();
  };
  const press = async (el) => {
    for (let i = 0; i < 2; i++) {
      try { await el.click({ timeout: 1500 }); return 'ok'; } catch {
        if (await el.isDisabled().catch(() => false)) return 'disabled';
        await page.keyboard.press('Escape');
        const close = page.locator(CONTROLS).filter({ hasText: CLOSE });
        if (await close.count()) await close.first().click({ timeout: 800 }).catch(() => {});
      }
    }
    return 'blocked';
  };

  try {
    const started = Date.now();
    const res = await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    log.push(`Opened the link: HTTP ${res?.status() ?? '?'} in ${((Date.now() - started) / 1000).toFixed(1)} s, title "${flat(await page.title())}"`);
    await page.waitForTimeout(1500);
    log.push(`First screen says: ${flat(await text()).slice(0, 500) || '(no text)'}`);
    await shot('First screen');
    if (await page.locator('input[type=password]:visible').count()) log.push('It asks for a password before anything can be used; the test has no account.');

    // Forms first: they are usually what the product is for.
    const fields = page.locator('textarea:visible,input[type=text]:visible,input[type=search]:visible,input:not([type]):visible');
    for (let i = 0; i < Math.min(await fields.count(), 6); i++) await fields.nth(i).fill(SAMPLE).catch(() => {});
    if (await fields.count()) {
      const before = await text();
      const send = page.locator('button[type=submit]:visible,input[type=submit]:visible,form button:visible,button:visible').filter({ hasNotText: NEVER });
      const main = (await send.count()) ? send.filter({ hasText: /שלח|צור|חפש|המלצ|התחל|submit|send|create|generate|search|ask|go/i }) : send;
      const button = (await main.count()) ? main.first() : null;
      if (button) { log.push(`Typed "${SAMPLE}" and pressed "${flat(await button.innerText().catch(() => '')) || 'submit'}".`); await press(button); } else { log.push(`Typed "${SAMPLE}" and pressed Enter.`); await fields.first().press('Enter').catch(() => {}); }
      const got = added(before, await settle(before, 20_000));
      log.push(got ? `It answered: ${got}` : 'Nothing new appeared within 20 seconds.');
      await shot('After sending the form');
      await open();
    }

    const seen = new Set(); let used = 0, blocked = 0;
    while (used < MAX_CONTROLS && Date.now() < until) {
      const all = page.locator(CONTROLS); let el = null, name = '';
      for (let i = 0, n = await all.count(); i < n && !el; i++) {
        const label = flat(await all.nth(i).evaluate((x) => x.innerText || x.value || x.getAttribute('aria-label') || x.title || '').catch(() => '')).slice(0, 60);
        const key = label.replace(/\d+/g, '#').slice(0, 40);
        if (!label || seen.has(key)) continue;
        seen.add(key);
        if (NEVER.test(label)) { log.push(`"${label}": left alone on purpose`); continue; }
        el = await all.nth(i).elementHandle().catch(() => null); name = label;
      }
      if (!el) break;
      const before = await text(), said = dialogs.length, failed = errors.length;
      const result = await press(el);
      if (result !== 'ok') { log.push(`"${name}": ${result === 'disabled' ? 'disabled at that moment' : 'did not respond to a click'}`); if (result === 'blocked') { blocked++; await open(); } continue; }
      used++;
      const got = added(before, await settle(before, 1500));
      const extra = [...dialogs.slice(said).map((d) => `message: ${d}`), ...errors.slice(failed)].join('; ');
      log.push(`"${name}": ${got ? `shows: ${got}` : 'no new text (it may scroll, play sound or change the look)'}${extra ? ` | ${extra}` : ''}`);
      if (got && [1, 3, 6, 10].includes(used)) await shot(`After "${name}"`);
      if (new URL(page.url()).origin !== new URL(url).origin) { log.push(`"${name}" leads to another site (${new URL(page.url()).hostname}).`); await open(); }
    }
    log.push(`Used ${used} different controls; ${blocked} did not respond.`);

    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'he-IL' });
    const small = await phone.newPage();
    await small.goto(url, { waitUntil: 'load', timeout: 30_000 });
    await small.waitForTimeout(1500);
    log.push(`On a phone: ${(await small.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2)) ? 'the page scrolls sideways' : 'it fits the screen'}.`);
    if (shots.length >= 9) shots.pop();
    await shot('On a phone', small);
    await phone.close();
  } catch (e) {
    log.push(`The test stopped: ${e.message.split('\n')[0].slice(0, 200)}`);
  }
  log.push(`Errors during the test: ${errors.length ? [...new Set(errors)].slice(0, 8).join('; ') : 'none'}`);
}

async function asPdf(browser, team, shots) {
  const page = await browser.newPage();
  const body = shots.map((s) => `<section><h3>${s.what.replace(/[<&]/g, ' ')}</h3><img src="data:image/png;base64,${s.png.toString('base64')}"></section>`).join('');
  await page.setContent(`<style>section{break-after:page;font-family:sans-serif}img{max-width:100%;max-height:170mm}</style>${body}`);
  const pdf = await page.pdf({ format: 'A4', landscape: true });
  await page.close();
  return pdf;
}

const overview = await fetch(`${base}/overview`, { headers });
if (!overview.ok) throw new Error(`GET overview: ${overview.status} ${(await overview.text()).slice(0, 200)}`);
const round = (await overview.json()).rounds.find((r) => String(r.id) === arg.round);
if (!round) throw new Error(`No round ${arg.round} in course ${arg.course}`);
const teams = round.presentations.filter((p) => p.demo_url && (!arg.team || p.team_name === arg.team));
console.log(`${round.title}: testing ${teams.length} of ${round.presentations.length} teams`);
mkdirSync(arg.out, { recursive: true });
const refused = new Set();
const guard = arg['allow-private'] ? null : await startGuardedProxy({ upstreamResolves: arg['proxy-resolves'], onRefused: (host, why) => refused.add(`${host} (${why})`) });
const program = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};
const launch = () => chromium.launch({ ...program, ...(guard ? { proxy: guard.proxy } : {}) });
const browser = await chromium.launch(program); // only turns the screenshots into a PDF
const intro = `Tested ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC with scripts/site-test.mjs: the same steps for every team, in a real browser. The test machine has no sound or speech, so ignore failures of audio. "No new text" does not mean a control is broken. Quoted text is the site's own.`;
let failed = 0;
for (let i = 0; i < teams.length; i += 4) {
  await Promise.all(teams.slice(i, i + 4).map(async (p) => {
    const { log, shots } = await testSite(p.demo_url, launch);
    const report = [intro, `Site: ${p.demo_url}`, ...log.map((l) => `- ${l}`)].join('\n').slice(0, 19_000);
    const pdf = await asPdf(browser, p.team_name, shots);
    writeFileSync(path.join(arg.out, `${p.id}.txt`), report);
    writeFileSync(path.join(arg.out, `${p.id}.pdf`), pdf);
    let sent = 'saved';
    if (arg.upload) {
      const form = new FormData();
      form.append('report', report);
      form.append('file', new Blob([pdf], { type: 'application/pdf' }), `${p.id}.pdf`);
      const res = await fetch(`${base}/presentations/${p.id}/site-test`, { method: 'POST', headers, body: form });
      sent = res.ok ? 'uploaded' : `NOT uploaded: ${res.status} ${(await res.text()).slice(0, 160)}`;
      if (!res.ok) failed++;
    }
    console.log(`${p.team_name}: ${log.length} lines, ${shots.length} screenshots, ${(pdf.length / 1e6).toFixed(1)} MB, ${sent}`);
  }));
}
await browser.close();
guard?.close();
if (refused.size) console.log(`Refused, not on the public internet: ${[...refused].join(', ')}`);
process.exit(failed ? 1 : 0);
