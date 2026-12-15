/**
 * Remove every stored file under a folder name (a barn id or a photo-ticket id) from one or more buckets.
 * The Storage API lists one folder level at a time, so this walks folders. Plain functions in, plain numbers out,
 * so it can be tested with an in-memory fake. Supabase blocks DELETE on storage.objects from SQL, so the purge goes through the API.
 */
export interface StorageEntry {
  name: string
  /** Files have an id. Folders come back with id null. */
  id: string | null
}

export type ListFn = (bucket: string, folder: string, offset: number) => Promise<StorageEntry[]>
export type RemoveFn = (bucket: string, paths: string[]) => Promise<void>

export const LIST_PAGE = 100
export const REMOVE_CHUNK = 100
const MAX_DEPTH = 12

/** A folder name must be a UUID. Anything else is refused, so a bad id can never widen the delete. */
export function isFolderId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export async function listObjectPaths(list: ListFn, bucket: string, folder: string, depth = 0): Promise<string[]> {
  if (depth > MAX_DEPTH) throw new Error('Storage folder is nested too deeply.')
  const found: string[] = []
  let offset = 0
  for (;;) {
    const page = await list(bucket, folder, offset)
    for (const entry of page) {
      const path = folder + '/' + entry.name
      if (entry.id) found.push(path)
      else found.push(...(await listObjectPaths(list, bucket, path, depth + 1)))
    }
    if (page.length < LIST_PAGE) break
    offset += page.length
  }
  return found
}

export interface FolderPurge {
  removed: number
  left: number
}

/** Delete everything under each folder in each bucket, then list again. left > 0 means do NOT erase the database rows yet. */
export async function purgeFolders(input: {
  buckets: string[]
  folders: string[]
  list: ListFn
  remove: RemoveFn
}): Promise<FolderPurge> {
  let removed = 0
  let left = 0
  for (const folder of input.folders) {
    if (!isFolderId(folder)) throw new Error('Refusing a folder that is not an id.')
    for (const bucket of input.buckets) {
      const paths = await listObjectPaths(input.list, bucket, folder)
      for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
        const chunk = paths.slice(i, i + REMOVE_CHUNK)
        await input.remove(bucket, chunk)
        removed += chunk.length
      }
      left += (await listObjectPaths(input.list, bucket, folder)).length
    }
  }
  return { removed, left }
}
