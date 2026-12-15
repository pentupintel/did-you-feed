export type BuildDecision = 'fresh' | 'reload' | 'stuck' | 'offline'

/** What to do with this copy. A failed lookup stays offline so the barn still opens. */
export function decideBuild(running: string, published: string | null, alreadyReloadedFor: string | null): BuildDecision {
  if (published == null || published.trim() === '') return 'offline'
  const live = published.trim()
  if (live === running) return 'fresh'
  if (alreadyReloadedFor === live) return 'stuck'
  return 'reload'
}

export function maySync(decision: BuildDecision): boolean {
  return decision === 'fresh' || decision === 'offline'
}

export function readBuildId(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const build = (body as { build?: unknown }).build
  return typeof build === 'string' && build.trim() ? build.trim() : null
}
