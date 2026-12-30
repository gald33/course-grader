# course-grader

`course-grader` is a multi-course grading system for an applied AI course. It runs on the instructor's machine
(SQLite, local files, open instructor routes) or hosted on Vercel + Supabase with an instructor token and student
logins; see [Security and scope](#security-and-scope).

- Backend: FastAPI + SQLAlchemy + Alembic
- Worker: database-backed job queue (`python -m app.tasks.worker`)
- Frontend: Next.js + TypeScript + shadcn-style UI components
- Persistence: SQLite (`./data/db.sqlite3`) locally, Postgres (Supabase) when hosted
- Artifacts/exports/secrets: `./data` locally, a private Supabase Storage bucket when hosted

## Features

- Multi-course management (`code`, `name`, `year`, `semester`)
- Roster XLSX import (`תעודת זהות`, `שם`, attendance extraction/computation)
- Assignment ZIP ingestion with robust filename parser:
  - `ID_<id1>+ID_<id2>+..._WorkCode_<n>.<ext>`
  - `OriginalityReturn_<score>.PDF`
- Group submissions (up to 5) with student membership mapping
- Colab URL paste table and immediate snapshot fetch queue
  - Public fetch attempts
  - Private notebooks via Google OAuth + Drive readonly scope
- Notebook run queue/history (snapshot/latest), pin run for grading
- Notebook execution with:
  - sequential run
  - continue-on-error (`allow_errors=True`)
  - hard total timeout (default 15 minutes)
  - run ratio and penalty multiplier (`run_ratio ** 1.5`)
  - executed notebook + HTML + logs artifacts
- Rubrics (0-5 dimensions) + dimension curves (monotonic piecewise 0..5 -> 0..5)
- Custom rubrics per assignment (HW2, PROJECT): ordered criteria with max points and optional levels, each scored by
  the LLM from the executed notebook (and report) with the code metrics as evidence; instructor overrides win and
  survive re-runs. Assignments without one keep the fixed dimensions
- Calibration action to target `FinalBase ~ 83` using tunable dimensions only
- Attendance threshold model + helper action `Set threshold so <=25% fail`
- Per-student override deltas per component (reason required)
- Presentation XLSX import (initial/final sheets, group blocks, Hebrew criteria mapping, bonus import)
- Report/code consistency heuristic summary
- Gradebook per course + CSV export
- Peer review of team presentations (see below): schedule & slot selection, individual anonymous student reviews from a mobile Hebrew page, versioned rubrics, an AI grader that makes up a third of each team score, moderation, per-round normalised scores, XLSX export
  - Student-formed teams (join codes), with an instructor lock and maximum team size
  - Practice rounds that never count toward a grade
  - One counted score per review (default: a final score 0–100); other criteria are optional remarks
  - Rounds that require a working site link, checked when the team saves it
  - Test students (an instructor-owned student account that never counts) and read-only "View as student"
- Student accounts: email + password login (Supabase Auth), first password = national ID
- Student PDF report export in Hebrew: one zip of PDFs per export, stored through the storage backend
  (`./data/artifacts/exports/<course_code>_<year>_<semester>/student_reports_<timestamp>.zip` locally, the private bucket
  when hosted) and downloaded from the gradebook

## Repository layout

- `docker-compose.yml`
- `backend/`
- `frontend/`
- `data/`
- `Makefile`

## Prerequisites (macOS + Docker Desktop)

1. Install Docker Desktop.
2. Ensure Docker daemon is running.
3. Open this repo in terminal.

## Quick start (automatic)

```bash
# from repo root
make start
```

What `make start` does automatically:

- Creates required `./data` folders
- Creates a template `./data/secrets/google_client.json` if missing
- Starts Docker Desktop (if not already running)
- Waits for Docker daemon readiness
- Runs `docker compose up -d --build`
- Waits for backend health endpoint
- Prints service URLs

Services:

- Frontend: [http://localhost:3000](http://localhost:3000)
- Backend API: [http://localhost:8000](http://localhost:8000)

The backend container runs Alembic migrations automatically on startup.

Useful commands:

```bash
make status   # container status + backend health
make logs     # stream logs
make open     # open frontend and backend docs in browser (macOS)
make down     # stop everything
make restart  # down + up
```

## Google OAuth setup (for private Colab notebooks)

1. In Google Cloud Console, create OAuth client credentials for an Installed/Desktop app.
2. Save client JSON to:
   - `./data/secrets/google_client.json`
3. Start OAuth flow from API:
   - `GET /api/oauth/google/start`
4. Open returned URL in browser, grant readonly Drive access.
5. Callback endpoint stores token at:
   - `./data/secrets/google_token.json`

Notes:

- Scope: `https://www.googleapis.com/auth/drive.readonly`
- Redirect URI used by backend: `http://localhost:8000/api/oauth/google/callback`

## Main workflow

The course page's sidebar groups its pages by job, and each page has its own URL (`/course/<id>?section=<key>`):

- **Students** — `students` (roster upload, add/edit/withdraw a student, sign-in accounts, personal links) and
  `teams`.
- **Teaching** — `lessons` and `peer` (peer review).
- **Grading** — `queue` (assignment ZIP import and the submissions), `rubrics` (custom per-assignment rubrics),
  `curve`, `overrides`, `gradebook` (release, presentation scores import, exports).
- `settings` at the bottom, with **View as student**.

The bare course URL opens the grading queue, or Students while the course has no roster yet.

Course setup and grading:

1. Create course on home page.
2. **Students**: upload roster XLSX (Yedion exports work). Emails from the roster become student logins.
3. **Grading queue → Import ZIP**: upload an assignment ZIP (set assignment type + workcode).
4. Paste Colab URL in course submissions table.
5. Queue notebook run (`snapshot` or `fetch latest + run`). On the hosted app the queued job waits for
   `make worker-hosted`.
6. Open review page per submission:
   - notebook HTML + PDF split view
   - rubric sliders
   - run history + pin
   - notes and student feedback
7. Import presentations XLSX (**Gradebook → Presentation scores**).
8. Review gradebook and export CSV.
9. Queue the student Hebrew PDF reports (**Queue Hebrew PDFs** in the gradebook); when the job finishes, download
   the zip from the link that appears. Hosted, the job waits for `make worker-hosted`.

Peer review this semester (course page → **Peer review**; details in [Peer review](#peer-review)):

1. **Students → Student accounts**: create the student accounts (first password = ID number) and, if you want
   to see the site as a student, a test student.
2. **Teams**: leave "Students can create, join and leave teams themselves" on and set the max team
   size; students open a team and share its join code. Move stragglers by hand, then lock teams once final.
3. Optionally **+ Add practice round** so students try the review form on an ungraded round.
4. Create the default schedule, open date selection, random-assign the rest, open reviewing and each session.
5. Use **View as student** / **Preview** to check what a student sees.
6. Close the round, check participation and exclusions, run the AI grader if wanted, then release results and
   export the XLSX.

## Scoring model

Final:

```text
Final = 0.10*HW1 + 0.10*HW2 + 0.70*ProjectWithBonus + 0.10*Attendance
ProjectWithBonus = ProjectBase + BonusPoints
ProjectBase = 0.50*ProjectCode + 0.20*ProjectReport + 0.10*InitialTalk + 0.20*FinalTalk
```

- HW1: binary completion (100/0)
- HW1, HW2, ProjectCode and the presentation score can take a share from applied peer-review rounds (see Peer review)
- Attendance: threshold pass/fail; exemptions force 100
- Bonus: per-student points added to project after rubric + curve adjustments — the sum of the student's `bonus` overrides (also written by the presentation import)
- Notebook-based components (`HW2`, `ProjectCode`) multiplied by penalty (`run_ratio ** 1.5`)

## Peer review

Teams present once per review round; every student individually reviews the other teams presenting in the round.
Default structure (created by **Peer review → Create default schedule**): 13 sessions, four progress rounds
(sessions 2–3, 4–5, 6–7, 8–9), sessions 10–11 free for postponed presentations, and the final round (12–13),
four teams per session. All of it is editable.

Instructor workflow (course page → **Peer review**):

1. **Students** and **Teams** (their own pages in the course sidebar, since lessons and grades use them too) —
   student accounts (and a test student) and personal links (`/r/<token>`) on Students; teams on Teams.
   Students can form their own teams: a student without a team opens one (it gets a 6-character join code to share)
   or joins one by code, and can leave; an empty team with no review history is removed. The instructor sets the
   maximum team size, can lock team changes, sees each team's join code and how many students have no team, and can
   still move any student. Hosted, students reach their page by logging in; locally, share the links privately.
2. **Schedule & windows** — open date selection (teams volunteer for a session until the deadline), random-assign the rest,
   move / postpone / swap presentations (a presentation keeps its round and reviews when moved), open reviewing (freezes the
   rubric and snapshots team membership), open each session for reviews (or **All presentations** at once, the only
   switch for presentations without a session), close the round, release results. The page warns while a practice round
   is still open beside a graded one, and while a graded round is open for reviewing but no presentation accepts reviews.
3. **Rubrics** — criteria, descriptions, weights, scale labels, text prompts (required or not) and instructions, separately for
   progress and final rounds. A round pins the version current when its reviewing opened; later edits create a new version.
   **+ Add practice round** creates an ungraded round: every presentation accepts reviews while it is open, team
   changes are kept in sync, and its exports are suffixed `_practice_not_graded`.
4. **Reviews & participation** — per-student completion, exemptions (with reason), every review with reviewer identity, and
   exclusion of inappropriate reviews (reason kept, original never deleted).
5. **Scores & export** — scoring settings, AI grader, team and student scores, bonus, XLSX export.

Each rubric criterion has a "counts" flag; only counted criteria enter the score. The default rubric counts a single
final score from 0 to 100 (a criterion with a "max" takes any number from 0 to max); the 1–5 criteria and text prompts
are optional remarks. Released results show students only the normalised team result and averages of the remarks,
never a raw average of the counted score.

A round can require a working site link (`link_required`, set with `PATCH /api/courses/{course_id}/peer/rounds/{round_id}`;
there is no toggle for it in the UI yet). When a team saves its link the server checks that it loads as an HTML page from a
public address and flags links to code, chats or files; reviewers get an "open the site" button with the result, and
the team sees a banner until the link works. The round's schedule view shows each team's link status, and
**Re-check all links** there
(`POST /api/courses/{course_id}/peer/rounds/{round_id}/check-links`) re-checks every link in the round.

**Test students and "View as student".** The accounts card can create a test student (an email of your own, e.g. a
`+alias`; random first password, changed at first login). It signs in and reviews like any student but is left out of
round scores and normalisation, the anonymised export, the grade sheet, attendance stats and the student count.
**View as student** (course sidebar, and the Peer review tab bar) and **Preview** (per student under Students →
Personal links) open any student's page read-only.

A team's materials are its site link, up to five links to a video of the presentation (YouTube, Drive, ...), slides (PDF) and
a description, and on the final its GitHub repository too. Students who review the team get buttons for the site, the
videos and the code. The repository is checked when it is saved, and the team is told if GitHub says it is private; videos
are not opened or checked. On the final a team can change all of this until the results are released, even after
reviewing closes; on any other round, until the round closes. The links are kept with the team's files (`artifacts`, kind
`presentation_links`).

Students open their link on a phone: today's presentations first, a 1–5 form per team with the two text prompts, their own
normalised shares updating live, drafts kept on the device until submitted, editing until the review window closes, slot
selection, team materials, and — after release — their team's aggregate scores and anonymised feedback.

**Anonymity.** Reviewer identity is stored for participation tracking and moderation and is shown only in the instructor
Reviews tab. Student API responses and released feedback never include reviewer ids, names, or timestamps, and exports
replace reviewers with random pseudonyms.

**Scoring (one assignment grade per round).**

```text
total[r,p]   = Σ_c w_c · score_c / Σ_c w_c   over counted c  (review r of presentation p)
n[r,p]       = total[r,p] / Σ_q total[r,q]                  (each reviewer's scores sum to 1 over the round)
Class[p]     = share of all students' normalised score given to p
TeamScore[p] = (1 − a)·Class[p] + a·AI[p]                   (a = AI share, default 1/3; Σ_p TeamScore = 1)
Review[s]    = Σ_p TeamScore[p] · n[s,p]                    (× completion rate of required reviews, optional)
Raw[s]       = Review[s] · TeamScore[team(s)], normalised so Σ_s Raw = 1
Normalised   = rescaled to the round's target mean (80) and SD (10), clamped to 0–100
Final        = (1 − v)·Normalised + v·10·Mine + bonus       (v = my share, default 1/3; Normalised + bonus where Mine is empty)
```

The AI grader reviews every team in one call per round, from the team's description and slides, the source code of its
GitHub repository, and a test run of its live site, with the frozen rubric (needs `ANTHROPIC_API_KEY`). `AI[p]` is its own normalised score for the team, and the round's **AI share**
`a` (Scores & export; default 1/3, `llm_weight` on `PATCH /rounds/{round_id}`) is how much of each team score it makes up;
the class's reviews make up the rest. Because a review score is measured against the team scores, the AI anchors review
scores too: a student whose ranking agrees with it gains. The AI judges a team only on everything it submitted: a team with nothing to read, or with something that can't be
read (slides over 10 MB or not fitting in the API's 32 MB request with the other teams' decks, a private repository), is not sent to it and keeps its class score; if the AI reviewed only some teams, its scores are rescaled to the class's share of
those teams, so the others keep theirs. The team table shows the class's and the AI's view side by side (× the average
team), and AI share 0 takes the AI out of the scores.

`Mine` is the instructor's own grade for the team in that round, 0–10, typed into the team table on **Scores & export**
(`instructor_grade` on `PATCH /presentations/{presentation_id}`; `clear_instructor_grade` removes it). It is absolute: it
is never compared across teams, so giving every team 10 raises every final. **My share** `v` is a per-round setting
(`instructor_weight`). Bonus is the override component `peer_round_<n>_bonus`.

**What the AI grader reads.** Code (`services/repo_reader.py`): the public repository's main source files, up to a fixed size
per team. Nothing is run or written to disk; values that look like keys or passwords are hidden and pointed out, and `.env`
files are named but not read. Site: the API can't open a browser, so someone runs the test from a computer and uploads it:

```bash
cd frontend && INSTRUCTOR_TOKEN=... node scripts/site-test.mjs --api https://course-grader-api.vercel.app --course <id> --round <id> --upload
```

It opens every team's site in a real browser, sends its form, tries its controls and looks at it on a phone, the same steps
for each. It never presses anything that looks like deleting, paying or signing out. Its browser can only
reach the public internet (`scripts/guarded-proxy.mjs`), so a team's page cannot read from the computer it runs on or its
network, and a site that stops answering is given up after three minutes. Without `--upload` it only saves the
reports, to read first. Only the instructor and the AI see them, and a test stops counting once the team changes its link.

**Missing reviews.** By default a review a student owed but did not write counts as one at that student's own average (the
same grade for every team, if they wrote none). That is neutral: it neither lifts nor lowers the team against the others,
and no grade is missing. Really reviewing still pays: each team a student did review adds 10% more to their own review
score than one filled in for them (`REVIEW_BONUS`). A round can instead treat it as missing (a team's class score averages only the reviews it
actually received) or as zero ("literal share"). Default reviews never count as completed, so **Scale review score by
completion rate** (off by default) still lowers students who did not review. Presentations with no valid student reviews are "not yet
scored": the AI anchors the class's view but never replaces it.
Round scores reach the gradebook only when applied. Each graded round names the gradebook task it grades (HW1, HW2,
project code or presentation) and a peer share `w` (default 0.30) in **Scores & export**. Once the round is released,
**Apply to gradebook** writes each scored student's round Final as one override with component `peer_round_<n>`
(reason names the round); running it again updates those rows in place and removes them for students who no longer have
a score, and **Remove from gradebook** deletes them. For a task with applied rounds:

```
Task = (1 − w)·Own + w·Peer + Override
```

`Own` is the task's usual score (autograder/rubric after curve and penalty, the manual grade, or HW1's 100/0); `Peer` is the
mean of the student's applied round Finals for that task (each includes the round bonus, `peer_round_<n>_bonus`) and `w`
the mean of those rounds' shares; `Override` is the task's ordinary per-component override (an absolute bonus). A round
the student has no score in is left out, and with no applied round the task is `Own + Override` as before. The gradebook
marks such cells "peer", the student page notes "כולל ביקורת עמיתים", and the CSV has `<task>_peer` columns.

**Letting students in from a local install.** Without hosting, the app is localhost-only by default. To reach students' phones, set `INSTRUCTOR_TOKEN` in `.env`
(instructor API routes then require it; the instructor UI asks for it once and keeps a cookie), restart, and expose the
frontend port, e.g. `cloudflared tunnel --url http://localhost:3000`. The frontend proxies `/api` to the backend, so only
port 3000 needs to be reachable. Set the tunnel URL as **Link base URL** under Students → Personal links before copying links.

## Course plan and private answer keys

A course-content handoff (`content/course-42052/`) becomes a course plan: 13 sessions (presentation rounds in
sessions 2-3, 4-5, 6-7 and 8-9, finals in 12-13) and one draft guided lesson per session.
`python backend/scripts/build_course_plan.py` regenerates `backend/app/lessons/content/course-42052/` from the
handoff (`--check` reports stale files; a test does the same). In the instructor's Lessons tab, **Import 13 lessons
as drafts** installs them; nothing is published, and the grade formula is not changed. The readiness table keeps
drafted, reviewed, runnable, published and live verified apart.

This repository is public, so **answer keys and the instructor's email are never committed.** Lesson fixtures carry
questions without keys; each course's keys live in the `lesson_answer_keys` table (migration 0026). Load the
instructor's private JSON file either with **Import private answer keys…** in the Lessons tab, or against any
database (the hosted one included):

```bash
cd backend
DATABASE_URL=... python scripts/load_answer_keys.py --course-id <id> --file ~/private/keys.json --dry-run
DATABASE_URL=... python scripts/load_answer_keys.py --course-id <id> --file ~/private/keys.json
```

The file format is documented in `backend/app/services/answer_keys.py`. Every key is checked against the lesson's
latest version first, and one bad entry stores nothing; an older version a key doesn't fit is reported. If it is a
published version (students may be on it), nothing is stored until the instructor confirms (the upload dialog asks
again; the script needs `--confirm-published-breaks`). A version whose
questions have no key, or a key that no longer fits its options, can't be published, and the instructor sees a warning;
a key that doesn't fit is never applied. Students get feedback only after they answer. Editing a key later (say its
feedback text) changes the question's hash, so the instructor's insights count earlier answers to a keyless version
as answers to another version of the question.

Lesson 2's keys used to be in `backend/app/lessons/content/lesson-2.json` (they are still in git history). Export
them once to a gitignored private file, then load it as above:

```bash
cd backend && python scripts/export_lesson_answer_keys.py   # writes ../data/private/from-data-to-prediction.answer-keys.json
```

In a shallow clone without commit `b03bb04`, export from the hosted database instead:
`DATABASE_URL=... python scripts/export_lesson_answer_keys.py --from-db --course-id <id>` (it reads the installed
version that still embeds the keys).

The live lesson 2 version keeps the keys it was installed with; a new version installed from the keyless fixture can
be published once the keys are loaded.

## Hosted app

- Instructors: https://course-grader-pi.vercel.app (unlock with the hosted `INSTRUCTOR_TOKEN`; kept locally as `HOSTED_INSTRUCTOR_TOKEN` in `.env`)
- Students: https://course-grader-pi.vercel.app/login
- API: https://course-grader-api.vercel.app (Vercel team "AI class", region `fra1`)

Frontend and API are two Vercel projects deployed from `frontend/` and `backend/`; the frontend proxies
`/api/*` to the API, so the browser only talks to one origin. Data lives in Supabase (`eu-central-1`).

- Pushes to `main` deploy both automatically (Vercel Git integration; pull requests get frontend previews).
  `make deploy` deploys the working tree by hand (Vercel CLI logged in with `vercel login --global-config ~/.vercel-yvc`).
- `make migrate-hosted` applies new migrations to Supabase. Run it before deploying code that needs them.
- `make worker-hosted` starts the notebook worker in the background on this machine (Docker Desktop running),
  against the hosted database and storage; `make worker-hosted-logs` / `make worker-hosted-stop`. Notebook
  runs, snapshot fetches, and report exports queued in the hosted app wait until it runs.
- API settings (database URL via the transaction pooler, storage, keys, instructor token, session secret,
  `ORG_TICKETS_TOKEN`) are Vercel environment variables of the `course-grader-api` project.

## Feedback tickets

Every student and instructor page has a **Feedback** button (bottom corner; on a grading page, in the toolbar). It asks
for a type (something's broken, this is confusing, an idea), a few words, and, for a student, whether to send without
their name, and it shows everything it attaches before Send: the page (with the student's link token cut out), the
lesson, step, assignment, section and tab, and the screen, browser, language and time zone. A report becomes a ticket in
`feedback_tickets` (migration `0027`), in org-core's tickets-core shape (`ports.tickets` in `org.yaml`):

- `source` is `student` or `instructor`; `reporter_ref` is `enrollment:<id>`, `instructor`, or null when a student sent
  it without their name, and then nothing stored names them.
- An anonymous ticket keeps only the day, the page and the lesson: no time of day (its timestamps are stored at
  midnight and returned as a bare date), no step, and nothing about the device or the build. A named ticket keeps all of
  it. The dialog lists exactly what each attaches.
- "Something's broken" is kind `bug`, "an idea" `feature_request`; "this is confusing" is left unclassified for a person.
- org-core's roles read and annotate the queue through `/api/admin/feedback` (list with `limit`/`offset`/`status`, one
  ticket, `PATCH` its `status`/`kinds`, its notes, `POST` a note) with `Authorization: Bearer $ORG_TICKETS_TOKEN`, or as
  the instructor: `org tickets --repo . report --source api --items roadmap/items` (the port names the API and the token).

## Supabase (database, files, job queue)

The app runs on SQLite and local files by default. To use Supabase instead (needed for hosting):

- **Database**: set `DATABASE_URL` to the Session pooler URI and run `alembic upgrade head`. The schema is
  identical on SQLite and Postgres; migration `0010` keeps every table out of Supabase's public REST API
  (row-level security on, API roles revoked), since the app connects as the database owner.
- **Files**: `STORAGE_BACKEND=supabase` with `SUPABASE_PROJECT_URL` and `SUPABASE_SECRET_KEY`. New uploads and
  run outputs go to a private bucket; downloads redirect to short-lived signed URLs. Files stored before the
  switch keep working from local disk.
- **Background jobs**: a `jobs` table in the same database replaces Celery/Redis. The API enqueues; the worker
  (`python -m app.tasks.worker`, or the `worker` compose service) can run on any machine with the same
  `DATABASE_URL`, e.g. the instructor's Mac while the API is hosted.
- Run the API in the same region as the database (Supabase `eu-central-1` -> Vercel `fra1`): pages issue many
  small queries, so cross-region latency multiplies.

Tests run against Postgres too: `TEST_DATABASE_URL=postgresql://... pytest -q`.

## Student accounts

Students sign in at `/login` with their email; after signing in they land on their review page. Emails come
from the roster import (Yedion exports work: only ID, name, and the external email are read).

The instructor creates the accounts in **Students → Student accounts**. No email is sent:
the first password is the student's national ID number, and the student must choose their own password at
first login. A forgotten password is reset to the ID number from the same panel. Until a student changes it,
anyone who knows their email and ID number can sign in as them; the panel shows who hasn't yet.

Supabase Auth stores the passwords. In the Supabase dashboard, keep **Authentication → Sign In / Providers →
Email** enabled with a minimum password length of at most 9 and no extra character requirements (ID numbers
are 9 digits).

Email invites (`/accounts/invite`, landing on `/auth/callback`) also exist, but need an SMTP server in
Supabase: its built-in sender only reaches your own Supabase team.

## Development commands

```bash
make up
make down
make logs
make backend-test
make backend-migrate
```

## Tests

Backend unit tests include fixture-based loaders/parsers:

- `backend/tests/fixtures/sample_roster.xlsx`
- `backend/tests/fixtures/sample_presentations.xlsx`
- `backend/tests/fixtures/sample_submissions.zip`

Run:

```bash
cd backend
pytest -q
```

Frontend smoke test (Playwright): builds the frontend, migrates and seeds a fresh SQLite database
(`backend/scripts/seed_e2e.py`), starts both servers on ports 8100/3100, and checks that the instructor
course page and the student review page render. It needs the backend's Python dependencies; point
`PYTHON` at that interpreter if it isn't `python3`:

```bash
cd frontend
npx playwright install chromium   # once
PYTHON=../backend/.venv/bin/python npm run test:e2e
```

CI (GitHub Actions, `.github/workflows/ci.yml`) runs the backend tests, applies the migrations to a fresh
database, type-checks the frontend, and runs the frontend smoke test on every pull request and on pushes
to `main`. It skips the
student-notebook ML stack, which the app and tests never import.

## API highlights

- `POST /api/courses`
- `POST /api/courses/{course_id}/imports/roster`
- `POST /api/courses/{course_id}/imports/submissions-zip`
- `POST /api/courses/{course_id}/imports/presentations`
- `GET /api/courses/{course_id}/submissions`
- `POST /api/submissions/{submission_id}/snapshot`
- `POST /api/submissions/{submission_id}/runs`
- `POST /api/runs/{run_id}/pin`
- `PUT /api/submissions/{submission_id}/rubric`
- `POST /api/courses/{course_id}/curves/calibrate-mean-83`
- `GET /api/courses/{course_id}/gradebook`
- `GET /api/courses/{course_id}/gradebook/csv`
- `POST /api/courses/{course_id}/exports/student-reports`, then `GET /api/tasks/{task_id}` and
  `GET /api/courses/{course_id}/exports/student-reports/{task_id}/download` (zip; a signed-URL redirect when hosted)

Peer review (instructor, prefix `/api/courses/{course_id}/peer`):

- `POST /setup` (default schedule), `GET /overview`
- `GET /teams`, `POST /teams`, `PUT /team-settings` (`teams_open`, `max_team_size`), `PUT /students/{student_id}/team`
- `PUT /rubrics/{kind}`
- `POST /rounds/practice`, `PATCH /rounds/{round_id}`, `POST /rounds/{round_id}/actions/{action}`
- `POST /rounds/{round_id}/check-links`
- `GET /rounds/{round_id}/scores`, `POST /rounds/{round_id}/llm-review`, `GET /rounds/{round_id}/export.xlsx`
- `GET /links`, `POST /links/generate`
- `GET /student-view/{student_id}` (read-only student page)

Student accounts (instructor, prefix `/api/courses/{course_id}/accounts`): `GET ""`, `POST /create`,
`POST /{student_id}/reset-password`, `POST /test-student`, `POST /invite`.

Students (no instructor token):

- `/api/student-auth/*`: `login`, `logout`, `me`, `change-password`, `set-password`, `forgot`
- `/api/r/{token}`: the review page (`GET ""`), reviews, slot selection, materials and slides, and
  `POST /team`, `POST /team/join`, `POST /team/leave`, `PATCH /team`

## Security and scope

The same code runs in two setups; `INSTRUCTOR_TOKEN` is what separates them.

**Local (default).** `INSTRUCTOR_TOKEN` unset: there is no instructor login, and every API route is open to anyone
who can reach ports 3000/8000, so keep it on localhost. Students have no way in unless you expose the app
(see "Letting students in from a local install" under [Peer review](#peer-review)), and then you must set the token.

**Hosted (Vercel + Supabase) or any exposed install.** With `INSTRUCTOR_TOKEN` set (on the hosted app, a Vercel
environment variable of `course-grader-api`), the backend middleware (`backend/app/api/auth.py`) requires it on every
`/api` route except:

- `/api/health`, `/api/oauth/google/callback`, `/api/auth/status`, `/api/auth/instructor-session`
- student routes under `/api/r/` and `/api/student-auth/`
- the feedback ticket API under `/api/admin/`, which checks its own credential: the `ORG_TICKETS_TOKEN` service token
  as a Bearer header, or the instructor token (the service token opens nothing else)

The instructor UI asks for the token once (`POST /api/auth/instructor-session`) and keeps it in an HTTP-only
`cg_instructor` cookie for 30 days; API clients can send the `X-Instructor-Token` header instead.

Students authenticate in two ways:

- **Review link**: the `/r/<token>` URL itself is the credential (a random per-enrollment token; regenerate it from
  Students → Personal links if one leaks). Student API responses never include other reviewers' identities.
- **Login** (hosted): email + password through Supabase Auth at `/login`, which sets a signed `cg_student` cookie
  (`SESSION_SECRET`, or a key derived from `SUPABASE_SECRET_KEY`) and sends the student to their review link. Until a
  student changes the first password (their ID number), anyone who knows their email and ID can sign in as them.

Data: Supabase tables are kept out of Supabase's public REST API (migration `0010`), and stored files are in a private
bucket served through short-lived signed URLs. `.env` and the Google OAuth files in `./data/secrets` are git-ignored.
