/** One phone, one push. The same endpoint saved under several accounts is still one device. */
export function pushTargets<T extends { endpoint: string; userId?: string | null }>(
  subs: T[],
  options?: { excludeUserId?: string | null },
): T[] {
  const exclude = options?.excludeUserId?.trim() || ''
  const reporterEndpoints = new Set<string>()
  if (exclude) {
    for (const sub of subs) {
      if (sub.userId === exclude && sub.endpoint) reporterEndpoints.add(sub.endpoint)
    }
  }
  const seen = new Set<string>()
  const out: T[] = []
  for (const sub of subs) {
    if (!sub.endpoint) continue
    if (exclude && sub.userId === exclude) continue
    if (reporterEndpoints.has(sub.endpoint)) continue
    if (seen.has(sub.endpoint)) continue
    seen.add(sub.endpoint)
    out.push(sub)
  }
  return out
}
