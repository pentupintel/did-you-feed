/**
 * Per-barn switches for features that are still being tried in a few barns.
 * The switch is read-only inside the app. Only Did You Feed? admin tools turn it on,
 * by adding a row to barn_features. A barn with no row sees nothing new.
 */
export type BarnFeatureKey = 'pastures' | 'projects'

export interface BarnFeatures {
  pastures: boolean
  projects: boolean
}

export const NO_FEATURES: BarnFeatures = { pastures: false, projects: false }

/** Turn server rows into switches. Anything unknown or not exactly true stays off. */
export function featuresFromRows(rows: { feature?: unknown; enabled?: unknown }[] | null | undefined): BarnFeatures {
  const next: BarnFeatures = { ...NO_FEATURES }
  for (const row of rows ?? []) {
    if (row.enabled !== true) continue
    if (row.feature === 'pastures') next.pastures = true
    if (row.feature === 'projects') next.projects = true
  }
  return next
}
