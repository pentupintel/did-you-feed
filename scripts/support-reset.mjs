// Manual password help for a barn owner. Run this yourself. It is not part of the app.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/support-reset.mjs code <username>
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/support-reset.mjs password <username> <temp-password>
//
// The service key stays in the environment. Do not pass it as an argument and do not commit it.
import { createClient } from '@supabase/supabase-js'
import { hash } from 'bcryptjs'

// Same alphabet and 10 bcrypt rounds as src/domain/recoveryCode.ts.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generateRecoveryCode(bytes) {
  let bits = 0n
  for (let i = 0; i < 8; i++) bits = (bits << 8n) | BigInt(bytes[i] ?? 0)
  bits >>= 4n
  let raw = ''
  for (let i = 11; i >= 0; i--) raw += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)]
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`
}

const [command, username, tempPassword] = process.argv.slice(2)
const url = process.env.SUPABASE_URL ?? ''
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''

if (!url || !serviceKey) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.')
  process.exit(1)
}
if ((command !== 'code' && command !== 'password') || !username) {
  console.error('Use: node scripts/support-reset.mjs code <username>')
  console.error('  or: node scripts/support-reset.mjs password <username> <temp-password>')
  process.exit(1)
}

const clean = username.trim().toLowerCase()
if (!/^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/.test(clean)) {
  console.error('That username does not look right.')
  process.exit(1)
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
const { data: login, error } = await admin.from('owner_logins').select('user_id, email').eq('username', clean).maybeSingle()
if (error) {
  console.error('Could not look up that username.')
  process.exit(1)
}
if (!login?.user_id) {
  console.error('No owner account uses that username.')
  process.exit(1)
}

if (command === 'password') {
  if (!tempPassword || tempPassword.length < 8 || tempPassword.length > 72) {
    console.error('The temporary password needs 8 to 72 characters.')
    process.exit(1)
  }
  const updated = await admin.auth.admin.updateUserById(String(login.user_id), { password: tempPassword })
  if (updated.error) {
    console.error('Could not set the password.')
    process.exit(1)
  }
  console.log(`Password updated for ${clean}. Tell them once, then have them sign in and change it.`)
  process.exit(0)
}

const bytes = crypto.getRandomValues(new Uint8Array(8))
const code = generateRecoveryCode(bytes)
if (!ALPHABET.includes(code[0] ?? '')) {
  console.error('Could not make a code.')
  process.exit(1)
}
const codeHash = await hash(code, 10)
const saved = await admin.from('recovery_codes').upsert({
  user_id: login.user_id,
  code_hash: codeHash,
  created_at: new Date().toISOString(),
})
if (saved.error) {
  console.error('Could not save the recovery code.')
  process.exit(1)
}
console.log(`Recovery code for ${clean}: ${code}`)
console.log('The previous code no longer works. Send this code once and do not store it in the repo.')
