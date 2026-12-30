# ARCS.md — what's in flight, at arc level

<!-- GENERATED FILE — DO NOT EDIT BY HAND. Regenerate with `roadmap sync`. Edit roadmap/arcs/*.yaml instead. -->

The narrative layer above `roadmap/ROADMAP.md`: *why* each theme is still open. Work items live in the roadmap graph and are listed per arc below; the prose here is the arc's own, and is the one place a multi-PR theme gets explained rather than enumerated. For when this was last regenerated ask git — `git log -1 --format=%cI -- ARCS.md` — because nothing here derives from the clock or from a graph-wide total, so two branches editing different arcs merge cleanly.

## Legend

| State | Meaning |
|---|---|
| 🟠 open | Open tail — unfinished items, or a stated unresolved decision. |
| 🔵 blocked | Nothing startable — every unfinished item is blocked, or the blocker is outside the graph and was declared. |
| 🟡 dark | Code merged, flag off **in prod env**. Declared, never derived. |
| 🟢 closed | Tail is empty and somebody said so. Declared, never derived. |

`dark`, `closed` and `blocked` may be **declared** by a human with dated evidence, because each is about something the items cannot show: an environment flag, a closure whose finished items `prune` has deleted, or a blocker outside the graph entirely. `blocked` is *also* derived when every unfinished item is itself blocked. `open` is never declared — it is the fallback every check fires on, so stating it would only silence them.

## Items with no arc

Startable and legitimate — an item does not need an arc. Listed so the narrative layer's coverage gap is visible rather than implied.

- `ai-grader-is-a-third-of-each-team-score` — The AI peer grader is one vote among ~36, so it can't anchor grades to a real review
- `ai-grader-reads-code-and-sites` — The AI grader judges only what a team wrote about its product, never the product
- `assignments-need-custom-rubrics` — Assignments are graded on one fixed rubric instead of rubrics that fit the task
- `autograder-needs-a-proper-redesign` — The notebook autograder needs a proper redesign, once there is enough graded data
- `class-insights-update-live` — Class insights only refresh by hand or on an opt-in 30-second timer
- `colab-block-collapse` — A Colab lesson block shows only its step line and one open action; the how-to and alternatives fold into "עזרה וחלופות"
- `course-42052-whole-syllabus` — The 42052 course exists only as one guided lesson; the other 12 sessions, the schedule and readiness are missing, and lesson 2's answer keys sit in a public repository
- `courses-and-submissions-cannot-be-deleted` — Courses, assignments and submissions can't be deleted or archived
- `e2e-lost-session-flake` — The lesson e2e "lost session keeps the draft" fails at page.reload with net::ERR_ABORTED, racing the login page's own ?next= redirect
- `exit-check-no-chatbot` — Every lesson's exit check ends by sending students to a chatbot to challenge their explanation, a chatbot task with no reason
- `exit-checks-concrete` — Every lesson's exit check asks the same generic "explain what you tried, saw and still don't know", and students don't know what it wants
- `feedback-everywhere` — Nobody can report a problem with the site from the page they hit it on
- `frontend-has-no-tests` — The frontend has no tests; CI only type-checks it
- `hebrew-report-pdfs-cannot-be-downloaded` — Hebrew student report PDFs are queued but can never be retrieved from the hosted site
- `instructor-course-page-is-organized-as-fake-steps` — The instructor course page is eight numbered "steps" that aren't steps, with student tools in three places
- `instructor-grades-peer-rounds` — Peer rounds have no place for the instructor's grade, and a skipped review sinks the student who skipped it
- `instructor-pages-are-walls-of-text` — Instructor and student pages are walls of text, with no sign of what needs attention
- `lesson-10-ethics-security` — Lesson 10 (security, privacy, ethics and costs) is only a four-step seed about product safety, with no ethics or bias content and nothing to run
- `lesson-3-how-language-models-work` — Lesson 3 (how language models work) is only a three-step seed, with no runnable demo, no chatbot exercises and no notebook, and it is the next class session
- `lesson-3-part-b-deeper` — Lesson 3 teaches tokens, prediction and grounding but not neural networks, embeddings or transformers, and none of it is hands-on in the browser
- `lesson-3-restructure-two-parts` — Session 3 sends students to a chatbot to learn instead of teaching on the page, uses weights and parameters before neural networks are taught, and frames its second half as optional
- `lesson-3-review-fixes` — Lessons 3 and 3-deeper state a few things that are not true (majority probability, chatbot sizes, one repeating layer, why the embedding model pairs translations)
- `lesson-4-coding-agent` — Lesson 4 (coding agent, from plan to run and check) is only a three-step seed, with no hands-on tool steps, no starter project and no runnable check
- `lesson-4-harness-and-fixes` — Lesson 4 never explains how a coding agent works inside (turn, harness, tool requests, permissions), and its review found six blocking text errors in Antigravity facts and concept order
- `lesson-4-polish` — Lesson 4's turn stepper drops keyboard focus, its "walked the turn" mark can be ticked early, the loop step asks for several required actions, and padded wrong options still signal by length
- `lesson-4-stepper-prompt-shown` — Lesson 4's turn stepper answers to instructions the student was never shown, and names AGENTS.md before the lesson teaches it
- `lesson-5-product-definition` — Lesson 5 (defining a small business product) is only a four-step seed, with no team activity, no spec template and no architecture practice
- `lesson-6-skeleton` — Lesson 6 (building a skeleton that works end to end) is only a four-step seed, with no agent scaffolding, no GitHub team routine and no README a stranger can run
- `lesson-7-ai-api` — Lesson 7 (connecting an AI capability to the product) is only a four-step seed, with no real API call, no key handling, no output checks and no failure scenario
- `lesson-8-data-validation` — Lesson 8 (saving data, checking input) is only a three-step seed with nothing to run
- `lesson-complete-celebration` — Finishing a lesson gets a short celebration and a clear way back to the lessons and the course page
- `lesson-title-sync-on-install` — Re-importing a lesson fixture never updates the lesson's title, so live course 3 still shows the old titles
- `lessons-9-11-13` — Lessons 9, 11, 12 and 13 are only three-step seeds with nothing to use in class
- `lessons-one-page-per-lesson` — The instructor's Lessons section stacks every lesson's full card, the course plan's readiness table and the answer keys on one page
- `no-button-to-recheck-site-links` — Add a "re-check all links" button for a round
- `notebooks-per-step` — Each lesson-3 part sends every Colab step to one long notebook, and a Colab step has no one-click link to its notebook
- `onboarding-guide-has-todo-sections` — ONBOARDING.md still has _TODO_ under Team Tips and Get Started
- `peer-round-scores-never-reach-the-gradebook` — Peer-review round scores have to be copied into the gradebook by hand
- `presentation-video-links` — The final needs places for a video, slides, the site and the GitHub repository, editable until scores are final
- `project-bonus-has-no-editor` — The per-student project bonus can't be edited directly
- `readme-describes-a-localhost-only-app` — README still says "no login, localhost-only" and leaves out recent features
- `retire-bonus-points-phase-2-drop-column` — enrollments.bonus_points is zeroed but still in the schema
- `reviews-land-in-an-open-practice-round` — Students' reviews land in a practice round left open, and a round without sessions can't be opened
- `roster-cannot-be-edited-per-student` — Add, remove, withdraw or fix a single student without re-importing the roster
- `roster-reimport-email-conflicts-are-not-shown` — Roster re-import reports email conflicts that the UI never shows
- `student-portal-is-one-long-scroll` — The student portal is one long scroll with no navigation
- `students-cannot-see-their-own-grades` — Students cannot see their own grades, feedback or attendance status
- `students-need-an-assignment-page` — Students have no page for an assignment
- `suggest-rubrics-per-assignment-from-clusters` — Suggest a rubric for a new assignment from clusters of past rubrics
- `team-formation-closes-at-a-deadline` — Let students form their own teams until a deadline, then lock teams automatically
- `unreleasing-a-peer-round-keeps-its-gradebook-scores` — Un-releasing a peer round leaves its applied scores in the gradebook
- `unteamed-students-need-instructor-approved-auto-assign` — After teams lock, propose teams for unteamed students and apply them only on the instructor's approval
