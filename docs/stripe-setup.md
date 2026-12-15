# Stripe test billing

Caroline does these steps herself. This connects Did You Feed? to the Stripe **test** account `acct_1UiJPhIvj0iKgrt5` (livemode false). Nothing here asks for the Supabase database password or the `service_role` key. Do not send those to anyone, and do not paste them into SQL or into git.

The code looks up the monthly price by the lookup key `did_you_feed_monthly`. It does not hardcode a price id. The customer portal session sends configuration `bpc_1UibyKREJ8XJ1FFt5V7S65JS` (`STRIPE_PORTAL_CONFIGURATION` in `src/domain/billing.ts`). An older note named `bpc_1UiNbQIvj0iKgrt5nEEqGQrD` and `price_1UiNbLIvj0iKgrt5dgth23xM`; those ids are not what the functions send. The secret key is not in the repo. The code does not name a Stripe account id. Use the secret key for the Did You Feed? account `acct_1UiJPhIvj0iKgrt5`.

Cancel subscription opens that same portal on Stripe's cancel step (`flow_data[type]=subscription_cancel`). Stripe must allow customers to cancel on configuration `bpc_1UibyKREJ8XJ1FFt5V7S65JS`. This app does not change that setting.

## 1. Run the SQL

In the Supabase dashboard: SQL Editor, New query. Paste `supabase/migrations/20261203020000_barn_billing.sql` and run it.

That creates `barn_billing`. A signed-in member can read the row for their own barn. The browser cannot insert, update, or delete it. The Edge Functions write it with the service role Supabase already injects. You do not copy that key.

## 2. Paste the Stripe test secret into Edge Function secrets

Use the Stripe **test** secret key (`sk_test_...`) from the Stripe dashboard for account `acct_1UiJPhIvj0iKgrt5`. Developers, API keys, Secret key. Reveal it there. Do not put it in `.env.local`, Vercel, or chat.

Dashboard: Project Settings, then Edge Functions, then Secrets. Add these three. Do not add the service role key. It is already available to the functions.

- `STRIPE_SECRET_KEY` = the `sk_test_...` key
- `STRIPE_WEBHOOK_SECRET` = you fill this in step 4, after Stripe shows the signing secret (`whsec_...`)
- `APP_ORIGINS` = the exact site origins, comma-separated, no paths. Include the live site and the local app, for example `https://your-site.vercel.app,http://127.0.0.1:43123,http://localhost:43123`

Or, from this folder, after `npx supabase login` and `npx supabase link`:

```bash
npx supabase secrets set STRIPE_SECRET_KEY=sk_test_... APP_ORIGINS=https://your-site.vercel.app,http://127.0.0.1:43123
```

Add `STRIPE_WEBHOOK_SECRET` the same way after step 4. Leave `VITE_BILLING_ENFORCE` unset or `false` in the app. Caroline's current barn has no billing row and stays fully usable.

## 3. Deploy the three functions

`supabase/config.toml` keeps login required for checkout and the portal. The webhook does not use a Supabase login. Stripe signs the body instead.

```bash
npx supabase functions deploy create-checkout-session
npx supabase functions deploy create-portal-session
npx supabase functions deploy stripe-webhook --no-verify-jwt
```

If you deploy from the dashboard instead, turn **off** "Enforce JWT verification" for `stripe-webhook` only. Leave it on for `create-checkout-session` and `create-portal-session`.

## 4. Add the webhook in Stripe

Stripe dashboard, test mode: Developers, Webhooks, Add endpoint.

Endpoint URL (replace `<project-ref>` with the Reference ID from Supabase Project Settings, General):

```text
https://<project-ref>.supabase.co/functions/v1/stripe-webhook
```

Events to send:

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_failed`
- `invoice.paid`

After you create the endpoint, reveal its signing secret and set `STRIPE_WEBHOOK_SECRET` to that `whsec_...` value (step 2). Then send a test event from Stripe. A 400 means the secret does not match. A 200 means the function accepted it.

## What you should see

A new barn, after setup, shows **Start your free month**. That opens Stripe Checkout in test mode. A card is collected. A signup before January 1, 2027 (Eastern) is not charged until then (`trial_end` 1798779600). Checkout success returns to Today. Cancel returns to Profile.

Profile, **Billing**, opens the customer portal for the owner.

A barn whose subscription is `past_due`, `unpaid`, `canceled`, or `incomplete` can still look through history. Check-offs and edits stay off, with a banner. The owner gets **Fix billing**. A barn with no billing row, including the current test barn, stays fully usable while `VITE_BILLING_ENFORCE` is not `true`.

Use Stripe test card `4242 4242 4242 4242`. Do not switch the Stripe account to live mode for this setup.
