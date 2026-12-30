'use client';

import { useCallback, useEffect, useState } from 'react';

import { ReviewForm, loadDraft, saveDraft, type Draft, type MyReview, type Rubric } from '@/components/student-view';
import { Button } from '@/components/ui/button';
import { apiDelete, apiGet, apiPut, errorMessage } from '@/lib/api';

type Row = {
  id: number;
  team_name: string;
  project_title: string;
  session_number: number | null;
  held_on: string | null;
  is_today: boolean;
  demo_url: string;
  video_urls: string[];
  repo_url: string;
  grade: number | null;
  review: (MyReview & { grade: number }) | null;
};
type Data = { rubric: Rubric | null; instructor_weight: number; presentations: Row[] };

// Unsent input is kept on this device, like a student's.
const DRAFTS = 'instructor';

function when(p: Row): string {
  if (p.is_today) return 'Today';
  if (p.held_on) return new Date(`${p.held_on}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return p.session_number == null ? 'No day yet' : `Session ${p.session_number}`;
}

/* The students' review form, filled in by the instructor: one card per team,
 * today's teams first. Its final score becomes "My grade" for the team. */
export function MyReviewsTab({
  base,
  round,
  setToast
}: {
  base: string;
  round: { id: number };
  setToast: (m: string) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(async () => {
    const d = await apiGet<Data>(`${base}/rounds/${round.id}/my-reviews`);
    const kept: Record<number, Draft> = {};
    for (const p of d.presentations) {
      const draft = loadDraft(DRAFTS, p.id);
      if (draft) kept[p.id] = draft;
    }
    setDrafts(kept);
    setData(d);
    setOpen(d.presentations.find((p) => p.is_today && !p.review)?.id ?? null);
  }, [base, round.id]);

  useEffect(() => {
    void load().catch((e) => setToast(errorMessage(e)));
  }, [load, setToast]);

  if (!data) return <div className="text-ink-3">Loading…</div>;
  if (!data.rubric) {
    return <p className="text-[14px] text-ink-2">The form appears here once reviewing is open for this round.</p>;
  }
  const rubric = data.rubric;
  const setDraft = (id: number, d: Draft | null) => {
    saveDraft(DRAFTS, id, d);
    setDrafts((prev) => {
      const next = { ...prev };
      if (d) next[id] = d;
      else delete next[id];
      return next;
    });
  };
  const rows = [...data.presentations].sort(
    (a, b) => Number(b.is_today) - Number(a.is_today) || (a.session_number ?? 99) - (b.session_number ?? 99) || a.id - b.id
  );

  return (
    <div className="grid max-w-2xl gap-3">
      <p className="text-[14px] leading-relaxed text-ink-2">
        The same form the students fill in. Your final score becomes your grade for the team, which is{' '}
        {Math.round(data.instructor_weight * 100)}% of its students&apos; round grade. Only you can see your scores and
        comments.
      </p>
      {rows.map((p) => {
        const links = [
          ...(p.demo_url ? [{ href: p.demo_url, label: 'Site' }] : []),
          ...p.video_urls.map((href, i) => ({ href, label: p.video_urls.length > 1 ? `Video ${i + 1}` : 'Video' })),
          ...(p.repo_url ? [{ href: p.repo_url, label: 'Code' }] : [])
        ];
        const expanded = open === p.id;
        return (
          <article key={p.id} data-testid={`my-review-${p.id}`} className="rounded-lg border border-border bg-card shadow-soft">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? null : p.id)}
              className="flex w-full items-start justify-between gap-3 p-4 text-left"
            >
              <span className="min-w-0">
                <span className="block text-[16px] font-semibold">
                  <bdi>{p.team_name}</bdi>
                </span>
                <span className="block text-[13px] text-ink-3">
                  {when(p)}
                  {p.project_title ? (
                    <>
                      {' · '}
                      <bdi>{p.project_title}</bdi>
                    </>
                  ) : null}
                </span>
              </span>
              <span className="flex shrink-0 gap-1.5">
                {drafts[p.id] ? <span className="pill pill-warn">not sent</span> : null}
                <span className={p.grade == null ? 'pill' : 'pill pill-forest'}>
                  {p.grade == null ? 'no grade' : `${Number(p.grade.toFixed(2))}/10`}
                </span>
              </span>
            </button>
            {links.length ? (
              <div className="-mt-1 flex flex-wrap gap-3 px-4 pb-3 text-[13px]">
                {links.map((l) => (
                  <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className="text-forest hover:underline">
                    {l.label} ↗
                  </a>
                ))}
              </div>
            ) : null}
            {expanded ? (
              <>
                {p.grade != null && p.grade !== p.review?.grade ? (
                  <p className="px-4 pb-3 text-[13px] text-ink-2">
                    The grade in use, {Number(p.grade.toFixed(2))}/10, was typed on the Scores tab. Sending this form
                    replaces it.
                  </p>
                ) : null}
                <div dir="rtl" lang="he">
                  <ReviewForm
                    p={{ accepting: true, my_review: p.review }}
                    rubric={rubric}
                    draft={drafts[p.id] ?? null}
                    setDraft={(d) => setDraft(p.id, d)}
                    save={async (review) => {
                      let next: Data;
                      try {
                        next = await apiPut<Data>(`${base}/presentations/${p.id}/my-review`, review);
                      } catch (e) {
                        throw new Error(errorMessage(e));
                      }
                      setDraft(p.id, null);
                      setData(next);
                      setOpen(null);
                      setToast(`Your review of ${p.team_name} is saved`);
                    }}
                  />
                </div>
                {p.review ? (
                  <div className="px-4 pb-4">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        if (!window.confirm(`Delete your review and grade of ${p.team_name}?`)) return;
                        try {
                          setData(await apiDelete<Data>(`${base}/presentations/${p.id}/my-review`));
                          setDraft(p.id, null);
                        } catch (e) {
                          setToast(errorMessage(e));
                        }
                      }}
                    >
                      Delete my review
                    </Button>
                  </div>
                ) : null}
              </>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
