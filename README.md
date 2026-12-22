# Sixcode Learning — Backend

The API for the Sixcode learning platform. It serves the learning catalogue (paths, courses, modules, lessons, exercises), takes code submissions, tracks learner progress and runs coding contests.

Built with NestJS 12, TypeORM 1 and PostgreSQL.

## Getting started

Requirements: Node 22 or newer, Yarn 1, and PostgreSQL 16 or newer (or Docker).

```bash
yarn install
cp .env.example .env

docker compose up -d db     # or point the DB_*_DEV variables at your own Postgres
yarn db:create
yarn migration:run
yarn start:dev
```

- API: `http://localhost:3000/api/v1`
- Swagger: `http://localhost:3000/api/docs` (not served when `NODE_ENV=production`)
- Health: `GET /api/v1/health`

Database credentials are chosen by `NODE_ENV`: `development` reads `DB_*_DEV`, `test` reads `DB_*_TEST`, and `staging` and `production` read `DB_*`. Set `ENABLE_REPLICA=1` to send reads to the `DB_*_REPLICA` database, and `CHECK_SSL=1` to connect over SSL.

To run the API in Docker as well, use `docker compose --profile api up`.

## Project structure

```
src/
├── main.ts                  bootstrap: global prefix, validation, CORS, Swagger
├── app.module.ts
├── common/                  enums, pagination DTOs, response envelope, exception filter, decorators
├── database/
│   ├── index.ts             DbConnection: the DataSource (with optional read replica), shared by the app and the CLI
│   ├── config.ts            per-environment credentials (NODE_ENV) and replica settings
│   ├── create.ts            creates the database if it is missing
│   ├── models/              entities, one file per domain (*.models.ts)
│   └── migrations/
├── helpers/                 pagination and repository helpers
├── utils/                   logger, TypeORM logger, column transformers, enum helpers
└── modules/                 one folder per feature: *.module.ts, *.controller.ts, *.service.ts, dto/
```

| Module | Route | Responsibility |
|---|---|---|
| `learning-paths` | `/learning-paths` | Top-level learning tracks |
| `courses` | `/courses` | Courses in a path |
| `course-modules` | `/modules` | Modules in a course |
| `lessons` | `/lessons` | Lesson content |
| `exercises` | `/exercises`, `/exercises/:id/files` | Exercises and their starter files |
| `execution-profiles` | `/execution-profiles` | Runtime, limits and entry point for running code |
| `assessment-profiles` | `/assessment-profiles`, `/:id/test-cases` | How a submission is graded, and its test cases |
| `submissions` | `/submissions` | Learner code submissions |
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

**Learner identity.** Authentication is not built yet. Endpoints that act for a learner read the `x-learner-reference` header through the `@Learner()` decorator. When authentication is added, only that decorator needs to change.

**Entities.** Primary keys are UUIDs and timestamps are `timestamptz`. Enum columns are stored as `varchar` and guarded by a `CHECK` constraint generated from the TypeScript enum. Records that never change after they are written (execution jobs and results, assessment results, contest submissions and events) have no `updated_at`.

## Data model

The schema follows the initial ERD, with these changes:

- **Progress tracking** adds three tables:
  - `enrollments`: a learner's enrollment in a learning path, with its status, last activity and completion time.
  - `lesson_progress`: one row per learner and lesson (in progress or completed).
  - `exercise_progress`: one row per learner and exercise, with attempts, best score, best submission and the time it was passed.
- Course, module and path percentages are calculated when requested, from published content only, so they never go out of date. An enrollment is marked completed when its path reaches 100%.
- `json` columns are `jsonb`.
- `contest_exercise_scores` also has `created_at`.
- Delete rules:
  - Removing content cascades down the hierarchy.
  - An exercise that has submissions, or that is used in a contest, cannot be deleted, so learner history is kept.
  - An execution or assessment profile that an exercise uses cannot be deleted.

Not built yet: the execution worker, which would consume `execution_jobs` and write `execution_results`; assessment grading, which would write `assessment_results` and mark exercises as passed; and contest scoring and finalisation.

## Scripts

| Script | Purpose |
|---|---|
| `yarn start:dev` | Run with watch mode |
| `yarn build` / `yarn start:prod` | Compile to `dist/` and run it |
| `yarn lint` / `yarn format` | ESLint (with fixes) / Prettier |
| `yarn test` | Unit tests |
| `yarn db:create` | Create the configured database if it does not exist |
| `yarn migration:generate` | Generate a migration from entity changes |
| `yarn migration:run` / `yarn migration:revert` | Apply or roll back migrations (`:prod` variants run from `dist/`) |
