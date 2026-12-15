# Did You Feed?

Everyone who helps, on the same page. See what each animal needs, what's already done, and who did it.

Round 1 works with no account. Round 2 adds a shared barn: the owner signs in, helpers each have a login, and sitter links need no account. One future subscription belongs to the barn, not to each person. Helpers and sitter links are unlimited. Copy `.env.example` to `.env.local` before `npm run dev`. Do not commit `.env.local`.

## What the owner does in Supabase

1. Open the Supabase project, then SQL Editor, then New query.
2. Open `supabase/migrations/20261202180000_round2.sql` from this project, copy the whole file, paste it, and run it. If it says `digest` does not exist, run `create extension if not exists pgcrypto with schema extensions;` and run the file again.
3. Authentication, Providers, Email: turn off “Confirm email” if you want the first sign-in to work immediately on the phone. Add the site address under URL Configuration once hosting exists (`https://your-site.vercel.app` and `http://127.0.0.1:43123`).
4. Do not put the service_role key in the app or in git.

## Phone alerts (after the SQL is in)

5. On your computer run `npx web-push generate-vapid-keys`. This is free.
6. Install the Supabase CLI and log in (`npx supabase login`), then from this folder `npx supabase link` to the project.
7. Set secrets (the private key never goes in the app):

```bash
npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com
```

8. Deploy the checker: `npx supabase functions deploy dispatch-alerts`.
9. Put the same public key in `.env.local` as `VITE_VAPID_PUBLIC_KEY` and in the host’s environment variables, then rebuild.
10. In the SQL editor, enable `pg_cron` and `pg_net` if they are not already on (Database, Extensions). Then schedule the function every 5 minutes with a request that uses the service role. Keep that key in the Supabase dashboard only. Project Settings, API shows it. A paste-ready example is in `supabase/schedule-alerts.sql`.

## Hosting (private until you publish)

11. Create a Vercel project from this Origin repo. Do not use a public “anyone on the internet” launch until you mean to.
12. Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and later `VITE_VAPID_PUBLIC_KEY`.
13. The repo includes `vercel.json` so the site opens on any path. Framework preset: Vite. Build command `npm run build`. Output `dist`.
14. After the first deploy, add that https address to Supabase Authentication, URL Configuration, as the Site URL and as a redirect URL.

## Run it

```bash
npm install
npm run dev
```

Open the address the dev server prints. On this machine that is usually http://127.0.0.1:43123

To try the installable build:

```bash
npm run build
npm run preview
```

## First visit

The app asks four short questions: your name, the barn, the horses, and when you feed. After that it opens on Today.

**Load a demo barn** fills in made-up horses (Maple, Cinder, Biscuit, Willow) and made-up people (Alex Morgan, Jordan Blake, Sam Ortiz). Nothing in the demo is a real person or a real horse.

## How a day works

Today is grouped Feeding, then Care, then Other, each one sorted by time. Overdue chores from the past week sit above that. Extras sit at the bottom and never count as overdue.

Tap a chore, then tap the red **Done** button. Feeding chores also have Water filled and Stalls cleaned switches. You can tap note chips, pick which horses you are marking, and say who checked.

If a new chore is due within 24 hours, it shows on Today by itself. Further out, check **Add to Today list now** to pin it, and **Also show on Calendar** if it should mark the month ahead.

**Upcoming** (on Today) lists the next three weeks. The red plus opens the same Add sheet.

The calendar uses a green dot when a past day was finished and a red dot for a missed day or something scheduled ahead. Tap a day for the history, including medication doses.

A temporary medication shows **Day X of Y**, logs the dose when you mark it done, and drops off after the last day.

## Saved on the phone

Everything is in IndexedDB in the browser. A service worker caches the app so it still opens offline. Each record has an id, timestamps, and a sync status of `local`, plus an outbox of changes. Round 2 can upload those rows without redesigning the screens. There is no server in this version.

## Add it to an iPhone home screen

Use the preview (or any https address), in Safari: Share, then Add to Home Screen. The icon is the red horse mark. iPhones only install a home-screen app from a secure address, so a plain http link on another computer will not install.

## Later, for the stores

The app is a normal web app: no popups, large tap targets, and safe-area padding. Capacitor can wrap the `dist` folder later. There are no accounts, payments, or analytics to configure.

## Checks

```bash
npm test
npm run build
```
