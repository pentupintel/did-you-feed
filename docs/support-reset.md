# Reset a barn owner's password

Use this only after you are sure the person asking is the barn owner. The app cannot do this for them when they have no email and have lost the recovery code.

## Check who they are

Ask for all of these, and match them to the barn before you change anything:

- The username they sign in with
- The barn name
- The animal names in that barn
- The helper usernames, if they added any
- Something recent: a chore they checked off, or about when they last used the app

Stop if the answers do not match. Do not send a new password or a new code.

## Set a temporary password or a new code

Run this on your own computer. Put the project URL and the service role key in the environment. Do not put the key in the command, in this repo, or in a screenshot.

```sh
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/support-reset.mjs password <username> <temp-password>
```

For an owner who has no email and needs a new recovery code:

```sh
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/support-reset.mjs code <username>
```

The code command prints the new code once. The old code stops working.

## Afterward

Tell them the temporary password or the new code one time. Ask them to sign in and, if they use a recovery code, to write the new one down. Do not save the code in the repository or in a shared note.
