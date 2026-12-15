# Did You Feed? build 129: Need round bale

Built from build 128 (/workspace/dyf-build128/work). **Nothing deployed, no migration applied, no real data touched.**
Version: `did-you-feed-129` (public/version.json, APP_VERSION, service-worker cacheId). Patch: `build129.patch` (apply with `patch -p1` from the build 128 tree; dry run clean).

## What it does
- **Need round bale** button on Today next to Log a ride, Low on feed and Water on, shown only when the barn's switch is on (and the person can write).
- It is a new low-feed kind (`round_bale`), so it reuses everything Low on feed does: a chore titled "Need round bale" (care, alerts on, the Still open / WHO FED?? bell rows, goes away when checked off), one report to the `low-feed` function, the 30-minute quiet window, the immediate push to every subscribed phone, and the 24-hour "still open" nudge.
- Push: title **Need round bale**, body **Reported by Allison** (with fields: `Reported by Allison · Which field?: Back field`).
- Resolve: tapping the open chore (or Mark done / Missed) opens **Got round bale** with a visible Back and a Confirm, which checks the chore off. Done today reads "Got round bale".
- A second tap while one is open adds nothing and sends nothing (toast: "A round bale is already marked as needed.").
- **Switch** (off by default): Setup > Barn settings > "Need round bale button", owner or co-owner (same path as "Ask Water checked": a column on `barns`, written straight from the app).
- **Owner-named fields** (new scope), shown under the switch when it is on: up to **4** fields. Each is either **Type in** (plain text) or **Pick from a list** (the owner types the choices, comma separated, 2 to 8). Names and choices are limited to 30 characters, answers to 80.
- With **no fields**: the tap works exactly like Low on feed, no sheet. With fields: a sheet ("Need round bale", visible **Back**, every field optional, **Send alert** or **Skip and send**). Pick lists are one tap per answer, tap again to clear. Back sends nothing.
- Answers show: on the push, on the Today row ("Due Anytime · Which field?: Back field"), in the bell's WHO FED?? line and its Still open row, and are kept with the alert on the server.

## Files changed
App: `src/domain/lowFeedTask.ts` (new kind, title, label, push body), `roundBale.ts` (new: switch, fields, answers, copy), `gotFeed.ts`, `lowFeedDelivery.ts`, `alerts.ts` (answers in WHO FED?? line), `types.ts`; `src/data/lowFeed.ts` (sendRoundBale), `gotFeed.ts` (recordGotRoundBale), `db.ts`, `remote.ts` (save and read the switch and fields, send answers); `src/screens/Today.tsx`, `BarnSetup.tsx`; `src/App.tsx` (bell row); `src/ui/GotFeed.tsx`, `RoundBaleSheet.tsx` (new), `RoundBaleFields.tsx` (new); `src/index.css`; tests `build129.test.ts` (new) and one version line in `build128.test.ts`.
Server: `supabase/functions/low-feed/index.ts` (reads and stores answers, adds them to the push body), `supabase/migrations/20261215190000_round_bale_button.sql` (new).

## Migration needed: yes. `supabase/migrations/20261215190000_round_bale_button.sql` (NOT applied)
Safe to run twice. Changes no existing row.
```sql
alter table public.barns add column if not exists round_bale_button boolean not null default false;
alter table public.barns add column if not exists round_bale_fields jsonb not null default '[]'::jsonb;
-- constraint barns_round_bale_fields_ok: round_bale_fields is a JSON array of at most 4 items
-- guard_barn_co_owner() replaced: same rules as build 123, plus a co-owner may change round_bale_button / round_bale_fields
```
(The file has the full text, including the replacement trigger function. The live function was read first and matches the repo's version.) Answers need no column: they ride in the existing `low_feed_reports.picks` JSON as `{"kind":"round_bale","label":"Need round bale","answers":[{"label":"Which field?","value":"Back field"}]}` and as one line in the chore's notes so every phone shows them.

## SQL to turn it on for the Home barn only (run AFTER the migration; not applied)
Home = `2713bd6c-48fe-489b-a6d4-b728ad527411` (read-only query confirmed it exists, name "Home", not deleted).
```sql
update public.barns
set round_bale_button = true,
    round_bale_fields = '[{"label":"Which field?","choices":["Front field","Back field"]}]'::jsonb,
    updated_at = now()
where id = '2713bd6c-48fe-489b-a6d4-b728ad527411';
```
Every other barn and every new barn stays off (column default false). Plain button, no field, for Home instead: same update without the `round_bale_fields` line.

## Edge functions / push
- **low-feed**: redeploy needed (reads `answers`, stores them, adds them to the push body). The new kind itself comes from the shared `src/domain/lowFeedTask.ts`, which is bundled into the function.
- **dispatch-alerts**: redeploy needed too, only so the 24-hour "Need round bale is still open." nudge works (it uses the same shared file). Without it the nudge just doesn't fire for round bales.
- No change to push keys, cron, or subscriptions.

## Release order
1. Migration, 2. deploy low-feed + dispatch-alerts, 3. app deploy (build 129), 4. the Home update above. The app is safe if the migration is missing (it reads a missing column as off, no fields, and puts a toggle back if the server refuses it). An old (build 128) phone seeing a "Need round bale" chore treats it as an ordinary chore (done sheet, no alert). A build 129 phone against the old low-feed function would get a 400 and keep retrying the queued alert, so do the function deploy before the app.

## Tests and checks (all run here, mock data only)
- `tsc -b` clean; functions typecheck (`tsconfig.functions.json`) clean.
- `vitest`: **103 files, 625 tests passed** (598 before; 27 new). `npm run build` OK. oxlint: same 12 pre-existing hooks errors as build 128, nothing new.
- Browser run against a **fake backend** (Playwright, no network to Supabase): harness `/workspace/dyf-build129/harness/shots129.py`, results `res129.json`. Confirmed: 4 buttons each 85px wide with no clipping or horizontal scroll at 390x844; no-fields tap sends one report `{kind:"round_bale",picks:[]}` and no sheet; second tap sends nothing; sheet Back sends nothing and shows a visible Back; picking "Back field" + Send alert sends `answers:[{label:"Which field?",value:"Back field"}]`; Skip and send sends none; adding a pick list with one choice is refused; switching off hides the button; a barn with no column data shows no button; fonts Fredoka/Nunito; no "family" text.

## Screenshots (390x844, 2x) in /workspace/dyf-build129/shots/
- 1-today-four-buttons.png: Today with all four buttons
- 2-today-after-plain-tap.png: after a plain tap
- 3-sheet-pick-list.png, 4-sheet-picked.png: **Home's sheet**: "Which field?" with Front field / Back field
- 10-sheet-pick-and-typed.png: a pick list plus a typed field
- 7-settings-toggle-on.png, 8-settings-add-pick-list.png, 9-settings-two-fields.png: setting up fields
- 5-today-after-answer.png, 13-bell-open-round-bale.png: answers on Today and in the bell
- 11-today-switched-off.png: switch off

## Risks and notes
- **30-minute quiet window is barn-wide** (existing Low feed rule): if anyone sent a low-feed alert in the last 30 minutes, a round bale alert inside that window gets no push (the chore and bell still appear). It is the same behavior Low feed has; flag it if Allison needs bales to always push.
- The bell lists a chore only once it is overdue / the WHO FED?? timing hits (same as Low feed). An undated "Anytime" chore reads "was due … at Anytime" in that line (existing wording for undated chores).
- Calendar day view does not show the answers (Today, bell and push do).
- Guard function replacement is security sensitive; the new file keeps the live rules and only adds the two columns. Worth a read before applying.
- Quiet-hours, billing-paused and view-only barns behave like Low feed (the function refuses them).
- build128.test.ts had its version assertions bumped to 129 (they pin the current build).
- Not tested against a live barn, on a real phone, or with real push (by instruction).
