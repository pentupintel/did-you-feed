import { compare, hash } from 'npm:bcryptjs@3.0.3'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  RECOVERY_ATTEMPT_LIMIT,
  RECOVERY_BCRYPT_ROUNDS,
  RECOVERY_WINDOW_MS,
  generateRecoveryCode,
  recoveryAttemptStatus,
} from '../../../src/domain/recoveryCode.ts'

let dummyHash: Promise<string> | null = null

function unusedHash(): Promise<string> {
  if (!dummyHash) dummyHash = hash('unused-recovery-code', RECOVERY_BCRYPT_ROUNDS)
  return dummyHash
}

/** New code. The plaintext is returned once. Only the bcrypt hash is stored. */
export async function issueRecoveryCode(admin: SupabaseClient, userId: string): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  const code = generateRecoveryCode(bytes)
  const codeHash = await hash(code, RECOVERY_BCRYPT_ROUNDS)
  const { error } = await admin.from('recovery_codes').upsert({
    user_id: userId,
    code_hash: codeHash,
    created_at: new Date().toISOString(),
  })
  if (error) throw new Error('save')
  return code
}

export async function recoveryCodeMatches(code: string, codeHash: string | null): Promise<boolean> {
  const stored = codeHash || (await unusedHash())
  const match = await compare(code, stored)
  return Boolean(codeHash) && match
}

export function clientIp(req: Request): string {
  const header =
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip') ||
    req.headers.get('x-forwarded-for') ||
    ''
  const ip = header.split(',')[0]?.trim() || 'unknown'
  return ip.slice(0, 64)
}

export async function priorRecoveryAttempts(
  admin: SupabaseClient,
  username: string,
  ip: string,
): Promise<'ok' | 'locked'> {
  const since = new Date(Date.now() - RECOVERY_WINDOW_MS).toISOString()
  const [byName, byIp] = await Promise.all([
    admin.from('recovery_attempts').select('id', { count: 'exact', head: true }).eq('username', username).gte('created_at', since),
    admin.from('recovery_attempts').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('created_at', since),
  ])
  if (byName.error || byIp.error) throw new Error('count')
  return recoveryAttemptStatus({ username: byName.count ?? 0, ip: byIp.count ?? 0 })
}

export async function recordRecoveryAttempt(admin: SupabaseClient, username: string, ip: string): Promise<void> {
  const { error } = await admin.from('recovery_attempts').insert({ username, ip })
  if (error) throw new Error('attempt')
}

export { RECOVERY_ATTEMPT_LIMIT }
