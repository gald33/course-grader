'use client';

import { Dice5, Eye } from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

import { MyReviewsTab } from '@/components/peer-review/my-reviews-tab';
import { BilingualName } from '@/components/ui/bilingual-name';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubTabs, useUrlTab } from '@/components/ui/sub-tabs';
import {
  apiBase,
  apiDelete,
  apiFetch,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  errorMessage,
  putToStorage,
  type UploadTarget
} from '@/lib/api';

/* =============== Types =============== */

type SessionRow = { number: number; held_on: string | null; title: string };
type PresentationRow = {
  id: number;
  team_id: number;
  team_name: string;
  project_title: string;
  session_number: number | null;
  original_session_number: number | null;
  assignment_source: string;
  status: string;
  review_open: boolean;
  demo_url: string;
  link_status: 'ok' | 'warning' | 'broken' | '';
  link_detail: string;
  video_urls: string[];
  repo_url: string;
  repo_status: 'ok' | 'broken' | '';
  repo_detail: string;
  site_tested: boolean;
  materials_text: string;
  has_slides: boolean;
  slides_artifact_id: number | null;
  review_count: number;
  llm_reviewed: boolean;
  moves: number;
};
type RoundRow = {
  id: number;
  number: number;
  kind: 'progress' | 'final';
  title: string;
  status: 'draft' | 'scheduling' | 'reviewing' | 'closed';
  sessions: { number: number; capacity: number; load: number }[];
  selection_deadline: string | null;
  review_deadline: string | null;
  released_at: string | null;
  rubric_version: { id: number; version: number } | null;
  target_mean: number;
  target_std: number;
  missing_review_policy: 'default' | 'missing' | 'zero';
  participation_factor: boolean;
  llm_enabled: boolean;
  llm_weight: number;
  instructor_weight: number;
  counts_toward_grade: boolean;
  gradebook_task: GradebookTask | null;
  peer_weight: number;
  obligations: { expected: number; completed: number };
  presentations: PresentationRow[];
};
type Overview = {
  sessions: SessionRow[];
  rounds: RoundRow[];
  teams: { id: number; name: string; project_title: string; member_count: number }[];
  student_count: number;
};

// Teams, accounts and the students' links are course pages of their own
// (Students and Teams in the course sidebar); peer review uses them.
type TabKey = 'schedule' | 'rubrics' | 'mine' | 'reviews' | 'scores';
const TABS: { key: TabKey; label: string }[] = [
  { key: 'schedule', label: 'Schedule & windows' },
  { key: 'rubrics', label: 'Rubrics' },
  { key: 'mine', label: 'My reviews' },
  { key: 'reviews', label: 'Reviews & participation' },
  { key: 'scores', label: 'Scores & export' }
];

const STATUS_PILL: Record<RoundRow['status'], string> = {
  draft: 'pill',
  scheduling: 'pill pill-info',
  reviewing: 'pill pill-forest',
  closed: 'pill pill-warn'
};

/* =============== Helpers =============== */

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}
function fmt(v: number | null | undefined, digits = 2): string {
  return v == null ? '—' : v.toFixed(digits);
}
function pct(v: number | null | undefined): string {
  return v == null ? '—' : `${(v * 100).toFixed(1)}%`;
}
function roundName(r: RoundRow): string {
  return r.counts_toward_grade ? `${r.number}. ${r.title}` : r.title;
}

function Th({ children, className = '' }: { children?: React.ReactNode; className?: string }) {
  return (
    <th className={`label-eyebrow border-b border-border px-3 py-2.5 text-left font-semibold ${className}`}>{children}</th>
  );
}
function Td({ children, className = '' }: { children?: React.ReactNode; className?: string }) {
  return <td className={`px-3 py-2.5 align-top ${className}`}>{children}</td>;
}
function TableCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-auto rounded-lg border border-border bg-card shadow-soft">
      <table className="w-full border-collapse text-[14px]">{children}</table>
    </div>
  );
}

/* =============== Step =============== */

export function PeerReviewStep({ courseId, setToast }: { courseId: number; setToast: (m: string) => void }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tab, setTab] = useUrlTab(TABS.map((t) => t.key));
  const [roundId, setRoundId] = useState<number | null>(null);
  const base = `/api/courses/${courseId}/peer`;

  const load = useCallback(async () => {
    const data = await apiGet<Overview>(`${base}/overview`);
    setOverview(data);
    setRoundId((cur) => {
      if (cur && data.rounds.some((r) => r.id === cur)) return cur;
      const active = data.rounds.find((r) => r.status === 'reviewing') ?? data.rounds.find((r) => r.status === 'scheduling');
      return (active ?? data.rounds[0])?.id ?? null;
    });
  }, [base]);

  useEffect(() => {
    void load().catch((e) => setToast(errorMessage(e)));
  }, [load, setToast]);

  const run = useCallback(
    async (fn: () => Promise<unknown>, success?: string) => {
      try {
        await fn();
        if (success) setToast(success);
      } catch (e) {
        setToast(errorMessage(e));
      }
      await load().catch(() => undefined);
    },
    [load, setToast]
  );

  if (!overview) return <div className="pt-6 text-ink-3">Loading…</div>;

  if (overview.rounds.length === 0) {
    return (
      <div className="grid gap-3.5 pt-6">
        <Card>
          <div className="label-eyebrow mb-1">Peer review</div>
          <h2 className="font-display text-[24px]">Set up the presentation schedule</h2>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-ink-2">
            Creates 13 sessions and 5 review rounds: four progress rounds (sessions 2–3, 4–5, 6–7, 8–9) and the final
            round (sessions 12–13), with room for four teams per session. Sessions 10–11 stay free for postponed
            presentations. Default rubrics are created too; everything stays editable.
          </p>
          <Button className="mt-4" onClick={() => run(() => apiPost(`${base}/setup`), 'Schedule created')}>
            Create default schedule
          </Button>
        </Card>
      </div>
    );
  }

  const round = overview.rounds.find((r) => r.id === roundId) ?? overview.rounds[0];

  return (
    <div className="grid gap-4 pt-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <SubTabs label="Peer review" tabs={TABS} active={tab} onChange={setTab} />
        </div>
        <a
          href={`/course/${courseId}/student-view?tab=review`}
          className="mb-1.5 text-[13px] text-forest no-underline hover:underline"
        >
          <Eye className="me-1.5 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />View as student
        </a>
      </div>

      {tab !== 'rubrics' ? (
        <div className="flex flex-wrap gap-2">
          {overview.rounds.map((r) => (
            <button
              key={r.id}
              onClick={() => setRoundId(r.id)}
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-[13px] ${
                r.id === round.id ? 'border-forest bg-forest-tint text-forest' : 'border-border bg-card text-ink-2'
              }`}
            >
              <span className="font-semibold">{roundName(r)}</span>
              {!r.counts_toward_grade ? <span className="pill pill-terra">practice</span> : null}
              <span className={STATUS_PILL[r.status]}>{r.released_at ? 'released' : r.status}</span>
            </button>
          ))}
        </div>
      ) : null}

      <RoundWarnings base={base} rounds={overview.rounds} run={run} />

      {tab === 'schedule' ? <ScheduleTab base={base} overview={overview} round={round} run={run} /> : null}
      {tab === 'rubrics' ? <RubricsTab base={base} setToast={setToast} /> : null}
      {tab === 'mine' ? <MyReviewsTab key={round.id} base={base} round={round} setToast={setToast} /> : null}
      {tab === 'reviews' ? <ReviewsTab key={round.id} base={base} round={round} run={run} /> : null}
      {tab === 'scores' ? <ScoresTab key={round.id} base={base} courseId={courseId} round={round} run={run} setToast={setToast} /> : null}
    </div>
  );
}

type Run = (fn: () => Promise<unknown>, success?: string) => Promise<void>;

/* Two states in which students' reviews go missing: a practice round left open
 * beside a graded round (students review its teams there instead), and a graded
 * round open for reviewing in which no presentation accepts reviews. */
function RoundWarnings({ base, rounds, run }: { base: string; rounds: RoundRow[]; run: Run }) {
  const gradedOpen = rounds.filter((r) => r.counts_toward_grade && r.status === 'reviewing');
  const practiceOpen = gradedOpen.length ? rounds.filter((r) => !r.counts_toward_grade && r.status === 'reviewing') : [];
  // The final round opens each team by itself on the day it picked, without setting review_open.
  const shut = gradedOpen.filter((r) => r.kind !== 'final' && r.presentations.length && !r.presentations.some((p) => p.review_open));
  if (!practiceOpen.length && !shut.length) return null;
  return (
    <div className="grid gap-2">
      {practiceOpen.map((r) => (
        <div key={r.id} className="hint hint-warm items-center">
          <span className="hint-icon">!</span>
          <div className="flex-1">
            <strong className="text-ink">{roundName(r)} is still open.</strong> Students can review its teams there by
            mistake instead of in {gradedOpen.map(roundName).join(', ')}, and those reviews never count.
          </div>
          <Button
            size="sm"
            variant="soft"
            onClick={() => run(() => apiPost(`${base}/rounds/${r.id}/actions/close`), `${roundName(r)} closed`)}
          >
            Close practice round
          </Button>
        </div>
      ))}
      {shut.map((r) => (
        <div key={r.id} className="hint hint-warm items-center">
          <span className="hint-icon">!</span>
          <div className="flex-1">
            <strong className="text-ink">{roundName(r)} is open for reviewing, but no presentation accepts reviews,</strong>{' '}
            so students can’t review it yet.
          </div>
          <Button
            size="sm"
            variant="soft"
            onClick={() =>
              run(() => apiPost(`${base}/rounds/${r.id}/reviewing`, { open: true }), `All of ${roundName(r)} accepts reviews`)
            }
          >
            Open all presentations
          </Button>
        </div>
      ))}
    </div>
  );
}

/* =============== Schedule =============== */

function ScheduleTab({ base, overview, round, run }: { base: string; overview: Overview; round: RoundRow; run: Run }) {
  const [linkCheck, setLinkCheck] = useState<{ roundId: number; counts: Record<string, number> } | null>(null);
  const act = (action: string, msg: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    return run(() => apiPost(`${base}/rounds/${round.id}/actions/${action}`), msg);
  };
  const sessionNumbers = round.sessions.map((s) => s.number);
  const extraSessions = round.presentations
    .map((p) => p.session_number)
    .filter((n): n is number => n != null && !sessionNumbers.includes(n));
  const sessionsShown = [...sessionNumbers, ...Array.from(new Set(extraSessions)).sort((a, b) => a - b)];
  const heldOn = (n: number) => overview.sessions.find((s) => s.number === n)?.held_on;

  return (
    <div className="grid gap-4">
      <Card className="grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="label-eyebrow mb-1">
              {round.counts_toward_grade
                ? `Round ${round.number} · ${round.kind === 'final' ? 'final presentations' : 'progress review'}`
                : 'Practice round · not part of any grade'}
            </div>
            <h2 className="font-display text-[24px] leading-tight">{round.title}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
              <span className={STATUS_PILL[round.status]}>{round.status}</span>
              {round.released_at ? <span className="pill pill-ok">results released</span> : null}
              <span>
                Rubric:{' '}
                {round.rubric_version ? `v${round.rubric_version.version} (frozen)` : 'frozen when reviewing opens'}
              </span>
              <span>
                · Reviews {round.obligations.completed}/{round.obligations.expected}
              </span>
              {linkCheck?.roundId === round.id ? (
                <span>
                  · Links re-checked: {linkCheck.counts.ok ?? 0} ok · {linkCheck.counts.broken ?? 0} broken
                  {linkCheck.counts.warning ? ` · ${linkCheck.counts.warning} warning` : ''} ·{' '}
                  {linkCheck.counts.missing ?? 0} missing
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {round.status === 'draft' ? (
              <Button size="sm" variant="soft" onClick={() => act('open-selection', 'Date selection opened')}>
                Open date selection
              </Button>
            ) : null}
            {round.status === 'scheduling' ? (
              <Button size="sm" variant="soft" onClick={() => act('random-assign', 'Unassigned teams placed')}>
                <Dice5 className="h-3.5 w-3.5" aria-hidden />
                Random-assign unassigned
              </Button>
            ) : null}
            {round.status === 'draft' || round.status === 'scheduling' ? (
              <Button
                size="sm"
                onClick={() =>
                  act(
                    'open-reviewing',
                    'Reviewing opened — rubric frozen',
                    'Open reviewing? This freezes the rubric for this round and snapshots team membership.'
                  )
                }
              >
                Open reviewing
              </Button>
            ) : null}
            {round.status === 'reviewing' ? (
              <Button
                size="sm"
                variant="warm"
                onClick={() => act('close', 'Round closed', 'Close reviewing for both sessions of this round?')}
              >
                Close round
              </Button>
            ) : null}
            {round.status === 'closed' && !round.released_at ? (
              <>
                <Button size="sm" variant="outline" onClick={() => act('reopen', 'Round reopened')}>
                  Reopen
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    act('release', 'Results released', 'Release aggregate scores and anonymised feedback to the teams?')
                  }
                >
                  Release results
                </Button>
              </>
            ) : null}
            {round.released_at ? (
              <Button size="sm" variant="outline" onClick={() => act('unrelease', 'Results hidden again')}>
                Unrelease
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                run(async () => {
                  const res = await apiPost<{ counts: Record<string, number> }>(`${base}/rounds/${round.id}/check-links`);
                  setLinkCheck({ roundId: round.id, counts: res.counts });
                }, 'Links re-checked')
              }
            >
              Re-check all links
            </Button>
            <Button size="sm" variant="ghost" onClick={() => act('sync', 'Synced teams and roster')}>
              Sync teams/roster
            </Button>
          </div>
        </div>

        {round.status === 'reviewing' && !round.counts_toward_grade ? (
          <div className="rounded-md bg-terracotta-tint px-3 py-2.5 text-[13px]">
            Practice round: every presentation accepts reviews while it's open, and teams you create or change join it
            automatically. Its scores are shown for practice only and never count toward a grade.
          </div>
        ) : null}
        {round.status === 'reviewing' && round.counts_toward_grade && round.kind === 'final' ? (
          <div className="rounded-md bg-forest-tint px-3 py-2.5 text-[13px]" data-testid="final-opens-by-day">
            Reviews open by themselves: each team can be reviewed from the day it presents. Nothing to switch on. To stop
            reviews, set a review deadline or close the round.
          </div>
        ) : null}
        {round.status === 'reviewing' && round.counts_toward_grade && round.kind !== 'final' ? (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-forest-tint px-3 py-2.5 text-[13px]">
            <span className="font-semibold text-forest">Reviews per session:</span>
            {(() => {
              const allOpen = round.presentations.length > 0 && round.presentations.every((p) => p.review_open);
              const unscheduled = round.presentations.filter((p) => p.session_number == null).length;
              return (
                <Button
                  size="sm"
                  variant={allOpen ? 'default' : 'outline'}
                  title={unscheduled ? `${unscheduled} presentations have no session; this switch covers them too` : undefined}
                  onClick={() =>
                    run(
                      () => apiPost(`${base}/rounds/${round.id}/reviewing`, { open: !allOpen }),
                      allOpen ? 'All presentations closed for reviews' : 'All presentations open for reviews'
                    )
                  }
                >
                  All presentations: {allOpen ? 'open ✓' : 'closed'}
                </Button>
              );
            })()}
            {sessionsShown.map((n) => {
              const inSession = round.presentations.filter((p) => p.session_number === n);
              if (!inSession.length) return null;
              const open = inSession.every((p) => p.review_open);
              return (
                <Button
                  key={n}
                  size="sm"
                  variant={open ? 'default' : 'outline'}
                  onClick={() =>
                    run(
                      () => apiPost(`${base}/rounds/${round.id}/sessions/${n}/reviewing`, { open: !open }),
                      open ? `Session ${n} closed for reviews` : `Session ${n} open for reviews`
                    )
                  }
                >
                  Session {n}: {open ? 'open ✓' : 'closed'}
                </Button>
              );
            })}
          </div>
        ) : null}

        <RoundSettings base={base} round={round} run={run} />
      </Card>

      <PresentationsTable base={base} round={round} sessionsShown={sessionsShown} heldOn={heldOn} run={run} />

      <div className="flex justify-end">
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            window.confirm('Create a practice round and open it for reviews now? It never counts toward a grade.') &&
            run(() => apiPost(`${base}/rounds/practice`, { title: 'Practice round (not graded)', open_now: true }), 'Practice round opened')
          }
        >
          + Add practice round
        </Button>
      </div>

      <details className="rounded-lg border border-border bg-card p-4 shadow-soft">
        <summary className="cursor-pointer text-[14px] font-semibold">Session dates (1–13)</summary>
        <p className="mt-2 text-[13px] text-ink-3">
          Dates let the student page put “today’s presentations” first and show dates when teams pick a slot.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {overview.sessions.map((s) => (
            <label key={s.number} className="flex items-center gap-2 text-[13px]">
              <span className="w-[86px] shrink-0 font-semibold">Session {s.number}</span>
              <Input
                type="date"
                className="h-9"
                defaultValue={s.held_on ?? ''}
                onChange={(e) =>
                  run(() => apiPatch(`${base}/sessions/${s.number}`, { held_on: e.target.value || null }))
                }
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

function RoundSettings({ base, round, run }: { base: string; round: RoundRow; run: Run }) {
  const [selection, setSelection] = useState(toLocalInput(round.selection_deadline));
  const [review, setReview] = useState(toLocalInput(round.review_deadline));
  const [caps, setCaps] = useState(round.sessions.map((s) => ({ number: s.number, capacity: s.capacity })));
  useEffect(() => {
    setSelection(toLocalInput(round.selection_deadline));
    setReview(toLocalInput(round.review_deadline));
    setCaps(round.sessions.map((s) => ({ number: s.number, capacity: s.capacity })));
  }, [round]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    run(
      () =>
        apiPatch(`${base}/rounds/${round.id}`, {
          sessions: caps,
          selection_deadline: selection ? new Date(selection).toISOString() : null,
          clear_selection_deadline: !selection,
          review_deadline: review ? new Date(review).toISOString() : null,
          clear_review_deadline: !review
        }),
      'Round settings saved'
    );
  };

  return (
    <form onSubmit={save} className="grid gap-3 border-t border-line-soft pt-4 md:grid-cols-[1fr_1fr_1.4fr_auto] md:items-end">
      <div>
        <Label>Selection deadline</Label>
        <Input type="datetime-local" value={selection} onChange={(e) => setSelection(e.target.value)} />
      </div>
      <div>
        <Label>Review deadline (edits close)</Label>
        <Input type="datetime-local" value={review} onChange={(e) => setReview(e.target.value)} />
      </div>
      <div>
        <Label>Capacity per session</Label>
        <div className="flex flex-wrap gap-2">
          {caps.map((c, i) => (
            <label key={c.number} className="flex items-center gap-1.5 text-[13px]">
              S{c.number}
              <Input
                type="number"
                min={0}
                max={20}
                className="h-9 w-16"
                value={c.capacity}
                onChange={(e) => setCaps(caps.map((x, j) => (j === i ? { ...x, capacity: Number(e.target.value) } : x)))}
              />
            </label>
          ))}
        </div>
      </div>
      <Button type="submit" size="sm" variant="soft">
        Save
      </Button>
    </form>
  );
}

function PresentationsTable({
  base,
  round,
  sessionsShown,
  heldOn,
  run
}: {
  base: string;
  round: RoundRow;
  sessionsShown: number[];
  heldOn: (n: number) => string | null | undefined;
  run: Run;
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [history, setHistory] = useState<{ id: number; rows: Record<string, unknown>[] } | null>(null);
  // A move changes the round payload; drop any history panel so it can't go stale.
  useEffect(() => setHistory(null), [round]);

  const byId = useMemo(() => Object.fromEntries(round.presentations.map((p) => [p.id, p])), [round.presentations]);
  const sorted = [...round.presentations].sort(
    (a, b) => (a.session_number ?? 99) - (b.session_number ?? 99) || a.team_name.localeCompare(b.team_name)
  );
  const showHistory = async (id: number) => {
    if (history?.id === id) return setHistory(null);
    setHistory({ id, rows: await apiGet(`${base}/presentations/${id}/moves`) });
  };

  return (
    <TableCard>
      <thead>
        <tr>
          <Th className="pl-5">Team</Th>
          <Th>Session</Th>
          <Th>Source</Th>
          <Th>Reviews</Th>
          <Th>Materials</Th>
          <Th className="pr-5 text-right">Actions</Th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((p) => (
          <FragmentRows key={p.id}>
            <tr className="border-b border-line-soft">
              <Td className="pl-5">
                <div className="font-semibold">{p.team_name}</div>
                <div className="text-[12px] text-ink-3">{p.project_title || '—'}</div>
              </Td>
              <Td>
                {p.session_number == null ? (
                  <span className="pill pill-warn">unassigned</span>
                ) : (
                  <span>
                    S{p.session_number}
                    {heldOn(p.session_number) ? (
                      <span className="text-[12px] text-ink-3"> · {heldOn(p.session_number)}</span>
                    ) : null}
                  </span>
                )}
                {p.status === 'postponed' ? <span className="pill pill-terra ml-1.5">postponed</span> : null}
                {p.original_session_number != null && p.original_session_number !== p.session_number ? (
                  <div className="text-[11px] text-ink-3">originally S{p.original_session_number}</div>
                ) : null}
                {round.status === 'reviewing' ? (
                  <div className="mt-1">
                    <label className="flex items-center gap-1.5 text-[12px]">
                      <input
                        type="checkbox"
                        checked={p.review_open}
                        onChange={() =>
                          run(() => apiPatch(`${base}/presentations/${p.id}`, { review_open: !p.review_open }))
                        }
                      />
                      accepting reviews
                    </label>
                  </div>
                ) : null}
              </Td>
              <Td>
                <span className="text-[12px] text-ink-2">{p.assignment_source || '—'}</span>
                {p.moves ? (
                  <button className="ml-1.5 text-[12px] text-forest hover:underline" onClick={() => showHistory(p.id)}>
                    {p.moves} move{p.moves > 1 ? 's' : ''}
                  </button>
                ) : null}
              </Td>
              <Td className="tnum">
                {p.review_count}
                {p.llm_reviewed ? <span className="pill pill-info ml-1.5">AI ✓</span> : null}
              </Td>
              <Td className="text-[12px]">
                {p.demo_url ? (
                  <a href={p.demo_url} target="_blank" rel="noreferrer" className="text-forest hover:underline">
                    demo ↗
                  </a>
                ) : (
                  <span className="text-ink-4">no demo</span>
                )}
                {p.demo_url && p.link_status ? (
                  <span
                    className={`pill ml-1.5 ${p.link_status === 'ok' ? 'pill-ok' : p.link_status === 'warning' ? 'pill-warn' : 'pill-bad'}`}
                    title={p.link_detail}
                  >
                    {p.link_status === 'ok' ? 'link ok' : p.link_status}
                  </span>
                ) : null}
                {' · '}
                {p.has_slides && p.slides_artifact_id ? (
                  <a
                    href={`${apiBase()}/api/artifacts/${p.slides_artifact_id}?inline=1`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-forest hover:underline"
                  >
                    slides ↗
                  </a>
                ) : (
                  <span className="text-ink-4">no slides</span>
                )}
                {p.site_tested ? (
                  <span className="pill pill-ok ml-1.5" title="A test run of this site is recorded for the AI grader">
                    site tested
                  </span>
                ) : null}
                {p.repo_url ? (
                  <>
                    {' · '}
                    <a href={p.repo_url} target="_blank" rel="noreferrer" className="text-forest hover:underline">
                      code ↗
                    </a>
                    {p.repo_status === 'broken' ? (
                      <span className="pill pill-bad ml-1.5" title={p.repo_detail}>
                        private?
                      </span>
                    ) : null}
                  </>
                ) : null}
                {p.video_urls.map((url, i) => (
                  <span key={url}>
                    {' · '}
                    <a href={url} target="_blank" rel="noreferrer" className="text-forest hover:underline">
                      video{p.video_urls.length > 1 ? ` ${i + 1}` : ''} ↗
                    </a>
                  </span>
                ))}
                {' · '}
                <span className={p.materials_text ? 'text-ink-2' : 'text-ink-4'}>
                  {p.materials_text ? 'description ✓' : 'no description'}
                </span>
              </Td>
              <Td className="pr-5 text-right">
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setMoving(moving === p.id ? null : p.id)}>
                    Move / swap
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(editing === p.id ? null : p.id)}>
                    Materials
                  </Button>
                </div>
              </Td>
            </tr>
            {moving === p.id ? (
              <tr className="border-b border-line-soft bg-paper-2">
                <td colSpan={6} className="px-5 py-3">
                  <MoveForm
                    base={base}
                    round={round}
                    p={p}
                    sessions={sessionsShown}
                    others={round.presentations.filter((o) => o.id !== p.id)}
                    run={run}
                    done={() => setMoving(null)}
                  />
                </td>
              </tr>
            ) : null}
            {editing === p.id ? (
              <tr className="border-b border-line-soft bg-paper-2">
                <td colSpan={6} className="px-5 py-3">
                  <MaterialsForm base={base} p={p} run={run} done={() => setEditing(null)} />
                </td>
              </tr>
            ) : null}
            {history?.id === p.id ? (
              <tr className="border-b border-line-soft bg-paper-2">
                <td colSpan={6} className="px-5 py-3 text-[12px]">
                  {history.rows.map((m) => (
                    <div key={String(m.id)}>
                      {fmtDate(m.created_at as string)} · {String(m.kind)} by {String(m.actor)}: S
                      {String(m.from_session ?? '—')} → S{String(m.to_session ?? '—')}
                      {m.reason ? ` — “${String(m.reason)}”` : ''}
                    </div>
                  ))}
                  {!history.rows.length ? 'No moves recorded.' : null}
                  {byId[p.id]?.review_count ? (
                    <div className="mt-1 text-ink-3">Reviews stay attached to this presentation across moves.</div>
                  ) : null}
                </td>
              </tr>
            ) : null}
          </FragmentRows>
        ))}
      </tbody>
    </TableCard>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function MoveForm({
  base,
  round,
  p,
  sessions,
  others,
  run,
  done
}: {
  base: string;
  round: RoundRow;
  p: PresentationRow;
  sessions: number[];
  others: PresentationRow[];
  run: Run;
  done: () => void;
}) {
  const options = Array.from(new Set([...sessions, 10, 11, ...Array.from({ length: 13 }, (_, i) => i + 1)])).sort(
    (a, b) => a - b
  );
  const [target, setTarget] = useState<string>(String(p.session_number ?? sessions[0] ?? ''));
  const [postpone, setPostpone] = useState(false);
  const [reason, setReason] = useState('');
  const [swapWith, setSwapWith] = useState<string>('');

  const move = (e: FormEvent) => {
    e.preventDefault();
    run(
      () =>
        apiPatch(`${base}/presentations/${p.id}`, {
          move: true,
          session_number: target === '' ? null : Number(target),
          postpone,
          reason
        }),
      postpone ? 'Presentation postponed' : 'Presentation moved'
    ).then(done);
  };
  const swap = () => {
    if (!swapWith) return;
    run(
      () => apiPost(`${base}/rounds/${round.id}/swap`, { a_id: p.id, b_id: Number(swapWith), reason }),
      'Presentations swapped'
    ).then(done);
  };

  return (
    <form onSubmit={move} className="grid items-end gap-3 md:grid-cols-[140px_auto_1fr_auto_200px_auto]">
      <div>
        <Label>Session</Label>
        <select
          className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">Unassigned</option>
          {options.map((n) => (
            <option key={n} value={n}>
              S{n}
              {sessions.includes(n) ? ' (round)' : n === 10 || n === 11 ? ' (build time)' : ''}
            </option>
          ))}
        </select>
      </div>
      <label className="flex h-10 items-center gap-1.5 text-[13px]">
        <input type="checkbox" checked={postpone} onChange={(e) => setPostpone(e.target.checked)} /> Postponement
      </label>
      <div>
        <Label>Reason (logged)</Label>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. two members sick" />
      </div>
      <Button size="sm" type="submit">
        Move
      </Button>
      <div>
        <Label>…or swap with</Label>
        <select
          className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm"
          value={swapWith}
          onChange={(e) => setSwapWith(e.target.value)}
        >
          <option value="">Choose team…</option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>
              {o.team_name} (S{o.session_number ?? '—'})
            </option>
          ))}
        </select>
      </div>
      <Button size="sm" variant="outline" type="button" disabled={!swapWith} onClick={swap}>
        Approve swap
      </Button>
      <p className="text-[12px] text-ink-3 md:col-span-6">
        Moving keeps the presentation in round {round.number} with all its reviews. Moving to another session closes its
        review window until you reopen it.
      </p>
    </form>
  );
}

function MaterialsForm({ base, p, run, done }: { base: string; p: PresentationRow; run: Run; done: () => void }) {
  const [demo, setDemo] = useState(p.demo_url);
  const [videos, setVideos] = useState(p.video_urls.join('\n'));
  const [repo, setRepo] = useState(p.repo_url);
  const [text, setText] = useState(p.materials_text);
  const save = (e: FormEvent) => {
    e.preventDefault();
    run(() => apiPatch(`${base}/presentations/${p.id}`, { demo_url: demo, video_urls: videos.split('\n').filter((u) => u.trim()), ...(repo !== p.repo_url ? { repo_url: repo } : {}), materials_text: text }), 'Materials saved').then(done);
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    await run(async () => {
      const target = await apiPost<UploadTarget>(`${base}/presentations/${p.id}/slides/upload-url`);
      if (target.direct) {
        const key = await putToStorage(target, file);
        await apiPost(`${base}/presentations/${p.id}/slides/complete`, { key, filename: file.name });
        return;
      }
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch(`${base}/presentations/${p.id}/slides`, { method: 'POST', body: fd });
      if (!res.ok) throw new Error(await res.text());
    }, 'Slides uploaded');
  };
  return (
    <form onSubmit={save} className="grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
      <div>
        <Label>Demo / MVP link</Label>
        <Input value={demo} onChange={(e) => setDemo(e.target.value)} placeholder="https://" />
        <Label className="mt-3 block">GitHub repository</Label>
        <Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="https://github.com/…" />
        <Label className="mt-3 block">Presentation video links (one per line)</Label>
        <textarea
          dir="ltr"
          rows={2}
          aria-label="Presentation video links"
          className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm"
          value={videos}
          onChange={(e) => setVideos(e.target.value)}
        />
        <Label className="mt-3 block">Slides (PDF)</Label>
        <input type="file" accept="application/pdf" className="text-[13px]" onChange={(e) => upload(e.target.files?.[0])} />
      </div>
      <div>
        <Label>Description (shown to the AI grader)</Label>
        <textarea
          dir="auto"
          className="min-h-[96px] w-full rounded-md border border-border bg-card px-3 py-2 text-sm"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <Button size="sm" type="submit">
        Save
      </Button>
    </form>
  );
}

/* =============== Student accounts =============== */

type AccountRow = {
  student_id: number;
  name: string;
  national_id: string;
  email: string | null;
  has_account: boolean;
  invited_at: string | null;
  activated_at: string | null;
  is_test: boolean;
};
type AccountsData = { configured: boolean; login_url: string; students: AccountRow[] };

function AccountsCard({ courseId, setToast }: { courseId: number; setToast: (m: string) => void }) {
  const [data, setData] = useState<AccountsData | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/courses/${courseId}/accounts`;
  const load = useCallback(async () => setData(await apiGet<AccountsData>(base)), [base]);
  useEffect(() => {
    void load().catch((e) => setToast(errorMessage(e)));
  }, [load, setToast]);

  if (!data) return null;
  const real = data.students.filter((s) => !s.is_test);
  const testStudent = data.students.find((s) => s.is_test);
  const withoutAccount = real.filter((s) => s.email && !s.has_account);
  const waiting = real.filter((s) => s.has_account && !s.activated_at).length;
  const active = real.filter((s) => s.activated_at).length;
  const noEmail = real.filter((s) => !s.email).length;

  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      setToast(await fn());
    } catch (e) {
      setToast(errorMessage(e));
    } finally {
      setBusy(false);
      await load();
    }
  };

  const create = (ids: number[]) =>
    act(async () => {
      const res = await apiPost<{ counts: Record<string, number>; results: { status: string; error?: string }[] }>(
        `${base}/create`,
        { student_ids: ids }
      );
      const failed = res.results.filter((r) => r.status === 'error');
      return failed.length
        ? `${res.counts.created ?? 0} created, ${failed.length} failed: ${failed[0].error ?? ''}`
        : `${res.counts.created ?? 0} account${res.counts.created === 1 ? '' : 's'} created`;
    });

  const reset = (s: AccountRow) => {
    if (!window.confirm(`Reset ${s.name}'s password to their ID number? They'll choose a new one at next login.`)) return;
    void act(async () => {
      await apiPost(`${base}/${s.student_id}/reset-password`);
      return 'Password reset to the ID number';
    });
  };

  const createTest = () => {
    const email = window.prompt(
      'Email for your test student account (it must not be a real student\'s). Tip: a +alias of your own address, e.g. you+student@…'
    );
    if (!email) return;
    void act(async () => {
      const res = await apiPost<{ email: string }>(`${base}/test-student`, { email });
      return `Test student ${res.email} ready — first password is shown in the accounts card`;
    });
  };

  const status = (s: AccountRow) =>
    s.is_test ? (
      <span className="pill pill-info">test student</span>
    ) : !s.email ? (
      <span className="pill pill-warn">no email</span>
    ) : s.activated_at ? (
      <span className="pill pill-ok">active</span>
    ) : s.has_account ? (
      <span className="pill pill-info">waiting for first login</span>
    ) : (
      <span className="pill">no account</span>
    );

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-display text-[20px]">Student accounts</h3>
          <p className="max-w-2xl text-[13px] text-ink-3">
            Students sign in with their email. The first password is their ID number, and they must choose their own at
            first login. Emails come from the roster import (the Yedion export works). {active} active · {waiting} waiting
            for first login · {withoutAccount.length} without an account{noEmail ? ` · ${noEmail} without email` : ''}.
          </p>
        </div>
        <Button
          size="sm"
          disabled={!data.configured || busy || !withoutAccount.length}
          onClick={() => create(withoutAccount.map((s) => s.student_id))}
        >
          Create accounts ({withoutAccount.length})
        </Button>
      </div>
      {!data.configured ? (
        <div className="hint hint-warm">
          <span className="hint-icon">!</span>
          <div>Accounts need SUPABASE_PROJECT_URL and SUPABASE_SECRET_KEY on the backend.</div>
        </div>
      ) : (
        <div className="hint hint-soft">
          <span className="hint-icon">i</span>
          <div>
            No email is sent: tell students to sign in at{' '}
            <button
              className="font-mono text-forest hover:underline"
              onClick={() => navigator.clipboard.writeText(data.login_url).then(() => setToast('Login link copied'))}
            >
              {data.login_url}
            </button>{' '}
            with their email and ID number. Until a student changes it, anyone who knows both can sign in as them.
          </div>
        </div>
      )}
      {data.configured ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line-soft px-3 py-2 text-[13px]">
          {testStudent ? (
            <div>
              <b>Your test student:</b> sign in at the login link as{' '}
              <span className="font-mono">{testStudent.email}</span>
              {testStudent.activated_at ? (
                ' with the password you chose.'
              ) : (
                <>
                  {' '}
                  with first password <span className="font-mono">{testStudent.national_id}</span> (you&apos;ll pick your
                  own).
                </>
              )}{' '}
              <span className="text-ink-3">It reviews like a student but never counts in scores, exports or grades.</span>
            </div>
          ) : (
            <div className="text-ink-3">
              Want to see the site as a student? Create a test student — it takes part like anyone else but never counts
              in scores, exports or grades.
            </div>
          )}
          {testStudent ? (
            <button className="text-forest hover:underline" disabled={busy} onClick={() => reset(testStudent)}>
              Reset its password
            </button>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={createTest}>
              Create test student
            </Button>
          )}
        </div>
      ) : null}
      <details>
        <summary className="cursor-pointer text-[13px] text-ink-2">Per-student status</summary>
        <div className="mt-2 max-h-[360px] overflow-auto">
          <table className="w-full border-collapse text-[13px]">
            <tbody>
              {data.students.map((s) => (
                <tr key={s.student_id} className="border-b border-line-soft last:border-b-0">
                  <td className="py-1.5 pr-3">
                    <BilingualName name={s.name} />
                  </td>
                  <td className="py-1.5 pr-3 font-mono text-[12px] text-ink-3">{s.email ?? '—'}</td>
                  <td className="py-1.5 pr-3">{status(s)}</td>
                  <td className="py-1.5 text-right">
                    {!data.configured || !s.email ? null : s.has_account ? (
                      <button className="text-forest hover:underline" disabled={busy} onClick={() => reset(s)}>
                        Reset password
                      </button>
                    ) : (
                      <button className="text-forest hover:underline" disabled={busy} onClick={() => create([s.student_id])}>
                        Create
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}

/* =============== Students and Teams (course pages of their own) =============== */

/** Copies text, falling back to a prompt where the clipboard is blocked. */
async function copyText(text: string, msg: string, setToast: (m: string) => void) {
  try {
    await navigator.clipboard.writeText(text);
    setToast(msg);
  } catch {
    window.prompt('Copy:', text);
  }
}

/** Runs an instructor action with a toast on success or failure. */
function useToastRun(setToast: (m: string) => void): Run {
  return useCallback(
    async (fn: () => Promise<unknown>, success?: string) => {
      try {
        await fn();
        if (success) setToast(success);
      } catch (e) {
        setToast(errorMessage(e));
      }
    },
    [setToast]
  );
}

/** The course page's Teams section. */
export function TeamsStep({ courseId, setToast }: { courseId: number; setToast: (m: string) => void }) {
  const run = useToastRun(setToast);
  return (
    <div className="grid gap-4 pt-6">
      <TeamsTab base={`/api/courses/${courseId}/peer`} run={run} setToast={setToast} />
    </div>
  );
}

/** Sign-in accounts: a tab of the course page's Students section. */
export function StudentAccountsPanel({ courseId, setToast }: { courseId: number; setToast: (m: string) => void }) {
  return <AccountsCard courseId={courseId} setToast={setToast} />;
}

/** Personal links: a tab of the course page's Students section. */
export function StudentLinksPanel({ courseId, setToast }: { courseId: number; setToast: (m: string) => void }) {
  const run = useToastRun(setToast);
  return <StudentLinksCard base={`/api/courses/${courseId}/peer`} courseId={courseId} run={run} setToast={setToast} />;
}

type TeamsData = {
  settings: { teams_open: boolean; max_team_size: number; teams_deadline: string | null; teams_locked: boolean };
  unassigned: number[];
  teams: { id: number; name: string; project_title: string; join_code: string | null }[];
  students: { student_id: number; name: string; national_id: string; team_id: number | null; is_test?: boolean }[];
};
type LinkRow = { enrollment_id: number; student_id: number; name: string; national_id: string; team_name: string | null; token: string | null };

type AutoAssignProposal = {
  seed: number;
  fingerprint: string;
  max_team_size: number;
  existing: { team_id: number; student_ids: number[] }[];
  new_teams: { name: string; student_ids: number[] }[];
};
/* Where each student goes: `e:<team id>`, `n:<new team index>`, or '' (left out). */
type AutoAssignDraft = { seed: number; fingerprint: string; names: string[]; placement: Record<number, string> };

function draftFrom(p: AutoAssignProposal): AutoAssignDraft {
  const placement: Record<number, string> = {};
  p.existing.forEach((e) => e.student_ids.forEach((id) => (placement[id] = `e:${e.team_id}`)));
  p.new_teams.forEach((t, i) => t.student_ids.forEach((id) => (placement[id] = `n:${i}`)));
  return { seed: p.seed, fingerprint: p.fingerprint, names: p.new_teams.map((t) => t.name), placement };
}

/* After teams lock: propose places for unteamed students, let the instructor
 * edit the proposal, and apply it only on approval. Nothing is written before. */
function AutoAssignPanel({
  base,
  data,
  counts,
  reload,
  setToast
}: {
  base: string;
  data: TeamsData;
  counts: Record<number, number>;
  reload: () => Promise<void>;
  setToast: (m: string) => void;
}) {
  const [draft, setDraft] = useState<AutoAssignDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const max = data.settings.max_team_size;
  const nameOf = useMemo(() => new Map(data.students.map((s) => [s.student_id, s.name])), [data.students]);

  const propose = async () => {
    setBusy(true);
    try {
      setDraft(draftFrom(await apiPost<AutoAssignProposal>(`${base}/teams/auto-assign/propose`, {})));
    } catch (e) {
      setToast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!draft) {
    return (
      <div dir="rtl" className="flex flex-wrap items-center gap-2 rounded-md border border-line-soft px-3 py-2 text-[13px]">
        <Button size="sm" variant="outline" disabled={busy} onClick={propose}>
          הצע שיבוץ
        </Button>
        <span className="text-ink-3">הצעה בלבד: שום דבר לא נשמר עד שתאשרו.</span>
      </div>
    );
  }

  const placed = Object.entries(draft.placement);
  const studentsIn = (key: string) => placed.filter(([, k]) => k === key).map(([id]) => Number(id));
  const dropped = placed.filter(([, k]) => !k).map(([id]) => Number(id));
  const groups = [
    ...data.teams
      .filter((t) => studentsIn(`e:${t.id}`).length)
      .map((t) => ({ key: `e:${t.id}`, label: t.name, current: counts[t.id] ?? 0, isNew: false, index: -1 })),
    ...draft.names.map((n, i) => ({ key: `n:${i}`, label: n, current: 0, isNew: true, index: i }))
  ];
  const size = (key: string, current: number) => current + studentsIn(key).length;
  const overfull = groups.some((g) => size(g.key, g.current) > max);
  const move = (id: number, key: string) => setDraft({ ...draft, placement: { ...draft.placement, [id]: key } });

  const approve = async () => {
    const existing = data.teams
      .map((t) => ({ team_id: t.id, student_ids: studentsIn(`e:${t.id}`) }))
      .filter((e) => e.student_ids.length);
    const new_teams = draft.names
      .map((name, i) => ({ name, student_ids: studentsIn(`n:${i}`) }))
      .filter((t) => t.student_ids.length);
    setBusy(true);
    try {
      await apiPost(`${base}/teams/auto-assign/approve`, { fingerprint: draft.fingerprint, existing, new_teams });
      setToast('השיבוץ אושר ונשמר');
      setDraft(null);
    } catch (e) {
      // A stale proposal can't be applied: drop it so the next one is built from the current teams.
      if (String(e).includes('stale_proposal')) setDraft(null);
      setToast(errorMessage(e));
    } finally {
      setBusy(false);
      await reload().catch(() => undefined);
    }
  };

  return (
    <div dir="rtl" className="grid gap-3 rounded-md border border-forest/40 px-3 py-2 text-[13px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">הצעת שיבוץ (טרם נשמרה)</span>
        <span className="font-mono text-[11px] text-ink-3">seed {draft.seed}</span>
      </div>
      <p className="text-ink-3">
        קודם ממלאים צוותים קיימים שיש בהם מקום (עד {max} חברים), ואחר כך יוצרים צוותים חדשים בגדלים מאוזנים, בלי
        להשאיר סטודנט לבד כשאפשר. אפשר להעביר או להשמיט סטודנטים לפני האישור.
      </p>
      {groups.map((g) => {
        const n = size(g.key, g.current);
        if (g.isNew && !studentsIn(g.key).length) return null;
        return (
          <div key={g.key} className="grid gap-1 border-b border-line-soft pb-2 last:border-b-0">
            <div className="flex items-center gap-2">
              {g.isNew ? (
                <>
                  <span className="pill">חדש</span>
                  <Input
                    className="h-8 w-48"
                    value={g.label}
                    onChange={(e) =>
                      setDraft({ ...draft, names: draft.names.map((x, i) => (i === g.index ? e.target.value : x)) })
                    }
                  />
                </>
              ) : (
                <span className="font-medium">{g.label}</span>
              )}
              <span className={`tnum ms-auto ${n > max ? 'text-bad' : 'text-ink-3'}`}>
                {n}/{max}
                {g.current ? ` (${g.current} כבר בצוות)` : ''}
              </span>
            </div>
            {studentsIn(g.key).map((id) => (
              <div key={id} className="flex items-center gap-2">
                <span className="flex-1">{nameOf.get(id) ?? id}</span>
                <select
                  aria-label="העבר"
                  className="h-8 rounded-md border border-border bg-card px-2 text-sm"
                  value={g.key}
                  onChange={(e) => move(id, e.target.value)}
                >
                  {data.teams.map((t) => (
                    <option key={t.id} value={`e:${t.id}`}>
                      {t.name}
                    </option>
                  ))}
                  {draft.names.map((name, i) => (
                    <option key={`n:${i}`} value={`n:${i}`}>
                      {name} (חדש)
                    </option>
                  ))}
                </select>
                <button type="button" className="text-ink-3 hover:text-bad" onClick={() => move(id, '')}>
                  השמט
                </button>
              </div>
            ))}
          </div>
        );
      })}
      {dropped.length ? (
        <div className="grid gap-1">
          <span className="text-ink-3">יישארו בלי צוות:</span>
          {dropped.map((id) => (
            <div key={id} className="flex items-center gap-2">
              <span className="flex-1">{nameOf.get(id) ?? id}</span>
              <select
                aria-label="שבץ"
                className="h-8 rounded-md border border-border bg-card px-2 text-sm"
                value=""
                onChange={(e) => e.target.value && move(id, e.target.value)}
              >
                <option value="">בלי צוות</option>
                {data.teams.map((t) => (
                  <option key={t.id} value={`e:${t.id}`}>
                    {t.name}
                  </option>
                ))}
                {draft.names.map((name, i) => (
                  <option key={`n:${i}`} value={`n:${i}`}>
                    {name} (חדש)
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      ) : null}
      {overfull ? <p className="text-bad">צוות אחד או יותר עובר את הגודל המרבי ({max}).</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || overfull || !placed.some(([, k]) => k)} onClick={approve}>
          אשר ושמור
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={propose}>
          הצע מחדש
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => setDraft({ ...draft, names: [...draft.names, `צוות חדש ${draft.names.length + 1}`] })}
        >
          צוות חדש נוסף
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
          בטל
        </Button>
      </div>
    </div>
  );
}

function TeamsTab({ base, run, setToast }: { base: string; run: Run; setToast: (m: string) => void }) {
  const [data, setData] = useState<TeamsData | null>(null);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    setData(await apiGet<TeamsData>(`${base}/teams`));
  }, [base]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    await run(fn, msg);
    await load();
  };
  const copy = (text: string, msg: string) => copyText(text, msg, setToast);

  if (!data) return <div className="text-ink-3">Loading…</div>;
  const counts = data.students.reduce<Record<number, number>>((acc, s) => {
    if (s.team_id) acc[s.team_id] = (acc[s.team_id] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card className="grid content-start gap-3">
          <h3 className="font-display text-[20px]">Teams</h3>
          <div className="grid gap-2 rounded-md border border-line-soft px-3 py-2 text-[13px]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={data.settings.teams_open}
                onChange={(e) =>
                  act(
                    () => apiPut(`${base}/team-settings`, { teams_open: e.target.checked }),
                    e.target.checked ? 'Students can form teams' : 'Teams locked'
                  )
                }
              />
              Students can create, join and leave teams themselves
            </label>
            <label className="flex items-center gap-2">
              Max team size
              <Input
                type="number"
                min={1}
                max={50}
                className="h-8 w-20"
                defaultValue={data.settings.max_team_size}
                onBlur={(e) =>
                  Number(e.target.value) !== data.settings.max_team_size &&
                  act(() => apiPut(`${base}/team-settings`, { max_team_size: Number(e.target.value) }), 'Max team size saved')
                }
              />
            </label>
            <label className="flex flex-wrap items-center gap-2">
              Teams lock at
              <Input
                key={data.settings.teams_deadline ?? 'none'}
                type="datetime-local"
                className="h-8 w-auto"
                defaultValue={toLocalInput(data.settings.teams_deadline)}
                onBlur={(e) =>
                  e.target.value !== toLocalInput(data.settings.teams_deadline) &&
                  act(
                    () =>
                      apiPut(
                        `${base}/team-settings`,
                        e.target.value
                          ? { teams_deadline: new Date(e.target.value).toISOString() }
                          : { clear_teams_deadline: true }
                      ),
                    e.target.value ? 'Team deadline saved' : 'Team deadline cleared'
                  )
                }
              />
              {data.settings.teams_deadline ? (
                <button
                  type="button"
                  className="text-ink-3 hover:underline"
                  onClick={() => act(() => apiPut(`${base}/team-settings`, { clear_teams_deadline: true }), 'Team deadline cleared')}
                >
                  Clear
                </button>
              ) : null}
            </label>
            <p className="text-ink-3">
              A student opens a team and shares its join code (below) with teammates. Teams lock for students at the
              deadline (or when you untick the box); you can still move students yourself.
            </p>
            {data.settings.teams_locked && data.unassigned.length ? (
              <p className="text-bad">
                Teams are locked. Without a team:{' '}
                {data.students
                  .filter((s) => data.unassigned.includes(s.student_id))
                  .map((s) => s.name)
                  .join(', ')}
              </p>
            ) : null}
          </div>
          {data.settings.teams_locked && data.unassigned.length ? (
            <AutoAssignPanel base={base} data={data} counts={counts} reload={load} setToast={setToast} />
          ) : null}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              act(() => apiPost(`${base}/teams`, { name, project_title: title }), 'Team created').then(() => {
                setName('');
                setTitle('');
              });
            }}
          >
            <Input placeholder="Team name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input placeholder="Project title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Button type="submit" size="sm">
              Add
            </Button>
          </form>
          <div className="grid gap-1.5">
            {data.teams.map((t) => (
              <div key={t.id} className="grid gap-1 border-b border-line-soft pb-2 last:border-b-0">
                <div className="grid grid-cols-[1fr_1.4fr] gap-2">
                  <Input
                    className="h-9"
                    defaultValue={t.name}
                    onBlur={(e) => e.target.value !== t.name && act(() => apiPatch(`${base}/teams/${t.id}`, { name: e.target.value }))}
                  />
                  <Input
                    className="h-9"
                    defaultValue={t.project_title}
                    placeholder="Project title"
                    onBlur={(e) =>
                      e.target.value !== t.project_title &&
                      act(() => apiPatch(`${base}/teams/${t.id}`, { project_title: e.target.value }))
                    }
                  />
                </div>
                <div className="flex items-center gap-3 text-[12px] text-ink-3">
                  <span className="tnum">
                    {counts[t.id] ?? 0} member{(counts[t.id] ?? 0) === 1 ? '' : 's'}
                  </span>
                  <span>
                    join code{' '}
                    <button
                      className="font-mono tracking-wider text-ink-2 hover:text-forest"
                      title="Click to copy"
                      onClick={() => t.join_code && copy(t.join_code, 'Join code copied')}
                    >
                      {t.join_code ?? '—'}
                    </button>
                  </span>
                  <button
                    className="ml-auto hover:text-bad"
                    onClick={() => window.confirm(`Delete ${t.name}?`) && act(() => apiDelete(`${base}/teams/${t.id}`), 'Team deleted')}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
            {!data.teams.length ? <p className="text-[13px] text-ink-3">No teams yet.</p> : null}
          </div>
          <p className="text-[12px] leading-relaxed text-ink-3">
            Moving a student ends their old membership instead of rewriting it. Rounds already open for reviewing keep
            the team each student had when reviewing opened.
          </p>
        </Card>

        <Card className="grid content-start gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-display text-[20px]">Students</h3>
            <span className="text-[13px] text-ink-3">
              {data.students.filter((s) => !s.team_id && !s.is_test).length} without a team
            </span>
          </div>
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full border-collapse text-[14px]">
              <tbody>
                {[...data.students]
                  .sort((a, b) => Number(!!a.team_id) - Number(!!b.team_id))
                  .map((s) => (
                  <tr key={s.student_id} className="border-b border-line-soft last:border-b-0">
                    <td className="py-1.5 pr-2">
                      <BilingualName name={s.name} />
                      <div className="font-mono text-[11px] text-ink-3">{s.national_id}</div>
                    </td>
                    <td className="py-1.5 text-right">
                      <select
                        className="h-9 rounded-md border border-border bg-card px-2 text-sm"
                        value={s.team_id ?? ''}
                        onChange={(e) =>
                          act(() =>
                            apiPut(`${base}/students/${s.student_id}/team`, {
                              team_id: e.target.value ? Number(e.target.value) : null
                            })
                          )
                        }
                      >
                        <option value="">No team</option>
                        {data.teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

    </div>
  );
}

/** Each student's personal portal link (grades, team, peer review, lessons). */
function StudentLinksCard({
  base,
  courseId,
  run,
  setToast
}: {
  base: string;
  courseId: number;
  run: Run;
  setToast: (m: string) => void;
}) {
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [origin, setOrigin] = useState('');
  const load = useCallback(async () => setLinks(await apiGet<LinkRow[]>(`${base}/links`)), [base]);
  useEffect(() => {
    void load();
    try {
      setOrigin(localStorage.getItem('cg-review-link-origin') || window.location.origin);
    } catch {
      setOrigin(window.location.origin);
    }
  }, [load]);

  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    await run(fn, msg);
    await load();
  };
  const linkFor = (token: string) => `${origin.replace(/\/$/, '')}/r/${token}`;
  const copy = (text: string, msg: string) => copyText(text, msg, setToast);

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-display text-[20px]">Personal links</h3>
          <p className="max-w-2xl text-[13px] text-ink-3">
            Each student's own page: grades, team, peer reviews and lessons. The link opens it without a password, so
            share it privately (e.g. email). Anyone with the link can act as that student; regenerate a link if it leaks.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label>Link base URL</Label>
            <Input
              className="h-9 w-[280px]"
              value={origin}
              onChange={(e) => {
                setOrigin(e.target.value);
                try {
                  localStorage.setItem('cg-review-link-origin', e.target.value);
                } catch {
                  /* ignore */
                }
              }}
            />
          </div>
          <Button size="sm" variant="soft" onClick={() => act(() => apiPost(`${base}/links/generate`), 'Links generated')}>
            Generate missing links
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!links.some((l) => l.token)}
            onClick={() =>
              copy(
                ['national_id,name,team,link']
                  .concat(
                    links
                      .filter((l) => l.token)
                      .map((l) => [l.national_id, `"${l.name}"`, `"${l.team_name ?? ''}"`, linkFor(l.token!)].join(','))
                  )
                  .join('\n'),
                'All links copied as CSV'
              )
            }
          >
            Copy all (CSV)
          </Button>
        </div>
      </div>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse text-[13px]">
          <tbody>
            {links.map((l) => (
              <tr key={l.enrollment_id} className="border-b border-line-soft last:border-b-0">
                <td className="py-1.5 pr-3">
                  <BilingualName name={l.name} />
                </td>
                <td className="py-1.5 pr-3 text-ink-3">{l.team_name ?? '—'}</td>
                <td className="py-1.5 pr-3 font-mono text-[11px] text-ink-3">
                  {l.token ? `${linkFor(l.token).slice(0, 48)}…` : 'no link yet'}
                </td>
                <td className="py-1.5 text-right">
                  {l.token ? (
                    <>
                      <button className="mr-3 text-forest hover:underline" onClick={() => copy(linkFor(l.token!), 'Link copied')}>
                        Copy
                      </button>
                      <a
                        className="mr-3 text-forest hover:underline"
                        href={`/course/${courseId}/student-view?student=${l.student_id}`}
                        title="See this student's page, read-only"
                      >
                        Preview
                      </a>
                      <a className="mr-3 text-forest hover:underline" href={`/r/${l.token}`} target="_blank" rel="noreferrer">
                        Open
                      </a>
                      <button
                        className="text-ink-3 hover:text-bad"
                        onClick={() =>
                          window.confirm(`Replace ${l.name}'s link? The old link stops working.`) &&
                          act(() => apiPost(`${base}/links/${l.enrollment_id}/regenerate`), 'New link created')
                        }
                      >
                        Regenerate
                      </button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* =============== Rubrics =============== */

type RubricData = {
  id: number;
  kind: 'progress' | 'final';
  version: number;
  criteria: { key: string; label: string; description: string; weight: number; counts?: boolean; max?: number | null }[];
  scale: { value: number; label: string }[];
  prompts: { key: string; label: string; required: boolean }[];
  instructions: string;
  frozen: boolean;
  used_by_rounds: number[];
};

function RubricsTab({ base, setToast }: { base: string; setToast: (m: string) => void }) {
  const [rubrics, setRubrics] = useState<Record<string, RubricData> | null>(null);
  const [kind, setKind] = useState<'progress' | 'final'>('progress');
  const load = useCallback(async () => setRubrics(await apiGet(`${base}/rubrics`)), [base]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!rubrics) return <div className="text-ink-3">Loading…</div>;
  return (
    <div className="grid gap-3">
      <div className="hint">
        <span className="hint-icon">i</span>
        <div>
          Each round freezes the rubric version that is current when its reviewing opens, so every review in a round uses
          the same criteria and weights. Editing a frozen version saves a new version for rounds opened later.
          Students see the labels, descriptions, and instructions in Hebrew as you write them here.
        </div>
      </div>
      <div className="flex gap-2">
        {(['progress', 'final'] as const).map((k) => (
          <Button key={k} size="sm" variant={k === kind ? 'default' : 'outline'} onClick={() => setKind(k)}>
            {k === 'progress' ? 'Progress rounds' : 'Final round'} · v{rubrics[k].version}
          </Button>
        ))}
      </div>
      <RubricEditor key={`${kind}-${rubrics[kind].id}`} base={base} rubric={rubrics[kind]} onSaved={load} setToast={setToast} />
    </div>
  );
}

function RubricEditor({
  base,
  rubric,
  onSaved,
  setToast
}: {
  base: string;
  rubric: RubricData;
  onSaved: () => Promise<void>;
  setToast: (m: string) => void;
}) {
  const [draft, setDraft] = useState(rubric);

  const save = async () => {
    try {
      const saved = await apiPut<RubricData>(`${base}/rubrics/${rubric.kind}`, {
        criteria: draft.criteria,
        scale: draft.scale,
        prompts: draft.prompts,
        instructions: draft.instructions
      });
      setToast(saved.version !== rubric.version ? `Saved as version ${saved.version}` : 'Rubric saved');
      await onSaved();
    } catch (e) {
      setToast(errorMessage(e));
    }
  };

  return (
    <Card className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] text-ink-3">
          Version {rubric.version}
          {rubric.frozen ? (
            <span className="pill pill-warn ml-2">
              frozen · used by round{rubric.used_by_rounds.length > 1 ? 's' : ''} {rubric.used_by_rounds.join(', ')} — saving
              creates v{rubric.version + 1}
            </span>
          ) : (
            <span className="pill ml-2">draft</span>
          )}
        </div>
        <Button size="sm" onClick={save}>
          Save rubric
        </Button>
      </div>

      <div>
        <div className="label-eyebrow mb-2">
          Criteria · only those marked “counts” are required and make up the score (weights normalised by their sum);
          everything else, including the text prompts, is optional for students
        </div>
        <div className="grid gap-2">
          {draft.criteria.map((c, i) => (
            <div key={i} className="grid items-center gap-2 md:grid-cols-[1.2fr_2fr_90px_auto_auto_auto]" dir="auto">
              <Input
                value={c.label}
                dir="auto"
                onChange={(e) => setDraft({ ...draft, criteria: draft.criteria.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                placeholder="Label"
              />
              <Input
                value={c.description}
                dir="auto"
                onChange={(e) =>
                  setDraft({ ...draft, criteria: draft.criteria.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })
                }
                placeholder="Description"
              />
              <Input
                type="number"
                step="0.1"
                min="0.1"
                value={c.weight}
                onChange={(e) =>
                  setDraft({ ...draft, criteria: draft.criteria.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value) } : x)) })
                }
              />
              <label className="flex items-center gap-1.5 whitespace-nowrap text-[13px]">
                <input
                  type="checkbox"
                  checked={c.counts !== false}
                  onChange={(e) =>
                    setDraft({ ...draft, criteria: draft.criteria.map((x, j) => (j === i ? { ...x, counts: e.target.checked } : x)) })
                  }
                />
                counts
              </label>
              <label className="flex items-center gap-1.5 whitespace-nowrap text-[13px]" title="A number from 0 to 100 instead of the scale">
                <input
                  type="checkbox"
                  checked={c.max != null}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      criteria: draft.criteria.map((x, j) => (j === i ? { ...x, max: e.target.checked ? 100 : null } : x))
                    })
                  }
                />
                0–100
              </label>
              <Button
                size="sm"
                variant="ghost"
                disabled={draft.criteria.length <= 1}
                onClick={() => setDraft({ ...draft, criteria: draft.criteria.filter((_, j) => j !== i) })}
              >
                ✕
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="soft"
            className="justify-self-start"
            onClick={() => setDraft({ ...draft, criteria: [...draft.criteria, { key: '', label: '', description: '', weight: 1, counts: false }] })}
          >
            + Criterion
          </Button>
        </div>
      </div>

      <div>
        <div className="label-eyebrow mb-2">Scale labels</div>
        <div className="grid gap-2 sm:grid-cols-5">
          {draft.scale.map((s, i) => (
            <label key={s.value} className="flex items-center gap-2 text-[13px]">
              <span className="font-semibold tnum">{s.value}</span>
              <Input
                dir="auto"
                value={s.label}
                onChange={(e) => setDraft({ ...draft, scale: draft.scale.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
              />
            </label>
          ))}
        </div>
      </div>

      <div>
        <div className="label-eyebrow mb-2">Text prompts · always optional for students</div>
        <div className="grid gap-2">
          {draft.prompts.map((p, i) => (
            <div key={i} className="grid items-center gap-2 md:grid-cols-[1fr_auto]">
              <Input
                dir="auto"
                value={p.label}
                onChange={(e) => setDraft({ ...draft, prompts: draft.prompts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
              />
              <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, prompts: draft.prompts.filter((_, j) => j !== i) })}>
                ✕
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="soft"
            className="justify-self-start"
            onClick={() => setDraft({ ...draft, prompts: [...draft.prompts, { key: '', label: '', required: false }] })}
          >
            + Prompt
          </Button>
        </div>
      </div>

      <div>
        <div className="label-eyebrow mb-2">Instructions shown above the form</div>
        <textarea
          dir="auto"
          className="min-h-[72px] w-full rounded-md border border-border bg-card px-3 py-2 text-sm"
          value={draft.instructions}
          onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
        />
      </div>
    </Card>
  );
}

/* =============== Reviews & participation =============== */

type ParticipationRow = {
  student_id: number;
  name: string;
  national_id: string;
  team_name: string | null;
  expected: number;
  completed: number;
  exempt: number;
  excluded: number;
  items: { presentation_id: number; team_name: string; session_number: number | null; state: string; exempt_reason: string }[];
};
type ReviewRow = {
  id: number;
  presentation_id: number;
  team_name: string;
  session_number: number | null;
  reviewer_kind: 'student' | 'llm';
  reviewer_name: string | null;
  reviewer_national_id: string | null;
  reviewer_team_name: string | null;
  scores: Record<string, number>;
  weighted_total: number | null;
  responses: Record<string, string>;
  llm_rationales: Record<string, string> | null;
  excluded: boolean;
  exclusion_reason: string;
  updated_at: string | null;
};

const STATE_PILL: Record<string, string> = {
  done: 'pill pill-ok',
  missing: 'pill pill-bad',
  exempt: 'pill pill-info',
  excluded: 'pill pill-warn'
};

function ReviewsTab({ base, round, run }: { base: string; round: RoundRow; run: Run }) {
  const [participation, setParticipation] = useState<ParticipationRow[]>([]);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [filter, setFilter] = useState('');
  const load = useCallback(async () => {
    const [p, r] = await Promise.all([
      apiGet<ParticipationRow[]>(`${base}/rounds/${round.id}/participation`),
      apiGet<ReviewRow[]>(`${base}/rounds/${round.id}/reviews`)
    ]);
    setParticipation(p);
    setReviews(r);
  }, [base, round.id]);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    await run(fn, msg);
    await load();
  };

  const exempt = (s: ParticipationRow) => {
    const session = window.prompt(
      `Exempt ${s.name} — session number (leave empty for the whole round):`,
      ''
    );
    if (session === null) return;
    const reason = window.prompt('Reason (required, e.g. absence approved):', '');
    if (!reason) return;
    act(
      () =>
        apiPost(`${base}/rounds/${round.id}/exemptions`, {
          student_id: s.student_id,
          session_number: session.trim() ? Number(session) : null,
          exempt: true,
          reason
        }),
      'Exemption recorded'
    );
  };
  const unexempt = (s: ParticipationRow) =>
    act(() => apiPost(`${base}/rounds/${round.id}/exemptions`, { student_id: s.student_id, exempt: false }), 'Exemption removed');

  const toggleExclusion = (r: ReviewRow) => {
    if (r.excluded) {
      act(() => apiPost(`${base}/reviews/${r.id}/exclusion`, { excluded: false }), 'Review included again');
      return;
    }
    const reason = window.prompt('Why exclude this review from aggregation? (kept on record, never deleted)', '');
    if (!reason) return;
    act(() => apiPost(`${base}/reviews/${r.id}/exclusion`, { excluded: true, reason }), 'Review excluded');
  };

  const shownReviews = reviews.filter(
    (r) =>
      !filter ||
      `${r.team_name} ${r.reviewer_name ?? ''} ${Object.values(r.responses).join(' ')}`.toLowerCase().includes(filter.toLowerCase())
  );
  const totals = participation.reduce((a, s) => ({ e: a.e + s.expected, c: a.c + s.completed }), { e: 0, c: 0 });

  return (
    <div className="grid gap-4">
      <div className="hint hint-warm">
        <span className="hint-icon">!</span>
        <div>
          <strong className="text-ink">Reviewer identities are visible only here.</strong> Students and presenting teams
          never see who wrote a review — their pages show only aggregates and anonymised feedback, and exports replace
          reviewers with random pseudonyms. You see names to track participation and moderate content.
        </div>
      </div>

      {round.status === 'draft' || round.status === 'scheduling' ? (
        <Card className="text-[14px] text-ink-3">Review obligations are created when reviewing opens for this round.</Card>
      ) : (
        <>
          <div className="flex items-baseline justify-between">
            <h3 className="font-display text-[20px]">Participation</h3>
            <span className="text-[13px] text-ink-3">
              {totals.c}/{totals.e} required reviews done · each student’s own reviews only — a teammate’s review never
              counts for them
            </span>
          </div>
          <TableCard>
            <thead>
              <tr>
                <Th className="pl-5">Student</Th>
                <Th>Team</Th>
                <Th>Done</Th>
                <Th>Per presentation</Th>
                <Th className="pr-5 text-right">Exemption</Th>
              </tr>
            </thead>
            <tbody>
              {participation.map((s) => (
                <tr key={s.student_id} className="border-b border-line-soft last:border-b-0">
                  <Td className="pl-5">
                    <BilingualName name={s.name} />
                    <div className="font-mono text-[11px] text-ink-3">{s.national_id}</div>
                  </Td>
                  <Td className="text-ink-2">{s.team_name ?? '—'}</Td>
                  <Td className="tnum">
                    <span style={{ color: s.completed >= s.expected ? 'var(--ok)' : 'var(--bad)' }}>
                      {s.completed}/{s.expected}
                    </span>
                    {s.exempt ? <div className="text-[11px] text-ink-3">{s.exempt} exempt</div> : null}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {s.items.map((i) => (
                        <span
                          key={i.presentation_id}
                          className={STATE_PILL[i.state] ?? 'pill'}
                          title={i.exempt_reason || `S${i.session_number ?? '—'}`}
                        >
                          {i.team_name}
                        </span>
                      ))}
                    </div>
                  </Td>
                  <Td className="pr-5 text-right">
                    <button className="text-[13px] text-forest hover:underline" onClick={() => exempt(s)}>
                      Exempt…
                    </button>
                    {s.exempt ? (
                      <button className="ml-3 text-[13px] text-ink-3 hover:underline" onClick={() => unexempt(s)}>
                        Clear
                      </button>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableCard>

          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-display text-[20px]">Individual reviews</h3>
            <Input className="h-9 max-w-[280px]" placeholder="Filter by team, reviewer, text…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          <TableCard>
            <thead>
              <tr>
                <Th className="pl-5">Presenting team</Th>
                <Th>Reviewer</Th>
                <Th>Scores</Th>
                <Th>Feedback</Th>
                <Th className="pr-5 text-right">Moderation</Th>
              </tr>
            </thead>
            <tbody>
              {shownReviews.map((r) => (
                <tr key={r.id} className={`border-b border-line-soft last:border-b-0 ${r.excluded ? 'opacity-60' : ''}`}>
                  <Td className="pl-5">
                    <div className="font-semibold">{r.team_name}</div>
                    <div className="text-[11px] text-ink-3">S{r.session_number ?? '—'}</div>
                  </Td>
                  <Td>
                    {r.reviewer_kind === 'llm' ? (
                      <span className="pill pill-info">AI grader</span>
                    ) : (
                      <>
                        <BilingualName name={r.reviewer_name ?? '—'} />
                        <div className="text-[11px] text-ink-3">
                          {r.reviewer_national_id} · {r.reviewer_team_name ?? 'no team'}
                        </div>
                      </>
                    )}
                  </Td>
                  <Td className="tnum text-[12px]">
                    <div className="font-semibold">{fmt(r.weighted_total)}</div>
                    <div className="text-ink-3">{Object.values(r.scores).join(' · ')}</div>
                  </Td>
                  <Td className="max-w-[420px] text-[13px]" >
                    {Object.entries(r.responses)
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <p key={k} dir="auto" className="leading-snug">
                          {v}
                        </p>
                      ))}
                    {r.llm_rationales ? (
                      <details className="mt-1 text-[12px] text-ink-3">
                        <summary className="cursor-pointer">AI rationale</summary>
                        {Object.entries(r.llm_rationales).map(([k, v]) => (
                          <div key={k}>
                            <strong>{k}:</strong> {v}
                          </div>
                        ))}
                      </details>
                    ) : null}
                  </Td>
                  <Td className="pr-5 text-right">
                    {r.excluded ? (
                      <div className="mb-1 text-[12px] text-warn">Excluded: “{r.exclusion_reason}”</div>
                    ) : null}
                    <button className="text-[13px] text-forest hover:underline" onClick={() => toggleExclusion(r)}>
                      {r.excluded ? 'Include again' : 'Exclude…'}
                    </button>
                  </Td>
                </tr>
              ))}
              {!shownReviews.length ? (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-[13px] text-ink-3">
                    No reviews yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </TableCard>
        </>
      )}
    </div>
  );
}

/* =============== Scores & export =============== */

type ScoresData = {
  criteria: { key: string; label: string; weight: number }[];
  teams: {
    presentation_id: number;
    team_name: string;
    project_title: string;
    session_number: number | null;
    team_grade: number | null;
    student_reviews: number;
    filled_reviews: number;
    share: number | null;
    relative: number | null;
    mean_total: number | null;
    criterion_means: Record<string, number>;
    class_relative: number | null;
    llm_relative: number | null;
    instructor_grade: number | null;
  }[];
  students: {
    student_id: number;
    name: string;
    national_id: string;
    team_name: string | null;
    expected: number;
    completed: number;
    participation_rate: number | null;
    review_score: number | null;
    adjusted_review_score: number | null;
    team_share: number | null;
    raw: number | null;
    normalized: number | null;
    instructor: number | null;
    bonus: number;
    final: number | null;
    flags: string[];
  }[];
};

type GradebookTask = 'hw1' | 'hw2' | 'project_code' | 'presentation';

const GRADEBOOK_TASKS: Record<GradebookTask, string> = {
  hw1: 'HW1',
  hw2: 'HW2',
  project_code: 'Project code',
  presentation: 'Presentation'
};

const FLAG_TEXT: Record<string, string> = {
  no_reviews: 'no reviews',
  default_reviews: 'no reviews → default grades',
  imputed_review_score: 'fully exempt → class-average review score',
  no_team: 'no team',
  team_not_scored: 'team not yet scored'
};

/* The instructor's own 0–10 grade for one team; saves on Enter or on leaving the field. */
function InstructorGrade({
  team,
  grade,
  onSave
}: {
  team: string;
  grade: number | null;
  onSave: (g: number | null) => Promise<void>;
}) {
  const [text, setText] = useState(grade == null ? '' : String(grade));
  useEffect(() => setText(grade == null ? '' : String(grade)), [grade]);
  const save = async () => {
    const next = text.trim() === '' ? null : Number(text);
    if (next != null && !(next >= 0 && next <= 10)) {
      setText(grade == null ? '' : String(grade));
      return;
    }
    if (next !== grade) await onSave(next);
  };
  return (
    <Input
      aria-label={`My grade for ${team}`}
      className="h-8 w-[68px]"
      type="number"
      min="0"
      max="10"
      step="any"
      placeholder="0–10"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

function ScoresTab({
  base,
  courseId,
  round,
  run,
  setToast
}: {
  base: string;
  courseId: number;
  round: RoundRow;
  run: Run;
  setToast: (m: string) => void;
}) {
  const [scores, setScores] = useState<ScoresData | null>(null);
  const [settings, setSettings] = useState({
    target_mean: round.target_mean,
    target_std: round.target_std,
    missing_review_policy: round.missing_review_policy,
    participation_factor: round.participation_factor,
    llm_enabled: round.llm_enabled,
    llm_weight: round.llm_weight,
    instructor_weight: round.instructor_weight,
    gradebook_task: (round.gradebook_task ?? '') as GradebookTask | '',
    peer_weight: round.peer_weight
  });
  const [llmBusy, setLlmBusy] = useState(false);
  const [llmResult, setLlmResult] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => setScores(await apiGet<ScoresData>(`${base}/rounds/${round.id}/scores`)), [base, round.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    await run(() => apiPatch(`${base}/rounds/${round.id}`, settings), 'Scoring settings saved');
    await load();
  };
  const runLlm = async () => {
    const share = Math.round(round.llm_weight * 100);
    if (
      !window.confirm(
        `Run the AI grader on every presentation in this round? Its view makes up ${share}% of each team score, and it replaces any earlier AI review.`
      )
    )
      return;
    setLlmBusy(true);
    setLlmResult(null);
    try {
      const res = await apiPost<{ reviews: number; skipped: { team: string; reason: string }[] }>(
        `${base}/rounds/${round.id}/llm-review`
      );
      const skipped = res.skipped.length
        ? ` · not sent, so they keep the class score: ${res.skipped.map((s) => `${s.team} (${s.reason})`).join('; ')}`
        : '';
      setLlmResult({ ok: true, text: `AI grader reviewed ${res.reviews} presentations${skipped}` });
    } catch (err) {
      setLlmResult({ ok: false, text: `The AI grader did not finish. ${errorMessage(err)} If no reason is given, reload in 5 minutes: it may still be working.` });
    } finally {
      setLlmBusy(false);
    }
    await run(async () => undefined);
    await load();
  };
  const addBonus = async (s: ScoresData['students'][number]) => {
    const points = window.prompt(`Bonus points for ${s.name} in round ${round.number}:`, '');
    if (!points || Number.isNaN(Number(points))) return;
    const reason = window.prompt('Reason (required):', '');
    if (!reason) return;
    await run(
      () =>
        apiPost(`/api/courses/${courseId}/overrides`, {
          student_id: s.student_id,
          component: `peer_round_${round.number}_bonus`,
          delta: Number(points),
          reason
        }),
      'Bonus added (see Overrides to remove)'
    );
    await load();
  };

  const task = round.gradebook_task ? GRADEBOOK_TASKS[round.gradebook_task] : null;
  const applyToGradebook = async () => {
    const pct = Math.round(round.peer_weight * 100);
    if (!window.confirm(`Count each student's round ${round.number} final score as ${pct}% of their ${task} grade? Running it again updates those scores.`)) return;
    await run(async () => {
      const res = await apiPost<{ created: number; updated: number; removed: number }>(`${base}/rounds/${round.id}/apply-to-gradebook`);
      setToast(`Applied to gradebook: ${res.created} added, ${res.updated} updated, ${res.removed} removed`);
    });
  };
  const removeFromGradebook = async () => {
    if (!window.confirm(`Remove round ${round.number}'s scores from the gradebook? ${task ?? 'The task'} goes back to its own score.`)) return;
    await run(async () => {
      const res = await apiDelete<{ removed: number }>(`${base}/rounds/${round.id}/apply-to-gradebook`);
      setToast(`Removed ${res.removed} round scores from the gradebook`);
    });
  };

  return (
    <div className="grid gap-4">
      {!round.counts_toward_grade ? (
        <div className="hint hint-warm">
          <span className="hint-icon">!</span>
          <div>
            <strong className="text-ink">Practice round.</strong> These scores are for trying the process only and are
            never part of any grade.
          </div>
        </div>
      ) : null}
      <div className="hint">
        <span className="hint-icon">i</span>
        <div className="leading-relaxed">
          <strong className="text-ink">How a round is scored.</strong> Each review’s criterion scores are combined with the
          rubric weights. Every reviewer’s totals are normalised to sum to 1 across the teams they reviewed, so only their
          relative judgement counts. <strong className="text-ink">Team score</strong> = the team’s share of all normalised
          score (shares sum to 1; ×relative shows it against the average team). <strong className="text-ink">Review score</strong>{' '}
          = Σ team score × the student’s own normalised score for that team.{' '}
          <strong className="text-ink">Raw</strong> = review score × own team’s score, normalised to sum to 1, then rescaled
          to the target mean and SD. <strong className="text-ink">Final</strong> = normalised + bonus; where you gave the team your own grade, final = (1 −
          my share) × normalised + my share × your grade × 10, plus bonus. Once the AI grader has
          run, a team score is (1 − AI share) × the class’s view + AI share × the AI’s, so the AI also anchors every review
          score; a team is sent to it only if it can read everything the team uploaded, otherwise the team keeps the class’s view. By default,
          a team a student didn’t review counts as if they had given it their own average, which is neutral, so no grade is
          missing. <strong className="text-ink">Each team a student really reviewed earns them 10% more than a team they skipped.</strong> With
          the other two choices, a team with no valid student reviews is “not yet scored”.
        </div>
      </div>

      <Card>
        <form onSubmit={saveSettings} className="flex flex-wrap items-end gap-3">
          <div className="w-[110px]">
            <Label>Target mean</Label>
            <Input type="number" step="0.5" value={settings.target_mean} onChange={(e) => setSettings({ ...settings, target_mean: Number(e.target.value) })} />
          </div>
          <div className="w-[110px]">
            <Label>Target SD</Label>
            <Input type="number" step="0.5" value={settings.target_std} onChange={(e) => setSettings({ ...settings, target_std: Number(e.target.value) })} />
          </div>
          <div className="w-[300px] max-w-full">
            <Label>Missing reviews</Label>
            <select
              className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm"
              value={settings.missing_review_policy}
              onChange={(e) => setSettings({ ...settings, missing_review_policy: e.target.value as RoundRow['missing_review_policy'] })}
            >
              <option value="default">Give the student’s own average; +10% for each team really reviewed</option>
              <option value="missing">Treat as missing (average over reviews received)</option>
              <option value="zero">Literal share of all mass (missing = 0)</option>
            </select>
          </div>
          <label className="flex h-10 items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={settings.participation_factor}
              onChange={(e) => setSettings({ ...settings, participation_factor: e.target.checked })}
            />
            Scale review score by completion rate
          </label>
          <label className="flex h-10 items-center gap-2 text-[13px]">
            <input type="checkbox" checked={settings.llm_enabled} onChange={(e) => setSettings({ ...settings, llm_enabled: e.target.checked })} />
            AI grader
          </label>
          <div className="w-[90px]">
            <Label title="Share of each team score that comes from the AI grader; the class's reviews make up the rest">AI share</Label>
            <Input
              type="number"
              min="0"
              max="1"
              step="any"
              value={Number(settings.llm_weight.toFixed(4))}
              onChange={(e) => setSettings({ ...settings, llm_weight: Number(e.target.value) })}
            />
          </div>
          <div className="w-[90px]">
            <Label title="Share of each student's final that comes from your own grade for their team, where you gave one">My share</Label>
            <Input
              type="number"
              min="0"
              max="1"
              step="any"
              value={Number(settings.instructor_weight.toFixed(4))}
              onChange={(e) => setSettings({ ...settings, instructor_weight: Number(e.target.value) })}
            />
          </div>
          <div className="w-[160px]">
            <Label>Grades task</Label>
            <select
              className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm"
              value={settings.gradebook_task}
              onChange={(e) => setSettings({ ...settings, gradebook_task: e.target.value as GradebookTask | '' })}
            >
              <option value="">— none —</option>
              {(Object.keys(GRADEBOOK_TASKS) as GradebookTask[]).map((k) => (
                <option key={k} value={k}>
                  {GRADEBOOK_TASKS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="w-[90px]">
            <Label>Peer share</Label>
            <Input
              type="number"
              min="0"
              max="1"
              step="0.05"
              value={settings.peer_weight}
              onChange={(e) => setSettings({ ...settings, peer_weight: Number(e.target.value) })}
            />
          </div>
          <Button size="sm" type="submit" variant="soft">
            Save
          </Button>
        </form>
        {llmResult ? (
          <div role="status" className={`mt-4 text-[13px] ${llmResult.ok ? 'text-ok' : 'text-bad'}`}>
            {llmResult.text}
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line-soft pt-4">
          <Button size="sm" disabled={!round.llm_enabled || !round.rubric_version || llmBusy} onClick={runLlm}>
            {llmBusy ? 'AI grader running…' : '✦ Run AI grader for this round'}
          </Button>
          <a
            className="inline-flex items-center rounded-md border border-border bg-card px-2.5 py-1 text-[13px] text-ink hover:bg-paper-2"
            href={`${apiBase()}${base}/rounds/${round.id}/export.xlsx`}
          >
            ⬇ Export round (xlsx)
          </a>
          {round.counts_toward_grade ? (
            <>
              <Button
                size="sm"
                variant="soft"
                disabled={!round.released_at || !task}
                title={!round.released_at ? 'Release the results first' : !task ? 'Choose the task this round grades first' : undefined}
                onClick={applyToGradebook}
              >
                Apply to gradebook
              </Button>
              <Button size="sm" variant="soft" onClick={removeFromGradebook}>
                Remove from gradebook
              </Button>
            </>
          ) : null}
          <span className="self-center text-[12px] text-ink-3">
            Sheets: team scores, student scores, participation, and reviews with reviewers pseudonymised.
          </span>
        </div>
      </Card>

      {!scores ? (
        <div className="text-ink-3">Loading…</div>
      ) : (
        <>
          <h3 className="font-display text-[20px]">Team scores</h3>
          <TableCard>
            <thead>
              <tr>
                <Th className="pl-5">Team</Th>
                <Th className="text-right">
                  <span title="Out of 100: the average of the team members’ final grades. Members can differ a little, because each one’s reviewing counts too.">
                    Team grade
                  </span>
                </Th>
                <Th>
                  <span title="Your own grade for the team, 0–10. Leave it empty to leave your view out.">My grade</span>
                </Th>
                <Th>Session</Th>
                <Th className="text-right">
                  <span title="Student reviews that count. Where a student had to review the team and didn’t, their own average is counted instead.">
                    Reviews counted
                  </span>
                </Th>
                <Th className="text-right">Team score</Th>
                <Th className="text-right">× avg</Th>
                <Th className="text-right">
                  <span title="The class's view alone, × the average team">Class</span>
                </Th>
                <Th className="text-right">
                  <span title="The AI grader's view alone, × the average team it reviewed">AI</span>
                </Th>
                <Th className="text-right">Mean total</Th>
                {scores.criteria.map((c) => (
                  <Th key={c.key} className="text-right">
                    <span title={c.label}>{c.key}</span>
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {scores.teams.map((t) => (
                <tr key={t.presentation_id} className="border-b border-line-soft last:border-b-0">
                  <Td className="pl-5">
                    <div className="min-w-[140px] font-semibold">{t.team_name}</div>
                    <div className="text-[12px] text-ink-3">{t.project_title}</div>
                  </Td>
                  <Td className="tnum text-right font-display text-[17px]">{fmt(t.team_grade, 1)}</Td>
                  <Td>
                    <InstructorGrade
                      team={t.team_name}
                      grade={t.instructor_grade}
                      onSave={async (g) => {
                        await run(
                          () =>
                            apiPatch(
                              `${base}/presentations/${t.presentation_id}`,
                              g == null ? { clear_instructor_grade: true } : { instructor_grade: g }
                            ),
                          g == null ? `Your grade for ${t.team_name} removed` : `${t.team_name}: ${g}/10 saved`
                        );
                        await load();
                      }}
                    />
                  </Td>
                  <Td>S{t.session_number ?? '—'}</Td>
                  <Td className="tnum text-right">
                    {t.student_reviews + t.filled_reviews}
                    {t.filled_reviews ? (
                      <div className="whitespace-nowrap text-[11px] text-ink-3">
                        {t.student_reviews} sent + {t.filled_reviews} filled in
                      </div>
                    ) : null}
                  </Td>
                  <Td className="tnum text-right font-semibold">
                    {t.share == null ? <span className="pill">not yet scored</span> : pct(t.share)}
                  </Td>
                  <Td className="tnum text-right">{fmt(t.relative)}</Td>
                  <Td className="tnum text-right text-ink-3">{fmt(t.class_relative)}</Td>
                  <Td className="tnum text-right text-ink-3">{fmt(t.llm_relative)}</Td>
                  <Td className="tnum text-right">{fmt(t.mean_total)}</Td>
                  {scores.criteria.map((c) => (
                    <Td key={c.key} className="tnum text-right">
                      {fmt(t.criterion_means[c.key])}
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </TableCard>

          <h3 className="font-display text-[20px]">Student scores</h3>
          <TableCard>
            <thead>
              <tr>
                <Th className="pl-5">Student</Th>
                <Th>Team</Th>
                <Th className="text-right">Done</Th>
                <Th className="text-right">Review score</Th>
                <Th className="text-right">Team score</Th>
                <Th className="text-right">Raw</Th>
                <Th className="text-right">Normalised</Th>
                <Th className="text-right">
                  <span title="Your grade for the student's team, on 0–100">Mine</span>
                </Th>
                <Th className="text-right">Bonus</Th>
                <Th className="pr-5 text-right">Final</Th>
              </tr>
            </thead>
            <tbody>
              {scores.students.map((s) => (
                <tr key={s.student_id} className="border-b border-line-soft last:border-b-0">
                  <Td className="pl-5">
                    <BilingualName name={s.name} />
                    <div className="font-mono text-[11px] text-ink-3">{s.national_id}</div>
                    {s.flags.length ? (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {s.flags.map((f) => (
                          <span key={f} className="pill pill-warn">
                            {FLAG_TEXT[f] ?? f}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </Td>
                  <Td className="text-ink-2">{s.team_name ?? '—'}</Td>
                  <Td className="tnum text-right">
                    {s.completed}/{s.expected}
                  </Td>
                  <Td className="tnum text-right" >
                    {fmt(s.adjusted_review_score, 4)}
                    {s.participation_rate != null && s.participation_rate < 1 ? (
                      <div className="text-[11px] text-ink-3">×{s.participation_rate.toFixed(2)} completion</div>
                    ) : null}
                  </Td>
                  <Td className="tnum text-right">{pct(s.team_share)}</Td>
                  <Td className="tnum text-right">{fmt(s.raw, 4)}</Td>
                  <Td className="tnum text-right">{fmt(s.normalized, 1)}</Td>
                  <Td className="tnum text-right text-ink-3">{fmt(s.instructor, 0)}</Td>
                  <Td className="tnum text-right">
                    {s.bonus ? `+${s.bonus}` : ''}
                    <button className="ml-1.5 text-[12px] text-forest hover:underline" onClick={() => addBonus(s)}>
                      + bonus
                    </button>
                  </Td>
                  <Td className="tnum pr-5 text-right font-display text-[17px]">{fmt(s.final, 1)}</Td>
                </tr>
              ))}
            </tbody>
          </TableCard>
          <p className="text-[12px] text-ink-3">
            This round’s final score is reported on its own here and in the export. <strong>Apply to gradebook</strong>{' '}
            (after release) counts it as the peer share of the task the round grades:{' '}
            task = (1 − share) × the task’s own score + share × peer score, plus any override on that task. Several rounds on
            one task are averaged. Scores are stored as overrides with component <code>peer_round_{round.number}</code>;
            bonus points with <code>peer_round_{round.number}_bonus</code>.
          </p>
        </>
      )}
    </div>
  );
}
