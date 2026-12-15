import { useEffect, useState } from 'react'
import { featuresFromRows, NO_FEATURES, type BarnFeatures } from '../domain/barnFeatures'
import { supabase } from './supabase'

const KEY = 'dyf-barn-features'
const EVENT = 'dyf-barn-features'

function read(barnId: string | null | undefined): BarnFeatures {
  if (!barnId) return NO_FEATURES
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Partial<BarnFeatures>>
    const row = all[barnId]
    return { pastures: row?.pastures === true, projects: row?.projects === true }
  } catch {
    return NO_FEATURES
  }
}

function write(barnId: string, value: BarnFeatures): void {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, BarnFeatures>
    all[barnId] = value
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Storage is full or blocked. The switches stay off until the next read works.
  }
  window.dispatchEvent(new Event(EVENT))
}

/**
 * Read this barn's switches. A read the barn is not allowed to make, or a table that is not there,
 * means everything stays off. A network failure keeps the last answer.
 */
export async function pullBarnFeatures(barnId: string): Promise<BarnFeatures> {
  if (!supabase) return read(barnId)
  const { data, error } = await supabase.from('barn_features').select('feature, enabled').eq('barn_id', barnId)
  if (error) {
    const gone = /barn_features|schema cache|does not exist|permission denied|42P01|42501/i.test(`${error.message ?? ''} ${error.code ?? ''}`)
    if (gone) {
      write(barnId, NO_FEATURES)
      return NO_FEATURES
    }
    return read(barnId)
  }
  const next = featuresFromRows(data)
  write(barnId, next)
  return next
}

/** The switches for this barn. Members can look, never change. */
export function useBarnFeatures(barnId: string | null | undefined): BarnFeatures {
  const [value, setValue] = useState(() => read(barnId))
  useEffect(() => {
    setValue(read(barnId))
    const onChange = () => setValue(read(barnId))
    window.addEventListener(EVENT, onChange)
    return () => window.removeEventListener(EVENT, onChange)
  }, [barnId])
  return value
}
