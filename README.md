# Sixcode Learning — Backend

The API for the Sixcode learning platform. It serves the learning catalogue (paths, courses, modules, lessons, exercises), takes code submissions, tracks learner progress and runs coding contests.

Built with NestJS 12, TypeORM 1 and PostgreSQL.

## Getting started

Requirements: Node 22 or newer, Yarn 1, and PostgreSQL 16 or newer (or Docker).

```bash
yarn install
cp .env.example .env

docker compose up -d db rabbitmq   # or point DB_*_DEV and RABBITMQ_URL at your own services
yarn db:create
yarn migration:run
yarn start:dev
yarn start:worker                  # in another terminal: runs submitted code (needs Judge0, below)
```

- API: `http://localhost:3000/api/v1`
- Swagger: `http://localhost:3000/api/docs` (not served when `NODE_ENV=production`)
- Health: `GET /api/v1/health`

Database credentials are chosen by `NODE_ENV`: `development` reads `DB_*_DEV`, `test` reads `DB_*_TEST`, and `staging` and `production` read `DB_*`. Set `ENABLE_REPLICA=1` to send reads to the `DB_*_REPLICA` database, and `CHECK_SSL=1` to connect over SSL.

To run the API in Docker as well, use `docker compose --profile api up`. A one-off `migrate` service applies pending migrations first, and the API starts only if they succeed (`docker compose logs migrate` shows why one failed). To migrate without starting the API, run `docker compose run --rm migrate`.

RabbitMQ's management UI is at `http://localhost:15672` (user and password `sixcode`).

### Judge0

Code execution uses Judge0 CE 1.13.1. To run it locally:

```bash
docker compose --profile judge0 up -d judge0-server judge0-workers
curl -H 'X-Auth-Token: judge0-dev-token' http://localhost:2358/about
yarn test:judge0            # runs real programs through the adapter and the full pipeline
```

The profile also starts `judge0-purge`, which deletes Judge0 submissions older than `JUDGE0_RETENTION_DAYS` (7 by default) every hour. Run one pass by hand with `docker compose --profile judge0 run --rm judge0-purge --once`.

Judge0's settings live in `docker/judge0/judge0.conf`. They are for development only, so change its passwords and `AUTHN_TOKEN` (and `JUDGE0_AUTH_TOKEN` to match) anywhere else. Judge0 1.13.1 sandboxes with cgroup v1. Docker Desktop and current Linux hosts use cgroup v2, so the config enforces time and memory limits per process instead. Its image is x86-only: on Apple Silicon it runs under emulation, which needs about 400 MB of address space. Programs given a lower memory limit fail with a `rosetta error`, so use profiles with at least 400 MB locally, and run real workloads on an x86-64 Linux host. These per-process limits cap the address space a program may reserve, not the memory it uses. Node.js reserves far more than it uses and needs a limit of about 1 GB to start (below that it hangs until the wall-clock limit), so the local maximum is 2 GB and JavaScript profiles need at least 1000 MB. A program can therefore really use up to its limit; the platform still marks runs whose measured memory exceeds the profile's limit. On an x86-64 Linux host with cgroup v1, Judge0 limits real memory and Node.js runs with ordinary limits.

### Execution worker

The worker is a separate process built from the same image as the API: `node dist/worker.js` instead of `node dist/main.js`. It needs only RabbitMQ and Judge0, never the database or the API's secrets, so give it only the `RABBITMQ_*`, `JUDGE0_*` and `WORKER_*` variables. Run as many replicas as you need; each takes up to `WORKER_CONCURRENCY` jobs at a time.

```bash
docker compose --profile judge0 --profile worker up -d     # WORKER_REPLICAS=3 for more workers
```

- **Health and metrics.** Each worker serves HTTP on `WORKER_PORT` (3001). Keep this port internal.
  - `GET /health` returns 200 while the worker is connected to RabbitMQ and taking jobs. It returns 503 while disconnected or shutting down.
  - `GET /metrics` serves Prometheus metrics:
    - jobs by outcome and failure reason;
    - jobs in progress and job duration;
    - runs by status;
    - provider deletions;
    - the broker connection.
- **Shutdown.** On `SIGTERM` the worker stops taking jobs and waits up to `WORKER_SHUTDOWN_TIMEOUT_SECONDS` (120) for the jobs it has. Give the orchestrator a longer grace period: compose uses 130 seconds. Jobs still running at the deadline go back to the queue and run again; their results are applied once.
- **Logs.** Set `LOGGER=console` in containers to log JSON lines to stdout.

## Project structure

```
src/
├── main.ts                  bootstrap: global prefix, validation, CORS, Swagger
├── worker.ts                execution worker bootstrap (no HTTP API, no database)
├── worker/                  execution worker: job handling, health and metrics endpoint, shutdown
├── app.module.ts
├── common/                  enums, pagination DTOs, response envelope, exception filter, decorators
├── database/
│   ├── index.ts             DbConnection: the DataSource (with optional read replica), shared by the app and the CLI
│   ├── config.ts            per-environment credentials (NODE_ENV) and replica settings
│   ├── create.ts            creates the database if it is missing
│   ├── models/              entities, one file per domain (*.models.ts)
│   └── migrations/
├── guards/                  AuthGuard and PermissionsGuard, applied globally
├── types/                   shared types such as the authenticated user
├── helpers/                 pagination and repository helpers
├── utils/                   logger, TypeORM logger, column transformers, enum helpers
└── modules/                 one folder per feature: *.module.ts, *.controller.ts, *.service.ts, dto/
```

| Module | Route | Responsibility |
|---|---|---|
| `auth` | `/auth/login`, `/auth/me` | Login through the SixCode platform, current user |
| `learning-paths` | `/learning-paths` | Top-level learning tracks |
| `courses` | `/courses` | Courses in a path |
| `course-modules` | `/modules` | Modules in a course |
| `lessons` | `/lessons` | Lesson content |
| `exercises` | `/exercises`, `/exercises/:id/languages`, `/exercises/:id/files` | Exercises, the languages they can be solved in, and their starter files |
| `execution-profiles` | `/execution-profiles` | Language, provider, limits, sandbox and environment for running code |
| `assessment-profiles` | `/assessment-profiles`, `/:id/test-cases`, `/:id/versions` | How a submission is graded, its test cases, and the immutable versions submissions are graded against |
| `submissions` | `/submissions` | Learner code submissions |
| `grading` | `/reviews` | Manual review of submissions that need a reviewer |
| `progress` | `/progress/...` | Enrollments, lesson and exercise progress, completion summaries |
| `contests` | `/contests/...` | Contest management, registration, contest submissions, leaderboard, events |
| `health` | `/health` | Liveness and database check |

## Conventions

**Responses.** Successful responses are wrapped as `{ success: true, data }`. Paginated lists add `meta` (`page`, `limit`, `total`, `totalPages`, `hasNext`, `hasPrevious`). Errors are returned as `{ success: false, error: { statusCode, code, message, details? } }`.

**Lists.** List endpoints accept `page`, `limit` (100 at most), `orderBy` (any column of the entity), `orderType` (`asc`/`desc`), and `search` where it makes sense.

**Database errors.** The exception filter turns PostgreSQL constraint errors into client errors, so services do not check every foreign key themselves:

| Error | Response |
|---|---|
| Unique violation | `409` |
| Missing referenced row | `400` |
| Deleting a row that other rows still reference | `409` |
| Check constraint | `400` |

**Authentication.** User accounts, roles and permissions live on the SixCode platform (`SIXCODE_API_URL`). `POST /auth/login` forwards the credentials to the platform and returns its response, including the token. Every other endpoint needs an `Authorization: Bearer <token>` header unless it is marked `@Public()`. `AuthGuard` resolves the token through the platform's `GET /auth/me` and caches the user for `AUTH_CACHE_TTL_SECONDS`, so a locked account or a revoked permission takes effect within that window. Controllers read the user with `@CurrentUser()`, and the learner's id with `@CurrentUser('id')`. That id is stored as `learner_reference`.

**Rate limits.** Login (`RATE_LIMIT_LOGIN_PER_MINUTE`, per address), contest registration (`RATE_LIMIT_REGISTRATION_PER_MINUTE`) and submissions, practice and contest together (`RATE_LIMIT_SUBMISSIONS_PER_MINUTE`, per user), are limited per minute; past the limit the API answers `429` with a `Retry-After-<limit>` header. Mark a route with `@RateLimit('<name>')` to put it under one of these limits. The counters live in memory, so with several API instances each one applies the limit separately. Behind a proxy, set `TRUST_PROXY` so the limits see the caller's address rather than the proxy's. Separately, a learner may have at most `SUBMISSIONS_MAX_ACTIVE_PER_LEARNER` submissions pending, queued or running; another one is refused with `429` and does not use up an attempt.

**Roles and permissions.** These follow the platform's model. A user with the `ADMIN` role holds every permission. Other users hold the union of their staff roles' permissions and any permissions granted to them directly. Gate an endpoint with `@Permissions(Permission.ACADEMY)`; with several permissions, any one of them is enough. Permission keys must match the platform's list in `apps/api/src/lib/rbac.ts`.

| Area | Who can use it |
|---|---|
| Reading learning paths, courses, modules, lessons, exercises and contests, and contest leaderboards | Any signed-in user. Learners see only published, public exercises and published contests (never drafts). A private contest is visible only to its participants or through its invite link, and a contest's exercises appear once it is active |
| Progress, submissions, contest registration and contest submissions | Any signed-in user, acting for themselves |
| Creating, changing and deleting learning content and contests; contest invite codes, participants and events | `academy` |
| Execution profiles and assessment profiles, including test cases | `academy` |

**Entities.** Primary keys are UUIDs and timestamps are `timestamptz`. Enum columns are stored as `varchar` and guarded by a `CHECK` constraint generated from the TypeScript enum. Records that never change after they are written (execution jobs and results, assessment results, contest submissions and events) have no `updated_at`; the output purge clearing old run output is the one exception.

## Data model

The schema follows the initial ERD, with these changes:

- **Progress tracking** adds three tables:
  - `enrollments`: a learner's enrollment in a learning path, with its status, last activity and completion time.
  - `lesson_progress`: one row per learner and lesson (in progress or completed).
  - `exercise_progress`: one row per learner and exercise, with attempts, best score, best submission and the time it was passed.
- Course, module and path percentages are calculated when requested, from published content only, so they never go out of date. An enrollment is marked completed when its path reaches 100%.
- **Lesson content.** `content` is the markdown body of every lesson; on video and interactive lessons it holds the notes shown alongside. What the front end renders comes from `payload` (jsonb), whose shape depends on `content_type`. A `CHECK` constraint requires a payload on video and interactive lessons and forbids one on markdown lessons.
  - **Video:** `source` is either `{ kind: 'external', provider: 'youtube' | 'vimeo', url }`, where the https URL must be on that provider's domain, or `{ kind: 'file', fileId }`, an uploaded `video/*` file. Optional: `durationSeconds`, `posterFileId` (an image) and `captions: [{ language, fileId }]` (BCP 47 tag and a `text/vtt` file).
  - **Interactive:** `{ kind: 'exercise', exerciseId }`, an exercise in the same module, or `{ kind: 'embed', provider: 'codepen' | 'stackblitz' | 'codesandbox', url, height? }`.
  - **Checked on every save** against the content type the lesson will have afterwards, so changing `content_type` needs a matching `payload` (`null` for markdown). Referenced files must be active uploads of the right type. They are attached to the lesson (`LESSON` / `MEDIA`), and detached when the payload stops using them or the lesson is deleted.
  - The lesson list does not return `content` or `payload`; `GET /lessons/:id` does.
- **Video uploads.** `POST /files` accepts MP4 (`mp4`, `m4v`), WebM and WebVTT captions (`vtt`), identified by their content, not their name: an MP4 must carry a video brand (AVIF/HEIC images, M4A audio and QuickTime share the container and are refused), a WebM file must declare the `webm` DocType, and a caption file must start with `WEBVTT` and be UTF-8 text throughout. Videos may be up to `FILE_MAX_VIDEO_SIZE_BYTES` (500 MiB by default); every other type keeps `FILE_MAX_SIZE_BYTES`. `GET /files/:id/content` answers single `Range` requests with `206 Partial Content` (and `416` past the end), so players can seek.
- **Signed file links.** `<video>`, `<track>` and `<img>` cannot send an `Authorization` header, so a signed-in user asks `POST /files/:id/signed-url` for `{ url, expiresAt }` and puts `url` in the element's `src`. The link serves that one file inline from the public `GET /files/:id/signed-content?expires=…&signature=…`, with `Range` support, until it expires (`FILE_SIGNED_URL_TTL_SECONDS`, 2 hours by default, at most 24); ask for a new link after that. It is an HMAC-SHA256 of the file id and expiry under `FILE_URL_SIGNING_SECRET`, which must be at least 32 characters, the same on every API instance, and is required in production and staging (elsewhere a missing secret is replaced by a random one for the life of the process). Changing the secret invalidates every outstanding link. Links start with `API_PUBLIC_URL` when it is set, otherwise they are relative to the API's origin. Signatures are redacted from request logs.
- **Exercise languages.** An exercise can be solved in several languages, each backed by an execution profile, with exactly one default. Starter files are either shared by every language or belong to one language; a language file overrides a shared file with the same path.
- **Execution settings.** An execution profile describes how code runs (provider, language and version, commands, limits, environment, network and sandbox rules). An exercise may tighten or relax the time and memory limits; `resolveExecutionSettings` merges the two.
- **Assessment profiles** hold the grading rules (strategy, passing percentage, weighting, comparison, feedback visibility, manual review) and their test cases. An exercise can override some rules in `assessment_overrides`; its `max_score` is the maximum for every strategy.
  - **Rules checked on every save:**
    - function assessments compare structurally and output assessments compare text;
    - manual grading needs manual review;
    - `static_analysis` and `custom` assessments have no automated evaluator yet, so they need manual grading.
  - **Changing a profile** is refused if it would break one of its test cases, or the overrides of an exercise that uses it. The error names each one.
  - **Effective rules:** `GET /exercises/:id/assessment` (academy) returns the profile with the exercise's overrides applied.
- **Test cases** belong to an assessment profile.
  - **Test type:** each test's type must be one its assessment runs:
    - `output` for `output_match` and `test_suite`;
    - `unit` for `function`;
    - `static` for `static_analysis`;
    - any type for manually graded `custom` assessments.
  - **Order:** `PUT /assessment-profiles/:id/test-cases/order` sets the execution order of all of a profile's test cases at once.
  - **Weights are relative.** In a weighted profile a test case is worth its weight ÷ the total enabled weight × the exercise's `max_score`, so a profile can be reused for exercises worth different marks. At least one enabled test case must have a positive weight. Without weighting, every test case counts equally.
  - **Disabled** test cases are kept but never run.
  - **Limit:** each profile sets `max_test_cases` (1–1000, 100 by default), the most enabled test cases it can have. Adding or enabling one past the limit is refused, and so is lowering the limit below the enabled test cases. Profile and test case changes lock the profile row, so concurrent edits can't break the limit or the weights.
  - **Function tests** (`unit`) call a learner function, in Python or JavaScript.
    - A small harness reads the call from stdin before any learner code runs, then prints the JSON return value on a marked line, so the learner's own prints don't interfere. Learner code that reads stdin gets an empty input.
    - Python runs through a separate `__sixcode_harness__.py` entry file (a reserved name) that loads the learner's entry file as a module: `if __name__ == "__main__":` blocks don't run, sibling modules can be imported, and tracebacks show the learner's own file and lines.
    - JavaScript gets one statement on the entry file's first line (after any shebang or `'use strict'`, so strict mode is kept and line numbers don't move) and the call appended at the end.
    - Submitting a function exercise in another language, or with a custom run command, is refused.
  - **Learner view:** `GET /exercises/:id/test-cases` shows learners the visible, enabled test cases of an exercise they can see. Hidden test cases are only counted; their input and expected output are never sent.
- **Assessment versions.** `assessment_profile_versions` stores an immutable snapshot of a profile and its enabled test cases. A new version is created only when the content changes (compared by checksum). Submissions and assessment results reference the version they were graded against, so editing or deleting test cases never changes past results.
- **Grading records.** Profiles set how scores are rounded (`score_precision` of 0–2 decimals, `rounding_mode` of `half_up`, `down` or `up`), which is frozen in each version. `assessment_results.score` is the automatic score and never changes; the submission's `score` is the final score. `manual_reviews` holds reviews (one open review per assessment result; a completed review records the reviewer, score and time), and `score_adjustments` is an append-only record of authorised changes to a final score, with the reason and who made it.
- **Submissions** keep the source, the language profile, and the execution and assessment settings resolved when they were made. Attempt numbers are unique per learner and exercise. The status follows a fixed lifecycle (`pending → queued → running → executed → assessing → accepted / rejected / awaiting_review`, plus `failed` and `cancelled`), changed only through `SubmissionsService.transition`, which applies each change at most once.
- **Submission API.** `POST /submissions` (practice) and `POST /contests/:id/submissions` accept an optional `Idempotency-Key` header (1–255 characters, scoped to the learner). Repeating a request with the same key returns the original submission without creating or running another, even if the contest has since ended; concurrent repeats resolve to one submission; reusing the key for a different exercise, language (the one named, or the exercise's default), context or source is refused with 409. `GET /submissions` lists the learner's own submissions with their language; `GET /submissions/:id` adds the source, the execution status of the latest job (status and timestamps only), the contest association for contest submissions (contest, contest exercise, attempt, late flag, contest status) and the assessment summary. Learners only ever see their own submissions, never the frozen settings or the idempotency key.
- **Submission history.** Every attempt is kept: nothing is overwritten, and each assessment result records the execution it assessed (`assessment_results.execution_job_id`), so a past result shows that run's output even after a retry.
  - `GET /submissions` lists the learner's own attempts with their exercise's id and title, newest first, filtered by `exerciseId`, `status`, `context`, `passed` and a `from`/`to` range on the submission time.
  - `GET /submissions/:id/results` lists every assessment of a submission in order (for example a platform error, then the graded retry), each with its execution attempt, whether it is the current result, and the score as the learner may see it (hidden while a review is pending; the reviewed score once it is done). `GET /submissions/:id/results/:resultId` shows one of them with the same feedback rules as the current result, so hidden tests stay hidden.
  - `GET /progress/exercises/:exerciseId` summarises the learner's attempts at an exercise: status, attempt count, best score and the submission that earned it, maximum score, last attempt and when it was passed.
  - Academy users can browse any learner's history read-only: `GET /academy/submissions` (the same filters plus `learnerReference`, with each submission's learner and failure reason), `GET /academy/submissions/:id` (source, every result, and the current one in full, hidden tests included) and `GET /academy/submissions/:id/results/:resultId`.
- **Submission lifecycle** (`src/modules/submission-lifecycle`) connects execution, assessment and grading. The API consumes `execution.results`; once a job completes, it moves the submission to `assessing`, assesses it and copies the outcome onto the submission:
  - A graded result makes it `accepted` or `rejected` with the score, maximum, pass or fail and the current assessment result. The learner's exercise progress keeps the best score and the submission that earned it, and becomes `passed` (with `passed_at`) once a submission passes; course and learning path progress are then refreshed.
  - A result that needs a reviewer makes it `awaiting_review` with its maximum; completing or cancelling the review grades it the same way.
  - An infrastructure error runs the submission again (`assessing → queued`) after the usual backoff, up to the profile's `max_retries`; after that it is `failed` (`provider_error`) without a score. An assessment that cannot be evaluated, such as an automated version without test cases, is `failed` (`assessment_error`).
  - **Time budget:** the assessment's `timeout` caps the total run time of a submission's tests. The worker stops starting tests once it is spent; tests that never ran fail as `time_limit_exceeded` ("Not run because the assessment ran out of time"), the result's failure reason is `assessment_timeout`, and the tests that ran are scored, since running out of time is the learner's outcome.
  - **Cancellation:** `POST /submissions/:id/cancel` cancels a learner's own `pending`, `queued` or `running` submission and its active job (409 once it has executed). After the commit the API announces the cancelled job on the `execution.cancellations` fanout exchange, which every worker listens to through its own temporary queue. The worker running the job stops before its next test, cancels the provider run in progress, deletes the runs it made from the provider and reports nothing more; workers remember cancelled jobs for 24 hours, so a job still waiting in the queue is skipped when it arrives. A result that arrives anyway (the announcement was lost, or the worker restarted) is ignored.
  - **Recovery:** every minute, submissions left `executed` or `assessing` for over a minute (for example after a crash between saving the runs and assessing) are assessed again, 50 at a time. Assessment applies once per submission, so repeated results or sweeps never grade twice.
- **Unassessed exercises.** An exercise can be published without an assessment profile (content only), but it does not accept submissions, practice or contest: they are refused with 400.
- **Contest registration.** `POST /contests/:id/registration` registers the learner when the contest is published and its registration window is open, the invite code matches for a private contest, there is room, and the learner was not disqualified. A contest may name a `learningPathId` (set while it is a draft); then only learners enrolled in that path (active or completed, not dropped) can register. Registering again after withdrawing keeps the original clock. The learner's name and avatar from the SixCode platform (never the email) are kept on the participant for the leaderboard, and refreshed each time they register or submit; participants who registered before this was added get them on their next submission.
  - `GET /contests/:id/registration` shows the learner their own status, clock start, deadline, any disqualification reason and the server time.
  - `DELETE /contests/:id/registration` withdraws the learner, only before their first submission; after that they stay in the contest.
  - Academy users can disqualify a participant (`POST /contests/:id/participants/:participantId/disqualify` with a required `reason`), who can then no longer submit or register again, and reinstate them (`.../reinstate`), back to active if they had submitted or registered otherwise. Neither is possible once the contest is finalized or cancelled; both are recorded in `contest_events`.
- **Contest submissions.** `POST /contests/:id/submissions` runs through the same pipeline as practice (execution, assessment, grading, review), against the exercise's current tests. The contest entry follows its submission:
  - a graded submission is `scored`, scaled to the contest exercise's `maximum_score` (rounded to 2 decimals), for example 5/10 on an exercise worth 100 scores 50;
  - a submission that failed for platform reasons or was cancelled is `rejected`: it has no score and does not use up an attempt under `submission_limit`;
  - one still running, being assessed or awaiting review is `pending`, and counts toward the limit;
  - a late submission stays `unscored`.
  - `GET /contests/:id/submissions` lists the learner's own entries (optionally for one `contestExerciseId`) with the exercise, the contest score and the submission's status and score; `GET /contests/:id/submissions/:contestSubmissionId` adds the source and the assessment feedback, with the same visibility rules as practice.
- **Contest scoring.** Each time an entry is scored, the participant's standing is recomputed in the same transaction, serialised per contest by an advisory lock, so concurrent or repeated results always give the same totals:
  - `contest_exercise_scores` keeps each participant's best score per exercise (on equal scores, the earlier submission), when it was submitted (`achieved_at`) and the attempts that count (scored or pending);
  - `contest_results.total_score` is the sum of each best score times the exercise's `scoring_weight`, rounded to 2 decimals; `last_improved_at` is when the latest of those best scores was submitted; `exercises_completed` counts exercises scored at their maximum;
  - ranks order by total score, then by the earlier `last_improved_at` (participants with nothing above zero come last). Exact ties share a rank and the next rank is skipped (1, 1, 3). Disqualified participants are unranked and do not hold a place; reinstating them ranks them again;
  - at finalization the ranks are settled, `contest_results.finalized_at` is set and each participant's `final_score` and `final_rank` are copied from their result.
- **Contest leaderboard.** `GET /contests/:id/leaderboard?page&limit` is open to anyone who can see the contest, spectators included. It returns `scope`, `standings` (a page of entries), `me` (the caller's own entry, if they have scored) and `serverTime`. An entry holds the rank, participant id, `learnerReference`, the learner's `name`, `avatarSeed` and `avatarUrl`, total score, `lastImprovedAt`, exercises completed, submissions counted and the best score per contest exercise; nothing else about the participant.
  - `scope` follows the contest's `leaderboard_visibility`. Academy users always get `staff`: everyone, the disqualified flagged and unranked. Learners get `full` (the board, without disqualified participants) for a `live` board, or for an `after_end` board once `end_at` has passed; otherwise `own`, with `standings: null` and only `me`. A `hidden` board is always `own` for learners.
  - **Live updates** use socket.io on the `/leaderboard` namespace (default `/socket.io` path). Pass the same bearer token as `auth: { token }` in the handshake (or an `Authorization` header); connections without a valid one are refused. Send `leaderboard:join` with `{ contestId }`: the acknowledgement is `{ success: true, data }` with the same view as the REST endpoint, or `{ success: false, error: { statusCode, message } }`. Each time the standings change, every socket watching receives `leaderboard:update` with the first `LEADERBOARD_LIVE_SIZE` entries (default 50, at most 100) under its own scope, and its own `me`. `leaderboard:leave` stops the updates.
  - Updates are announced with Postgres `NOTIFY` from inside the scoring transaction, so they are only delivered once the scores are committed, never for a rolled-back change, and reach every API instance, each pushing to its own sockets. Bursts are coalesced to at most one push per contest every `LEADERBOARD_PUSH_INTERVAL_MS` (default 1000). A contest reaching its end, a disqualification or reinstatement, and finalization also push an update.
- **Contest lifecycle.** `draft → published → scheduled → active → ended → finalized`, plus `cancelled`. The status is never set directly:
  - A contest is created as a draft. Only drafts can be edited, including their exercises; once published, a contest is locked apart from cancelling, unpublishing and rotating its invite code.
  - `POST /contests/:id/publish` checks that the contest has not ended and that it has at least one exercise, each published, with an assessment profile and a language. The contest becomes `published` (announced, registration follows its window), `scheduled` (registration closed before the start), or `active` if it has already started.
  - `POST /contests/:id/unpublish` returns it to draft, only before it starts and while nobody is registered. `POST /contests/:id/cancel` (optional `reason`) cancels a draft at any time, or a published contest before it starts; cancelled contests cannot be reopened, only deleted.
  - Every minute, the scheduler moves contests along their schedule: `scheduled` when registration closes, `active` at `start_at`, `ended` at `end_at`. An ended contest is `finalized` once none of its submissions is still running, being assessed or awaiting review. Each change is recorded in `contest_events`.
  - The rules themselves follow the server clock, not the scheduler: submissions are accepted from `start_at` to `end_at` and exercises are revealed at `start_at`, even if the stored status has not caught up yet.
- **Exercise visibility.** `public` exercises appear in the catalogue and accept practice submissions; `contest_only` exercises are reachable only through a contest.
- **Contests.** The client sets when a contest starts and ends. Each participant's clock starts at the contest start, or when they register if that is later. An optional `duration_minutes` makes their `deadline_at` the clock start plus the duration, never later than the contest end; without it the deadline is the contest end. Leaving and registering again keeps the original clock. A private contest has an `invite_code`, shared as a link (`GET /contests/invitations/:code`), which academy users can rotate to retire the old link; learners register with it. A contest can limit submissions per exercise and choose its late-submission policy: `accept_unscored` (the default) records late submissions without scoring them, `reject` refuses them. Contest exercises have an `assessment_profile_version_id` column, which is not used: contest submissions are graded against the exercise's current tests. Contest submissions are numbered per participant and exercise. Best exercise scores record when they were achieved, and results record `last_improved_at`, which breaks ties in favour of whoever reached the score first.
- **Assessment** (`src/modules/assessment`) evaluates an executed submission against the test cases frozen in its assessment version.
  - **Comparison:** a test case's own setting wins over the exercise's and the profile's.
    - `exact` compares byte for byte, `trimmed` ignores surrounding whitespace, and `whitespace_insensitive` treats every run of whitespace as one space. Each can also ignore case.
    - `structural` compares returned values deeply: key order is ignored, array order is not, and numbers may differ by `numericTolerance`.
  - **Test outcomes:**
    - `passed`;
    - `failed`, with a reason: wrong answer, compilation, runtime, time, memory or output limit;
    - `skipped`, after an earlier failure when the profile stops on the first failure. The worker then stops running further tests once one fails to run normally (runtime error, time, memory or output limit); a wrong answer is only known after assessment, so the remaining tests still run and are skipped when graded;
    - `error`, for platform problems, which never count as a wrong answer and flag the whole assessment as an infrastructure error.
  - **Manual types:** `custom` and `static_analysis` tests are left to a reviewer.
  - **Not shown:** wrong-answer messages never include the expected result.
  - **No test cases:** submitting to an automatically assessed exercise without test cases is refused.
- **Grading** (`src/modules/grading`) turns the test outcomes into a score, apart from running the tests. `AssessmentService.assess` stores the grade in `assessment_results` and each test's outcome, marks and evidence in `test_case_results`.
  - **Shares:** each enabled test is worth an equal share of the exercise's `max_score`, or, for a weighted profile, its weight divided by the total weight.
  - **Strategies:**
    - `partial` awards the shares of the passed tests;
    - `binary` awards the full `max_score` when the passed shares reach the passing percentage, and nothing otherwise;
    - `manual` stores the test outcomes and leaves the score to a reviewer (`awaiting_review`).
  - **Scores** are rounded with the profile's rule and never exceed `max_score`. A submission passes when its percentage reaches the passing percentage. Skipped tests earn nothing.
  - **Test marks** always add up: the passed tests share the score and the other tests share the marks that were lost, so the awarded marks add up to the score and the maximum marks to `max_score`. Shares are split at the score's precision, with leftover units going to the largest remainders. In binary grading, the passed tests share the full marks or nothing. A result without a score awards no test marks.
  - **Failures:** compilation, runtime and limit failures are wrong answers and score 0. An infrastructure error stores a result with status `error` and no score; the submission can be assessed again, and the error result stays in the history.
  - **Review:** a profile that requires manual review keeps the automatic score as provisional and sets `awaiting_review`.
  - **Once only:** a submission is graded once; assessing it again returns the stored result. Concurrent calls are serialised on the submission row.
- **Manual review.** When grading leaves a result `awaiting_review` (a `manual` profile, or one that requires review), `assess` opens a pending `manual_reviews` row for it. Academy users work through `/reviews`:
  - `GET /reviews` lists reviews by `status` (pending by default) and optionally `exerciseId` and `reviewerReference`, oldest first.
  - `GET /reviews/:id` shows the submission's source and the full assessment: every test, hidden ones included, with input, expected and actual results, and the provisional score.
  - `POST /reviews/:id/complete` takes `awardedScore` (at most the maximum, at the profile's precision) and optional `comments`. It records the reviewer and the time, and moves the submission from `awaiting_review` to `accepted` (the score reaches the passing percentage) or `rejected`, with the score, pass or fail, and the comments as feedback. A review is completed once; concurrent attempts are serialised.
  - `PUT /reviews/:id/assignee` assigns a pending review to a reviewer (`reviewerReference`), reassigns it, or unassigns it with `null`. An assigned review can only be completed by its reviewer; an unassigned one by anyone.
  - `POST /reviews/:id/cancel` takes an optional internal `reason` and grades the submission with its automatic provisional score instead. Only reviews that have one can be cancelled (profiles that require review); a purely manual review can only be reassigned. The review records who cancelled it and when; learners see the automatic score and test marks, not the reason.
  - Learners then see the reviewed score and comments in their assessment summary. Per-test marks are not shown for a reviewed result, since the reviewer's score replaces them.
- **Assessment feedback.** `GET /submissions/:id` includes an `assessment` summary (null until the submission is assessed), built from the submission's current result, or its latest one, by `AssessmentService.feedback`. The feedback visibility frozen on the submission decides what it shows:
  - `score_only`: status, score, maximum, percentage, pass or fail, when it was evaluated, a status message and the reviewer's comment;
  - `summary`: also the test counts, the compiler output, and each test's number, title, outcome, failure reason, marks and a generic message;
  - `detailed`: also, for visible tests, the input or function call, the expected and actual result, stderr, and time, memory and exit code.
  - Hidden tests only ever show their outcome, failure reason and marks: never their title, input, expected or actual result, or stderr. Messages never include an expected result.
  - A score awaiting review is not shown until the review is done, and a platform failure is reported without a score and without counting against the learner.
- **Grading is final.** An accepted or rejected submission cannot be graded again; corrections go through `score_adjustments`.
- **Execution tracking.** An `execution_jobs` row is one attempt at running a submission; at most one job per submission is queued or running. `execution_runs` stores one normalised result per test case.
- **Execution jobs.** Untrusted code never runs in the API process:
  - Submitting creates the first job and moves the submission to `queued` in the same transaction. The job is published to the `execution.jobs` RabbitMQ queue after the commit.
  - A worker (`src/worker.ts`, `yarn start:worker`) takes the job, runs each test case through the provider, and reports `started`, then `completed` or `failed`, on `execution.results`. Workers never touch the database.
  - The API applies each result once:
    - It locks the job and ignores results for another attempt, a finished job, or a correlation id that is not the job's.
    - A completed job stores its runs and moves the submission to `executed`.
    - A retryable failure (provider outage, timeout, worker crash) creates the next attempt after an exponential backoff (`EXECUTION_RETRY_DELAY_SECONDS`, doubling, at most 10 minutes), up to the profile's `max_retries`.
    - Anything else marks the submission `failed`. Infrastructure failures are never graded.
  - A sweep runs every 30 seconds:
    - It times out running jobs whose worker lease expired, and retries them.
    - It publishes queued jobs that are due but were never sent.
    - It sends a queued job again if nothing picked it up within `EXECUTION_REDISPATCH_AFTER_SECONDS`.
  - Queues are durable quorum queues. A message is tried at most `RABBITMQ_DELIVERY_LIMIT` times, then moved to `<queue>.dead`; an invalid message goes there at once.
  - In production `RABBITMQ_URL` must be set: the process refuses to start rather than fall back to the local `sixcode` account.
  - Once a result is saved, the API publishes on `execution.cleanup`, and a worker deletes the runs from Judge0. This needs `JUDGE0_AUTHZ_TOKEN`, matching Judge0's `AUTHZ_TOKEN`. Anything left behind is removed by the 7-day purge.
  - Every hour, the API clears the stored output (`stdout`, `stderr`, compile output and provider error details) of runs whose job finished more than `EXECUTION_OUTPUT_RETENTION_DAYS` ago (30 by default), once the submission is accepted, rejected, failed or cancelled. It works in batches of `EXECUTION_PURGE_BATCH_SIZE`, and several instances can run it at once. The runs' statuses, times and memory, the assessment results and the grades are kept; the job's `output_purged_at` records when the output went. Submissions still being assessed or awaiting review keep their output.
  - Every 5 minutes, the API logs a warning that lists each dead-letter queue holding messages, with its count. Inspect them in the RabbitMQ management UI (Queues → `<queue>.dead` → Get messages). They need no replay: a lost job is sent again by the sweep or retried when its lease expires, a lost result makes the job time out and run again, and cleanup leftovers go with Judge0's 7-day purge.
- **Execution providers.** Code runs through an `ExecutionProviderAdapter` (`src/modules/execution`), which submits a run, reports its state, returns its result and, where the engine supports it, cancels it. Adapters return a platform-owned result; provider request and response types stay inside the adapter. `buildExecutionRequest` rejects invalid submissions (unsafe paths, a missing entry point, oversized source) before anything runs. `finalizeResult` truncates output and enforces the time, memory and output limits, whatever the provider reports, and `learnerExecutionResult` drops provider references and error details. `ExecutionProviderError` marks provider outages, rate limits and timeouts as retryable, so they are never graded as wrong answers.
- **Judge0.** The Judge0 adapter (`src/modules/execution/judge0`) talks to Judge0 CE over HTTP, configured by the `JUDGE0_*` variables. A profile's `provider_language_key` is the Judge0 language id, checked against Judge0 (and cached) before submitting. A single-file program is sent as the source; in a multi-file project the entry point is the source and the other files go in an archive. A profile with a `run_command` (normally Judge0's "Multi-file program" language) sends every file plus generated `run` and `compile` scripts, which also export the profile's environment variables. Judge0 verdicts map onto the platform's run statuses; a Judge0 internal error is a retryable engine failure, never a wrong answer. A profile's limits (time, timeout, memory, processes, file size, network) must fit the maximums the Judge0 reports at `/config_info`: saving a profile that exceeds them is refused, and a run that exceeds them, for example through a test case's own limits, fails without retrying. If Judge0 cannot be reached, the profile is saved unchecked.
- `json` columns are `jsonb`.
- `contest_exercise_scores` also has `created_at`.
- Delete rules:
  - Removing content cascades down the hierarchy.
  - An exercise that has submissions, or that is used in a contest, cannot be deleted, so learner history is kept.
  - An execution or assessment profile that an exercise uses cannot be deleted.
  - An assessment profile that submissions were assessed with is kept for their history.

Not built yet: contest scoring and finalisation, and copying contest grades onto contest submissions.

## Scripts

| Script | Purpose |
|---|---|
| `yarn start:dev` | Run with watch mode |
| `yarn start:worker` / `yarn start:worker:prod` | Run the execution worker (watch mode / from `dist/`) |
| `yarn build` / `yarn start:prod` | Compile to `dist/` and run it |
| `yarn lint` / `yarn format` | ESLint (with fixes) / Prettier |
| `yarn test` | Unit tests |
| `yarn test:integration` | Integration tests against the `DB_*_TEST` database (its schema is dropped and rebuilt); needs Node 24.9 or newer. `test/migrations/` checks each migration against data in the shape before it; the other suites run on the latest schema. The messaging suite also needs RabbitMQ at `RABBITMQ_URL_TEST` (default `amqp://sixcode:sixcode@localhost:5672`). The worker communication suite runs a real worker with a scripted provider against RabbitMQ at `RABBITMQ_HOST` (default `localhost`, user `RABBITMQ_USER`/`RABBITMQ_PASS`), in a `sixcode-worker-communication-test` vhost it creates through the management API on port 15672 and deletes afterwards |
| `yarn test:e2e` | End-to-end tests: boots the whole API over HTTP and WebSockets and a worker, against the `DB_*_TEST` database (rebuilt) and RabbitMQ in a `sixcode-e2e-test` vhost created through the management API on port 15672. A stub stands in for the SixCode platform's `/auth/me`. The worker runs a program simulator, or real Judge0 with `E2E_PROVIDER=judge0` (start Judge0 first). Covers practice submissions from authoring to grading, cancellation and manual review, and a contest from publication to the live leaderboard and finalization |
| `yarn test:judge0` | Runs programs on the Judge0 at `JUDGE0_URL` through the adapter, then a submission through RabbitMQ, a worker and Judge0 into the `DB_*_TEST` database, in the `sixcode-pipeline-test` vhost (start Judge0 and RabbitMQ first). With `PIPELINE_EXTERNAL_WORKER=1` it leaves the jobs to a running worker on that vhost instead of its own |
| `yarn db:create` | Create the configured database if it does not exist |
| `yarn migration:generate` | Generate a migration from entity changes |
| `yarn migration:run` / `yarn migration:revert` | Apply or roll back migrations (`:prod` variants run from `dist/`) |
