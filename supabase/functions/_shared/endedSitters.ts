import { sittingOpen } from '../../../src/domain/sitterLogin.ts'

/** User ids in this barn whose sitter access has ended. A missing column sends everyone, as before. */
export async function endedSitterUserIds(
  admin: { from(table: string): { select(cols: string): { eq(col: string, value: string): { eq(col: string, value: string): { is(col: string, value: null): Promise<{ data: { user_id?: string | null; ends_at?: string | null }[] | null; error: { message?: string } | null }> } } } } },
  barnId: string,
  now: Date,
): Promise<Set<string>> {
  const { data, error } = await admin.from('members').select('user_id, ends_at').eq('barn_id', barnId).eq('role', 'sitter').is('removed_at', null)
  if (error || !data) return new Set()
  const ids = new Set<string>()
  for (const row of data) {
    if (!row.user_id) continue
    if (!sittingOpen(row.ends_at ? String(row.ends_at) : null, now)) ids.add(String(row.user_id))
  }
  return ids
}
