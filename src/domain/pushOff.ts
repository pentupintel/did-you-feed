export const PUSH_OFF_NOTE = 'Notifications are off on this phone.'
export const PUSH_ON_LABEL = 'Turn on notifications'
export const PUSH_OFF_LABEL = 'Turn off notifications'

export function pushToggleLabel(enabled: boolean): string {
  return enabled ? PUSH_OFF_LABEL : PUSH_ON_LABEL
}

/** This device only. Another phone, or another person, is a different endpoint. */
export function pushOffTarget(input: { endpoint?: string | null; userId?: string | null }): { endpoint: string; userId: string } | null {
  const endpoint = input.endpoint?.trim() ?? ''
  const userId = input.userId?.trim() ?? ''
  if (!endpoint || !userId) return null
  return { endpoint, userId }
}
