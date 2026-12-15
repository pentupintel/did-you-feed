# Phone notices

Caroline does these steps herself. Nothing here asks for the service role key or the database password, and neither of those goes into SQL.

The app calls `notify-barn` with the signed-in person's own login after a chore is marked done. Supabase checks that login before the function runs. Inside the function, Supabase already provides its service role so the function can read other people's subscriptions. You do not copy that key, paste it into SQL, or send it to anyone.

## 1. Generate the key pair on your computer

```bash
npx web-push generate-vapid-keys
```

You get a public key and a private key. The public key is safe to put in the app. The private key stays in Supabase Edge Function secrets.

## 2. Run the SQL

In the Supabase dashboard: SQL Editor, New query. Paste `supabase/migrations/20261202240000_push_subscriptions.sql` and run it.

That table stores each phone's notice subscription. People can only see and change their own rows.

## 3. Set the Edge Function secrets

Dashboard: Project Settings, then Edge Functions, then Secrets. Add these three. Do not add the service role key. It is already available to the function.

- `VAPID_PUBLIC_KEY` = the public key from step 1
- `VAPID_PRIVATE_KEY` = the private key from step 1
- `VAPID_SUBJECT` = `mailto:you@example.com` (your email)

Or, from this folder, after `npx supabase login` and `npx supabase link`:

```bash
npx supabase secrets set VAPID_PUBLIC_KEY=the-public-key VAPID_PRIVATE_KEY=the-private-key VAPID_SUBJECT=mailto:you@example.com
```

## 4. Deploy the function

Dashboard: Edge Functions, Deploy a new function, name it `notify-barn`, and use the file `supabase/functions/notify-barn/index.ts`.

Or:

```bash
npx supabase functions deploy notify-barn
```

Do not turn off JWT verification. The config in `supabase/config.toml` keeps it on.

## 5. Add the public key to Vercel

Vercel: Project, Settings, Environment Variables.

- Name: `VITE_VAPID_PUBLIC_KEY`
- Value: the same public key from step 1

Save it for Production (and Preview if you use preview links), then redeploy so the new build contains the key. The iPhone only offers **Turn on notifications** after that rebuild, and on iOS only from the Home Screen app.

## What you should see

On the iPhone: Share, Add to Home Screen, open the icon, Profile, **Turn on notifications**, allow. On the computer, mark a feeding done. The iPhone gets a notice such as `Sarah fed the horses ✓ — 7:02 PM` even if the app is closed. Tapping it opens Today. The person who marked it done does not get their own notice. A subscription the push service says is gone (404 or 410) is deleted.

WHO FED?? is unchanged. It still uses `dispatch-alerts` if you already scheduled that. This setup does not add a new SQL schedule and does not put a secret in SQL.
