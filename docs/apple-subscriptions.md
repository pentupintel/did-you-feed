# Apple subscriptions (not live yet)

This is for review. Nothing here is deployed. The website still uses Stripe. The iPhone app uses Apple subscriptions through RevenueCat, and only after you add the key and turn the webhook on yourself.

## What you add

Names only. Do not paste the values into git or chat.

In the Codemagic group `didyoufeed_ios`:

- `VITE_REVENUECAT_IOS_KEY` — the public iOS SDK key from RevenueCat (Project, API keys, the iOS app `com.didyoufeed.app`). It is safe to put in the app. It is not the secret key.

In Supabase, when you later choose to deploy the function (not now):

- `REVENUECAT_WEBHOOK_SECRET` — a long random string you make up. Edge Function secret. The iPhone app never sees it.

## RevenueCat webhook

Do this only when you deploy `revenuecat-webhook` and run the migration `supabase/migrations/20261216120000_app_store_billing.sql`. Until then, leave the webhook off.

1. RevenueCat, Project, Integrations, Webhooks, Add.
2. URL: `https://<your-project-ref>.supabase.co/functions/v1/revenuecat-webhook`
3. Authorization header: the same text you saved as `REVENUECAT_WEBHOOK_SECRET`. You can type it as `Bearer <that string>` or as the string alone. The function accepts either.
4. Leave Stripe events out of this webhook if RevenueCat lets you filter. If a Stripe event arrives anyway, the function ignores it. Apple and Google store events update the barn. The Test Store product `monthly` is accepted so a sandbox check can mark a barn paid.
5. The purchase is stored against the barn id, not the person's login.

## What Apple review needs

A screenshot of the subscribe screen: price, "unlimited animals and helpers", Restore Purchases, the renewal and cancel wording, and the Terms and Privacy links. A 390 by 844 iPhone shot of that screen is the one to attach. The reviewer also needs a sandbox Apple ID that can buy `didyoufeed_barn_monthly`, and a note that subscriptions are sold in the app, not on the website.
