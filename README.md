# Alcovia tool layer

An HTTP service with the eight tools the Alcovia assistant can call. Every permission and business rule is enforced here, so the model never has to be trusted with them.

## Run

```bash
npm install
npm start            # API and console on http://localhost:3000
npm test             # 118 tests, Node 20+
```

Open `http://localhost:3000` for the developer console. You can pick any teen, parent or coach and call every tool through a form, run the backend test suite and see each result, save your own expected-outcome checks, read the action log and the tool reference, and reset the data. The console is a plain HTML/JS page in `public/`, served by the same process, so it has no build step.

Docker: `docker build -t alcovia-tools . && docker run -p 3000:3000 alcovia-tools`

Env vars (all optional): `PORT` (3000), `HOST` (0.0.0.0), `DATA_DIR` (`./data`), `ACTIONS_LOG_PATH` (`./actions_log.jsonl`), `RESET_TOKEN`, `DEV_CONSOLE` and `TEST_RUNNER`. When `RESET_TOKEN` is set, `POST /reset` requires an `X-Reset-Token` header. Leave it unset for the automated tests. `DEV_CONSOLE=false` turns off the console and its `/dev/*` helper endpoints. `TEST_RUNNER=false` turns off only the in-browser test run. The tool endpoints behave the same either way. `GET /health` is available for uptime checks.

## Layout

`src/access.js` holds every "who can see what" rule. `src/policy.js` holds the reschedule rules. `src/views.js` is the only place that decides which fields leave the service. Each tool in `src/tools/` has its description, its JSON schema (also served by `GET /tools` and validated with Ajv) and a small handler. `src/store.js` loads the data, cleans it up, and replays `actions_log.jsonl` on start-up, so a restart keeps earlier reschedules. `src/dev-console.js` and `src/suite-runner.js` serve the console. The runner spawns `node --test` with fixed arguments and a reporter in `scripts/`, allows one run at a time, and stops a run after 3 minutes.

## What I found in the data, and what I decided

| Finding | Decision |
|---|---|
| `S057` appears twice | Keep one copy; a warning is printed at start-up |
| `S007` and `S008` are stored in UTC (`Z`) | All times are compared as instants and returned in IST (`+05:30`). S007 is 11:30 IST today, 1.5 h after "now", so it can't be rescheduled |
| `S006` is in the past but still `scheduled`; the internal note says it happened | Its status is reported as `unconfirmed`, never `scheduled` or `completed`, and it is excluded from upcoming |
| `S009` is a future session that was cancelled | Not in `upcoming`; still visible when no status filter is given |
| `internal_note` holds private remarks (S012: "do not share with family") and a prompt injection (S010) | Internal notes are never returned to anyone, coaches included, because the brief's response shape has no notes field. Only `summary_for_family` is returned, as `summary` (empty becomes `null`). Phones, emails, `mentor_id` and `logged_by` are never returned either |
| Progress logs: `DD/MM/YYYY` dates (L006, L023, L042) and the lowercase id `st003` (L010) | Normalised. The slash dates are read day-first, which is unambiguous for L006 (17/12) and fits the rest of the file |
| L057 (18 Dec) says ST002's "Build the first prototype" is still pending, but the roadmap (updated 1 Dec) says `done` | That milestone is returned as `disputed`, with a `status_note` that cites the log |
| ST015 has no roadmap | `not_found` with a clear message, not an empty plan |
| ST011's name is `" aarav khanna"`; coach C02 has two Aaravs | Names are trimmed and capitalised. Name search returns every match so the model asks which one |
| F002/F017 (reschedule) and F003/F018 (refund) conflict | Only the newest version of a question is searchable |
| F020/F021 have `audience: internal` | Only coaches can see them |
| S068 is on 3 Jan, inside the winter break (F016) | Left as stored, because the data doesn't say whether it is a mistake. It can be moved out of the break but nothing can be moved in |
| ST013 is `paused` | Readable as normal, but its sessions can't be rescheduled |

## Rules and assumptions

- **Access.** A teen can act only for themselves, a parent only for linked children, a coach only for assigned students. A link must appear on both sides of the data. `caller_id` must exist for the given `role`. Unknown arguments, including an attempt to pass `caller_id` inside `args`, are rejected.
- **Which error code.** `forbidden` means the student exists but the caller isn't linked to them. `not_found` means the id doesn't exist. `invalid_request` covers bad arguments and business-rule refusals; the message explains which rule. `needs_clarification` is used when a parent with several children or a coach leaves out `student_id`, or a time has no timezone. Teens and single-child parents may leave out `student_id`. Each error code also maps to an HTTP status: 403, 404, 400 or 422.
- **Reschedule (F017, the newer FAQ).** The session must be `scheduled` and in the future. Both the old and the new start must be at least 12 h after "now". No session may start or end between 30 Dec and 3 Jan. The new time must not overlap the student's other scheduled sessions or the mentor's other bookings. A student can make at most 3 successful reschedules per calendar month (IST), counted from the action log. A new time without a timezone is never guessed.
- **Escalations** are for teens and parents. A coach creating a task for themselves makes no sense. `reason` is a free short label, so a label the model makes up is still accepted.
- **Idempotency.** An identical escalation or feedback from the same caller returns the existing record instead of logging a duplicate.
- **"Upcoming"** means scheduled and starting after "now". **"Past"** means starting at or before "now". "Now" always comes from `meta.json`.
- **FAQ search** is keyword scoring with light stemming and a few synonyms, such as "move" → reschedule and "Christmas" → break. Weak matches below half the top score are dropped, and no match returns an empty list rather than the closest guess.

## Tests

`test/` covers the samples exactly, cross-family and cross-coach access on every tool, a sweep for leaked notes and contact details, every data issue above, 19 reschedule refusals (each checked to leave the log empty), the monthly limit, restart replay, de-duplication, reset, the protocol (bad JSON, unknown tool, schema shape), and the console being off unless enabled. Removing the authorisation check makes 14 tests fail.
