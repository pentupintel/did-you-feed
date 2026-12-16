# Put Did You Feed? on your iPhone with Codemagic

This is the click path for the first TestFlight build. You do it on your Windows PC. You do not need a Mac. You do not type any of this into git, and you do not paste passwords into chat.

The iPhone app is a copy of the website files baked into the app. It is not a window that loads app.didyoufeed.com. Barn data still comes from the same place as the website.

Codemagic's free personal plan includes 500 minutes a month on a Mac mini. One iPhone build is often about 15 to 25 minutes. Do not turn on "start a build on every update," or a string of retries can use the month up. Start each build yourself.

Stay on a **personal** Codemagic account. The free minutes are not included if you create a team.

## Before you open Codemagic

Do these in Apple's sites first. The build cannot be installed until the app exists there.

### 1. Agreements

1. Open [App Store Connect](https://appstoreconnect.apple.com) and sign in with the Apple Developer account.
2. Open **Business** (sometimes called **Agreements, Tax, and Banking**).
3. If the **Paid Apps** agreement is waiting, open it and accept it. TestFlight will not take a build until that agreement is active. You do not have to turn on sales.

### 2. The app's ID

1. Open [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list).
2. Click the blue **+**.
3. Choose **App IDs**, then **App**. Continue.
4. Description: `Did You Feed?`
5. Bundle ID: choose **Explicit**, then type `com.didyoufeed.app`
6. Leave the extra capabilities off. Push notifications are a later step. Do not turn them on yet.
7. Continue, then **Register**.

### 3. The app record

1. Back in App Store Connect, open **Apps**.
2. Click **+**, then **New App**.
3. Platform: **iOS**.
4. Name: `Did You Feed?`
5. Primary language: English.
6. Bundle ID: `com.didyoufeed.app` (the one you just registered).
7. SKU: `didyoufeed`
8. User access: Full access.
9. Click **Create**.

You do not need screenshots, a description, or a privacy-policy URL for this first TestFlight build. You will need those later, before Apple reviews the app for the store.

### 4. TestFlight on your iPhone

On the iPhone, install Apple's **TestFlight** app from the App Store. Sign in with the same Apple ID you use for App Store Connect. You can do this now. The build will show up there after Codemagic finishes.

## Connect the code

1. Open [codemagic.io](https://codemagic.io) and sign up or sign in with GitHub. Use the GitHub user that can see the `pentupintel/did-you-feed` repository. Stay on the personal free plan.
2. Click **Add application**.
3. Choose **GitHub**, then the **did-you-feed** repository. If it is missing, click the GitHub settings link Codemagic shows and allow that repository.
4. Choose the project type that uses **codemagic.yaml** (not the Flutter workflow editor).
5. Codemagic reads `codemagic.yaml` from the repository. You should see two workflows: **iOS TestFlight** and **Android internal testing**. Do not start either one yet. A push to GitHub does not start them. An earlier automatic build that stopped because it looked for a group that is no longer used can be ignored. The iPhone workflow now uses only the group `didyoufeed_ios`.

## Add the App Store Connect API key

You already created this key. Codemagic needs the `.p8` file, the Key ID, and the Issuer ID. The name inside Codemagic must be exactly `Codemagic`, capital C, because the build file looks for that name.

1. In Codemagic, open your account settings (your avatar or the gear).
2. Open **Integrations**, then **Developer Portal** (App Store Connect).
3. Click **Connect** or **Add key**.
4. App Store Connect API key name: `Codemagic`
5. Issuer ID: paste the Issuer ID from App Store Connect. It is the UUID above the keys table at **Users and Access > Integrations > App Store Connect API**.
6. Key ID: paste the Key ID of the key you already made.
7. Upload the `.p8` file. If you already downloaded it once, use that file. Apple will not let you download the same key again. If the file is lost, make a new key in App Store Connect and upload that one instead. Name the new Codemagic entry `Codemagic` still.
8. Save.

Do not paste the `.p8` file into git, email, or a chat.

## The one extra file the iPhone build needs

Apple signing needs a private key that Codemagic can use to create a distribution certificate. Your PC can make it. This is not the `.p8` file.

1. Open **Command Prompt** (search for `cmd` in the Start menu).
2. Paste this and press Enter:

```
ssh-keygen -t rsa -b 2048 -m PEM -f %USERPROFILE%\Desktop\ios_distribution_private_key -q -N ""
```

3. On your Desktop you get two files. Open `ios_distribution_private_key` in Notepad. That is the one **without** `.pub` at the end.
4. Select everything, including the lines that say `BEGIN` and `END`. Copy it.
5. In Codemagic, open the **did-you-feed** application, then **Environment variables**.
6. If you do not already have a group named `didyoufeed_ios`, type that name in the group box and create it.
7. Variable name: `CERTIFICATE_PRIVATE_KEY`
8. Variable value: paste the Notepad text.
9. Turn on **Secret** (the lock). Add it to the group `didyoufeed_ios`.
10. Save.

Keep the Desktop file somewhere private if you want a backup, or delete it after Codemagic has saved it. Do not put it in the git repository.

Apple only allows a few distribution certificates. If a later build says you already have the maximum, delete an old unused distribution certificate in the Apple Developer site, or tell the person who made the others. Do not delete a certificate that another app is using.

## The two public website settings

The app has to know where to sign in. These are the same public values the live website already uses. They are not the service role key and not the database password.

1. Open the Vercel project for the live app, then **Settings**, then **Environment Variables**.
2. Copy the value of `VITE_SUPABASE_URL`.
3. Copy the value of `VITE_SUPABASE_ANON_KEY`. The name says anon. If you only see a `service_role` key, that is the wrong one. Stop and use the anon key from the Supabase dashboard instead: **Project Settings > API > Project URL** and **anon public**.
4. In Codemagic, on the same Environment variables page, open the group named `didyoufeed_ios`. That is the same group as the signing key. Do not create a second group for these.
5. Add `VITE_SUPABASE_URL` and paste the URL. You can mark it secret.
6. Add `VITE_SUPABASE_ANON_KEY` and paste the anon key. Mark it secret.
7. The group `didyoufeed_ios` should then hold `CERTIFICATE_PRIVATE_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`. Add `VITE_REVENUECAT_IOS_KEY` to that same group when you are ready to try Apple subscriptions. It is the public iOS SDK key from RevenueCat, not a secret. The iPhone build still runs if it is missing.
8. Do not add `VITE_BILLING_ENFORCE`. Left unset, billing stays as it is on the website.
9. Do not add a Stripe secret key, a VAPID private key, or the service role key.

## Start the first iPhone build

1. In the Codemagic app, choose the workflow **iOS TestFlight**.
2. Branch: the branch this file was added on (the pull request), or `main` after that pull request is merged.
3. Click **Start new build**. Do this only after `didyoufeed_ios` is saved with all three variables. Without that group the build stops immediately and says the variable group is unknown.
4. Wait. The log will say when it is fetching signing files, then building. A timeout in the log that says the job is still going just means it is not finished.
5. When it is green, Codemagic uploads the app to TestFlight. Processing on Apple's side often takes another 10 to 30 minutes.
6. On the iPhone, open TestFlight. The build appears for the Apple ID that owns the developer account. If it does not, in App Store Connect open the app, then **TestFlight**, and confirm your user is an internal tester.

The first time, Apple may show an export question. This project already answers that the app only uses normal secure web connections (HTTPS), not a custom encryption scheme.

## Android, when you are ready

The Android workflow builds a signed `.aab` file for Google Play internal or closed testing. It does not upload it for you. You download the file from the green build and upload it in Play Console.

### Make the keystore once

You will use this same file for every future Android release. If you lose it, you cannot update the app on Play. Keep a copy on a USB drive or in a password manager. Do not email it, and do not put it in git.

1. Install a free Java JDK if Command Prompt does not know `keytool`. [Eclipse Temurin 21](https://adoptium.net/temurin/releases/?version=21) is enough. Restart Command Prompt after installing.
2. Paste this and press Enter. It will ask you for a keystore password, then the same password again, then your name. You can press Enter through the city and organization questions. The last question asks if the details are correct. Type `yes`.

```
keytool -genkeypair -v -keystore %USERPROFILE%\Desktop\didyoufeed-release.jks -storetype JKS -keyalg RSA -keysize 2048 -validity 10000 -alias didyoufeed
```

3. Write down the password and the alias `didyoufeed`. The key password can be the same as the keystore password. If keytool asks for a separate key password, press Enter to reuse the keystore password, and use that same password for both Codemagic fields below.
4. Turn the file into one long line of text. In **PowerShell** (search for PowerShell):

```
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\Desktop\didyoufeed-release.jks")) | Set-Clipboard
```

That copies the text. It will look like a long string of letters and numbers.

5. In Codemagic Environment variables, create a group named `didyoufeed_android`. Leave the Supabase values in `didyoufeed_ios`. This new group is only the Android keystore.
6. Add these four. Mark every one **Secret**.

| Name | Value |
| --- | --- |
| `CM_KEYSTORE` | the long text you just copied |
| `CM_KEYSTORE_PASSWORD` | the keystore password |
| `CM_KEY_ALIAS` | `didyoufeed` |
| `CM_KEY_PASSWORD` | the key password (same as the keystore password if you pressed Enter) |

7. Move `didyoufeed-release.jks` off the Desktop into a folder you will not lose. Do not delete your only copy.

### Build it

1. Start the workflow **Android internal testing** the same way as the iPhone one.
2. When it is green, open the build and download the `.aab` under artifacts.
3. In [Google Play Console](https://play.google.com/console), open the Did You Feed? app (create it with package name `com.didyoufeed.app` if it is not there yet).
4. Open **Test and release**, then **Internal testing** (or **Closed testing**).
5. Create a release and upload the `.aab`.

Play still needs the account identity check and the phone check finished before a closed test can start. That part is in Play Console, not in Codemagic.

## If a build fails

- "Missing VITE_SUPABASE_URL" means `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing from the `didyoufeed_ios` group.
- "That return address is not allowed" will not come from these builds. The store app sends the live website address for Stripe. Stripe opens in Safari or Chrome, not inside the app page.
- Signing errors on the first iPhone build are usually a missing `CERTIFICATE_PRIVATE_KEY`, an API key that is not named `Codemagic`, or the Paid Apps agreement still waiting.
- Android "keystore was tampered with" means the password does not match the file you encoded.

Nothing in this setup deploys the website, changes the database, or starts a paid Codemagic plan.
