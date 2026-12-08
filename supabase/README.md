# Cloud progress storage

`schema.sql` bootstraps the cloud tables for Firmware Academy. It is transactional
and can be reapplied: tables/indexes are preserved and policies/functions/triggers
are refreshed. This checkout had no pre-existing Supabase schema. If a deployment
already has tables with these names, inspect their columns/policies first;
`CREATE TABLE IF NOT EXISTS` does not upgrade an incompatible table definition.
Future structural changes should be separate, versioned SQL migrations.

## Apply

Use the project's **direct PostgreSQL connection** or Supabase session pooler
connection from the dashboard, as the database administrator (not an anon key).
Install a PostgreSQL client first if `psql --version` is unavailable.

```sh
# Supply the connection string through your secret manager/environment.
# Do not commit it or put a service-role key in browser code.
psql "$SUPABASE_DB_URL" -X --set=ON_ERROR_STOP=1 --file=supabase/schema.sql
```

The target must provide Supabase's `auth.users`, `auth.uid()`, `authenticated` and
`anon`. The schema does not change authentication or create test users. Applying
it grants CRUD only to `authenticated`; every table enables RLS. The owner and
service-role/admin connections can bypass RLS and must remain server-only.

No SQL has been executed against a real Supabase project as part of this change.

## Data contract

All timestamps are PostgreSQL `timestamptz`, exchanged as ISO-8601 UTC strings.
UUIDs are strings in the client. Set `user_id` to the signed-in user's auth UUID,
never an arbitrary ID from UI input.

| Table | Conflict key | Data |
| --- | --- | --- |
| `learning_progress` | `user_id,course_id` | Full `payload` JSONB snapshot; `updated_at` |
| `projects` | `id` | `user_id`, `name`, `profile_id`, `created_at`, `updated_at` |
| `project_files` | `project_id,path` | UTF-8 `contents` text and `updated_at`; ownership inherited from `projects` |
| `streaks` | `user_id` | Nullable `last_active_day` date, nonnegative integer `count`, `weekly` date array, `updated_at` |
| `daily_challenge_results` | `user_id,date_key,challenge_id` | Local calendar `date_key`, nonempty `challenge_id`, `completed_at` (defaults to `now()`), nonnegative integer `xp` |

`learning_progress.course_id` is `arduino-fundamentals` today. The JSON version is
the payload format, not a course identifier. The payload mirrors
`src/learning/types.ts` (`circuits` is optional in v1):

```json
{
  "version": 1,
  "lessonId": "lesson-id",
  "stepId": "step-id",
  "completedSteps": ["lesson-id/step-id"],
  "drafts": { "lesson-id/exercise-id": "void setup() {}\nvoid loop() {}" },
  "predictions": { "lesson-id/predict-id": "option-id" },
  "circuits": {}
}
```

Map keys are `lessonId/stepId`. Circuit map values retain the `CircuitDraft`
objects produced by the client. The server checks v1's top-level field shapes,
string completions and string-valued drafts/predictions, not lesson validity or
circuit internals. Unknown top-level fields survive in the winning snapshot.
Clients must decode/validate downloaded snapshots before use.

`projects.profile_id` maps to local `profileId` and the workbench environment;
`created_at` / `updated_at` map to epoch-millisecond `createdAt` / `updatedAt`
using `new Date(ms).toISOString()`. Keep an existing project's UUID on import.
Project files are individual `(project_id, path, contents)` rows, not a second
copy of project metadata. Deleting a project cascades to its files; deleting an
auth user cascades to their progress/projects/files/streak. Weekly entries are
calendar dates (`YYYY-MM-DD`), not UTC instants; use the same day boundary/time
zone on all clients.

### Daily challenge ledger

`daily_challenge_results` is append-only for authenticated owners: SELECT and INSERT
are owner-only under RLS; UPDATE/DELETE and anonymous access are not granted.
The composite PK covers owner/date reads; an owner/completion-time index covers
history. Auth-user deletion cascades. Unlike mutable snapshots, no `updated_at`
is needed: first insertion wins and `completed_at` never changes on replay.

Insert idempotently using `.upsert(row, { onConflict:
'user_id,date_key,challenge_id', ignoreDuplicates: true })` (`ON CONFLICT DO
NOTHING`), then SELECT the canonical rows. Never increment a separate XP counter.
The client derives XP once per date from the ledger and marks that local calendar
date as a streak hit. The same deterministic seven-day rotation applies to all
clients; changing a challenge ID mid-day is not supported.

Guests persist a date-keyed result map at
`firmware-academy:daily-challenge:v1`. Signed-in users use an isolated
`:account:<user UUID>` cache/outbox. Guest records are not implicitly imported or
mixed with another account. On sign-in, focus and reconnect the client fetches
results (including today) and retries unsynced account results with their original
completion timestamp. Offline completion is immediately available locally.

These are learning rewards verified in the browser simulator, not a trusted
anti-cheat service: RLS enforces ownership, not proof of execution or reward values.
Deploy this schema before enabling cloud challenge sync.

### Writes and conflicts

Use ordinary upserts with the conflict keys above, e.g. Supabase JS
`.from('learning_progress').upsert(row, { onConflict: 'user_id,course_id' })`.
A full snapshot and its **original mutation timestamp** must travel together:

- Inserts default `updated_at` (and project `created_at`) to server time if
  omitted. Updates/upserts **must send the client's mutation `updated_at`**.
  A normal SQL UPDATE that omits it retains the previous timestamp and is a tie,
  not a new write. Explicit `updated_at = NULL` asks the trigger for server time;
  use this only for fresh online edits with no offline timestamp to preserve.
- The greatest `updated_at` wins. On equal timestamps the existing server
  snapshot wins, making a retry idempotent. Do not replace the mutation time with
  upload time on a retry; that would incorrectly make an old snapshot newer.
- **Exception: `completedSteps` is always set-union**, even when the incoming
  snapshot is older or tied. The server deduplicates/sorts merged completions.
  Other fields (including the entire drafts/predictions/circuits maps) come from
  the winning full snapshot; they are not per-entry merged.
- A `BEFORE INSERT OR UPDATE` trigger does the progress comparison/union under
  the upsert's row lock. Concurrent writers therefore cannot lose completions
  or replace a newer stored snapshot with an older one. Metadata, files and
  streaks use per-row last-writer-wins, retaining the existing row on ties.
- A stale progress upload can add completions without advancing `updated_at`:
  poll/refetch by primary key, not solely with `updated_at > last_seen`. This
  timestamp represents the winning snapshot's mutation time, not a change feed.
- Read back the accepted row (`.select()` on the upsert, or a fresh SELECT).
  The returned payload can differ from the uploaded one. Merge it with any
  *still newer local edits* before applying it to the UI or local storage.

Client clocks affect last-writer-wins; this is not a server revision protocol.
Keep client clocks reasonably synchronized. Completion removal requires an
explicit reset/delete workflow; uploading an empty list will not clear it.
Deletes are owner-only and immediate, not timestamp-merged. Offline deletion
sync/resurrection prevention needs tombstones in a future migration; do not
interpret missing remote rows as instructions to erase local data.

## First-sign-in migration (client responsibility)

This change adds no client implementation and does not erase local storage.

1. After auth resolves, validate the local snapshots and read the user's cloud
   rows. Import `firmware-academy:learning:arduino:v1` into course
   `arduino-fundamentals`; import `firmware-academy:project-list` with files from
   `firmware-academy:project-files:<id>`; import streak data from
   `firmware-academy:streak:v1`.
2. Compare local/cloud mutation times; take the newer full progress snapshot
   and union `completedSteps` from both. Preserve timestamps through upload.
   Legacy progress/streak storage has no trustworthy mutation timestamp: treat
   it as older than an existing cloud row (e.g. use epoch time), retaining only
   its extra completions. If there is no cloud row, it can be imported intact.
   For project metadata use its existing epoch-millisecond timestamps; legacy
   files without their own time can use their parent project's time.
3. Upsert projects before their files (FK), then progress/streaks, and read back
   server results. The server repeats progress merge atomically to close the
   read/write race. Never replace a newer local snapshot with an older download.
4. Mark migration successful **per auth user** only after all writes succeed.
   Keep local data as a cache/recovery copy; failed/partial imports can retry
   safely with the same IDs and timestamps. Do not migrate one account's cache
   into a different account without explicit user intent.

## SQL verification snippet

`tests.sql` shows owner upsert/read, stale and tied writes, all-table ownership,
blocked cross-user writes and a cross-user read returning **zero rows** (RLS does
not raise an error for SELECT). It rolls back all data changes. For a disposable
Supabase test project, supply the UUIDs of **two existing auth users**:

```sh
psql "$SUPABASE_TEST_DB_URL" -X --set=ON_ERROR_STOP=1 \
  --set=owner_id="$TEST_OWNER_UUID" --set=other_id="$TEST_OTHER_UUID" \
  --file=supabase/tests.sql
```

Run it as an administrator allowed to `SET ROLE authenticated`; do not run the
fixture on production. No credentials or real users are embedded in the file.
Unauthenticated `anon`/PUBLIC access is additionally denied by explicit table
grant revocations (not merely by client filtering).
