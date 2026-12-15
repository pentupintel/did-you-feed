import { careRefusalCopy } from '../domain/careRefusal'
import { canEditAnimalCare } from '../domain/memberAccess'
import { emptyUpsertDecision, type EmptyUpsert } from '../domain/syncWinner'
import { loadSnapshot } from './db'
import { isPermissionDenied } from './syncPlan'
import { supabase } from './supabase'

/** Read the row an empty upsert left behind and decide adopt, deny, or retry. */
export async function classifyEmptyWrite(
  table: string,
  id: string,
  localUpdatedAt: string | null,
): Promise<EmptyUpsert> {
  if (!supabase || !id) return 'retry'
  const looked = await supabase.from(table).select('updated_at').eq('id', id).maybeSingle()
  if (looked.error) {
    if (careRefusalCopy(looked.error) || isPermissionDenied(looked.error)) return 'deny'
    return 'retry'
  }
  const snap = await loadSnapshot()
  const serverUpdatedAt = looked.data?.updated_at ? String(looked.data.updated_at) : null
  return emptyUpsertDecision({
    localUpdatedAt,
    serverUpdatedAt,
    serverExists: looked.data != null,
    isOwnerOrCoOwner: canEditAnimalCare(snap.settings.role, snap.settings.coOwner),
  })
}
