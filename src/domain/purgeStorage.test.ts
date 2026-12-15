import { describe, expect, it } from 'vitest'
import { isFolderId, listObjectPaths, purgeFolders, type ListFn, type RemoveFn, type StorageEntry } from './purgeStorage'

const BARN = '11111111-1111-4111-8111-111111111111'
const TICKET = '22222222-2222-4222-8222-222222222222'

/** An in-memory bucket. Keys are full paths. list() mimics Storage: one folder level, folders have id null. */
function fakeStorage(files: Record<string, string[]>, failRemove = false) {
  const store = new Map(Object.entries(files).map(([bucket, paths]) => [bucket, new Set(paths)]))
  const removeCalls: number[] = []
  const list: ListFn = async (bucket, folder, offset) => {
    const prefix = folder + '/'
    const seen = new Map<string, StorageEntry>()
    for (const path of store.get(bucket) ?? []) {
      if (!path.startsWith(prefix)) continue
      const rest = path.slice(prefix.length)
      const slash = rest.indexOf('/')
      if (slash === -1) seen.set(rest, { name: rest, id: 'f-' + path })
      else seen.set(rest.slice(0, slash), { name: rest.slice(0, slash), id: null })
    }
    return [...seen.values()].slice(offset, offset + 100)
  }
  const remove: RemoveFn = async (bucket, paths) => {
    removeCalls.push(paths.length)
    if (failRemove) return
    for (const path of paths) store.get(bucket)?.delete(path)
  }
  return { list, remove, store, removeCalls }
}

describe('purgeStorage', () => {
  it('only accepts uuid folder names', () => {
    expect(isFolderId(BARN)).toBe(true)
    expect(isFolderId('')).toBe(false)
    expect(isFolderId('../' + BARN)).toBe(false)
    expect(isFolderId(BARN + '/')).toBe(false)
    expect(isFolderId('*')).toBe(false)
  })
  it('walks nested folders and pages past 100 files', async () => {
    const many = Array.from({ length: 230 }, (_, i) => BARN + '/animals/a' + i + '.jpg')
    const fake = fakeStorage({ 'animal-photos': [...many, BARN + '/x.png'] })
    const paths = await listObjectPaths(fake.list, 'animal-photos', BARN)
    expect(paths).toHaveLength(231)
  })
  it('removes a barn folder and a ticket folder from every bucket, in chunks of 100, and touches nothing else', async () => {
    const other = '33333333-3333-4333-8333-333333333333'
    const fake = fakeStorage({
      'animal-photos': Array.from({ length: 150 }, (_, i) => BARN + '/p' + i + '.jpg').concat([other + '/keep.jpg']),
      notes: [TICKET + '/note.jpg', other + '/keep2.jpg'],
      'feed-photos': [],
    })
    const result = await purgeFolders({ buckets: ['animal-photos', 'notes', 'feed-photos'], folders: [BARN, TICKET], list: fake.list, remove: fake.remove })
    expect(result).toEqual({ removed: 151, left: 0 })
    expect(Math.max(...fake.removeCalls)).toBeLessThanOrEqual(100)
    expect([...(fake.store.get('animal-photos') ?? [])]).toEqual([other + '/keep.jpg'])
    expect([...(fake.store.get('notes') ?? [])]).toEqual([other + '/keep2.jpg'])
  })
  it('reports files left when removal did not work, so the database rows are NOT erased', async () => {
    const fake = fakeStorage({ notes: [BARN + '/a.jpg', BARN + '/b.jpg'] }, true)
    const result = await purgeFolders({ buckets: ['notes'], folders: [BARN], list: fake.list, remove: fake.remove })
    expect(result.left).toBe(2)
  })
  it('refuses a folder that is not an id before touching anything', async () => {
    const fake = fakeStorage({ notes: ['a/b.jpg'] })
    await expect(purgeFolders({ buckets: ['notes'], folders: ['a'], list: fake.list, remove: fake.remove })).rejects.toThrow()
    expect(fake.removeCalls).toEqual([])
  })
  it('an empty barn is fine', async () => {
    const fake = fakeStorage({ notes: [] })
    expect(await purgeFolders({ buckets: ['notes'], folders: [BARN], list: fake.list, remove: fake.remove })).toEqual({ removed: 0, left: 0 })
  })
})
