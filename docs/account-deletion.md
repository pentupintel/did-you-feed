# Account deletion (build 128): what is removed, what is kept

*Draft for Caroline's attorney to review. This is a description of how the code behaves, not legal advice. Nothing here is live: the migrations, edge functions and cron are written and tested but **not applied / not deployed**.*

Files: `supabase/migrations/20261215150000_account_deletion.sql`, `supabase/migrations/20261215160000_deletion_purge.sql`, `supabase/functions/purge-deleted-accounts/index.ts`, `supabase/ops/20261215_cron_purge_deleted_accounts.sql`, `supabase/functions/delete-account/index.ts`, `src/screens/DeleteAccount.tsx`, `src/domain/accountDeletion.ts`.

## How it runs
1. In the app: Profile > **Delete my account** > read what happens > type DELETE > confirm. Back is on every step.
2. The edge function `delete-account` works out who is signed in from the login (the request carries only the typed word).
3. **Stripe first.** If the person is a primary owner with a live subscription it is stopped from charging again. If Stripe fails, the whole deletion stops and nothing else is changed.
4. The database function `delete_account_data(user)` does the soft deletes and removes login side data, in one transaction.
5. Helper logins that only belonged to a closed barn are banned.
6. The person's own login is signed out everywhere, then **banned and scrubbed**. The Auth user is never deleted: several tables (`barns.owner_id`, `members.user_id`, and more) are `ON DELETE CASCADE` from Auth, so deleting the login would erase barns.
7. The phone signs out and lands on the sign-in screen.
Every step is safe to run again if something fails halfway. A row in `account_deletions` with `auth_scrubbed_at` empty marks a half-finished deletion.

## Who gets what
| Person | What happens |
|---|---|
| **Helper, sitter, co-owner** | Their membership is marked removed (`removed_at`). The barn keeps running. Their login is banned and scrubbed. |
| **Primary owner** | The barn is soft-deleted (`barns.deleted_at`). Every member of the barn is marked removed, sitter links and open invites are revoked, helper/sitter logins that belong only to this barn are turned off and banned. Any live Stripe subscription is stopped first. The owner's login is banned and scrubbed. |
| **Person who is owner of one barn and helper in another** | Both of the above. |

## Removed (for good)
| Data | Table | How |
|---|---|---|
| Username (owner) | `owner_logins` | row deleted, so the username can be used again |
| Recovery email | `login_recovery_emails` | row deleted |
| Recovery code (hashed) | `recovery_codes` | row deleted |
| Push notification devices for this login | `push_subscriptions` | rows deleted (other people's devices are untouched) |
| Username lookups in the security log (includes IP address) | `recovery_attempts` | rows for the owner's username deleted |
| Feedback contact email/phone and browser string | `feedback.contact`, `feedback.user_agent` | set to empty (the message text stays, see below) |
| Login email address, display name, username in the Auth record | `auth.users` | email replaced with `deleted-<id>@deleted.didyoufeed.invalid`, name and username cleared from metadata, password replaced with a random one, account banned for 100 years, all sessions ended |
| Helper login username/email/name | `family_logins` | username emptied, email replaced with the same kind of placeholder, name set to "Deleted account", login marked disabled |

## Changed but kept (soft)
| Data | What changes |
|---|---|
| The barn (primary owner) | `barns.deleted_at` is set. Hidden from everyone. Alerts and pushes already skip deleted barns. |
| Members | `members.removed_at` is set. Row kept. The deleted person's own member row name becomes "Deleted account". |
| Their name on history in barns that keep running | Check-offs, journal notes, barn note "edited by", projects, project sign-ups, low-feed reports, and rides **linked to their login id** show "Former helper". Rows and content are kept. |
| Pending water reminders | marked deleted (`deleted_at`) |
| Sitter links, invites | marked revoked |

## Kept as is
| Data | Why / for how long |
|---|---|
| **All barn records of a barn closed through account deletion** (animals, chores, history, notes, events, rides, gear, photos in storage) | Hidden right away, then **permanently erased 90 days after the deletion** (see "The 90 day purge"). Until then they can be recovered by us on a request made in that window. |
| Barn records of a barn that is soft-deleted any other way, or still running | **Never touched by the purge.** |
| Their name inside the records of a barn that **keeps running** (check-offs, journal notes, rides, etc.) | Already changed to "Former helper" at deletion. The records stay with that barn. |
| Free-text names typed by owners (people roster, task assignee names, note bodies) in a **running** barn | Not linked to a login, so not found automatically. Erased only on an email request. |
| Feedback **message** text from **other** people about a purged barn | Product feedback. Only unlinked from the erased barn. May contain personal details if the person typed them. (The deleted person's own feedback is erased when their login is erased.) |
| `billing_archive` (Stripe customer id, subscription id, status, period end date, cancel flag; **no names, no emails, no card data, no amounts**) | Accounting record, written just before a barn is purged. Stripe keeps invoices and tax records under its own rules and we do not delete the Stripe customer. How long to keep this is for the accountant to confirm. |
| `account_deletions` and `deletion_purge_log` | Ids, timestamps and **counts only** (no names, emails, usernames). Proof that a deletion and a purge happened. Kept indefinitely. |
| An **anonymous login stub** (see below) | Only when a deleted person's login is still referenced by history in a barn that keeps running. It holds no email, name or username. |
| Hosting and database provider logs (Vercel, Supabase) | Outside the app. Their retention applies. |
| Vercel Web Analytics (page views) | Not linked to an account. |

## The 90 day purge (the one exception to "soft-delete only")
Approved by Caroline on Dec 15, 2026. Everything below is written and tested, **not applied / not deployed / not scheduled** until she approves each piece.

**What is erased, and when.** A barn is erased only when all of these are true: it was closed by the delete-account flow (it is recorded in `account_deletions` and its `deleted_at` equals that deletion's `requested_at`); it is more than 90 days old; and it has no live member. Each purge function re-checks this itself, so calling it by hand on any other barn does nothing.

**What it never touches:** a running barn; a barn soft-deleted any other way; a restored barn; a helper's rows in a barn that keeps running; Stripe itself.

**Order of work (daily, 08:15 UTC):**
1. Photos: every file under the barn's folder (and the folders of its sitter photo tickets) is removed through the Storage API, then checked. If any file is still there the barn is skipped and retried the next day. Nothing in the database is erased first.
2. Billing: `barn_billing` is copied to `billing_archive` (ids, status, dates only).
3. Database: one transaction removes the barn and all its rows (animals, chores, history, notes, events, rides, projects, gear, helpers, invites, sitter links, push devices, helper login rows, and the backup copy of meals). A failure undoes the whole transaction and it is retried.
4. Logins: the scrubbed login of the deleted owner, and helper logins that belonged only to that barn, are deleted from Auth, and only when nothing in a running barn still points at them. A login that is still referenced (for example a helper who was also a member of another barn, or whose name is on rides in a running barn) is **kept as an anonymous stub** with no email, name or username, and the decision is logged once.
5. The purge log records **counts only**.

**Safety switches.** Until the function secret `PURGE_ENABLED` is set to `true` the function only counts what is due. It runs on a daily schedule only after the cron SQL is run. It is safe to run twice.

**The earliest real purge** is 90 days after the first real deletion, so the first one is likely March 2027 or later. Test it with a throwaway account and the dry run first.

## Subscription handling
* **Chosen:** deleting cancels the Stripe subscription for the owner. A paid or trial subscription is set to end at the period end (no new charge). One that is already failing (past_due, unpaid, incomplete) is cancelled right away. The check happens against Stripe, not just our copy.
* **Fail closed:** if Stripe cannot be reached or refuses, nothing is deleted and the person sees a clear message. A deleted barn that is still billed is the outcome to avoid.
* **Decided (Caroline, Dec 15, 2026): no refund.** Deleting stops future charges. There is no refund for the unused part of the period already paid. The screen says this plainly, with the paid-through date when it is known.
* The owner can also cancel by hand first (Profile > Cancel subscription); the screen offers that.
* **Not covered yet (Phase 2):** Apple and Google in-app subscriptions cannot be cancelled by a server. When in-app purchase is added, the delete screen must tell those people to cancel in iPhone Settings / Google Play, or the app store keeps billing them.

## Known gaps / notes for the attorney
* A helper whose barn is **paused for billing** sees the "barn paused" screen and cannot reach Profile, so cannot delete in the app. The public page /delete-account and the email path still work.
* Re-sign-up with the same username is possible after an owner deletes (the username row is deleted). Helper usernames are freed because the login is disabled.
* The privacy policy needs the retention wording in `privacy-deletion-draft.md` (90 days, billing records, backups). Supabase may keep database backups for its own period; confirm how long and whether the policy should say so.
* A deleted owner can ask us by email to erase the barn sooner than 90 days; this is a manual step and is not built into the app.
* Anonymous login stubs (above) remain when a running barn still has history tied to that login.
* Data in the 90 day window can still be restored by us on request; after the purge it cannot.
* "By creating an account, you agree to the Terms of Service and Privacy Policy" was added to the create-account form. Confirm the wording.
