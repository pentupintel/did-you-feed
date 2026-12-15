/** A typed display name. A username, or the Owner/Helper fallback, does not count. */
export function explicitDisplayName(value: string | null | undefined, username: string | null | undefined): string {
  const name = value?.trim() ?? ''
  if (!name) return ''
  const user = username?.trim() ?? ''
  if (user && name.toLowerCase() === user.toLowerCase()) return ''
  const lower = name.toLowerCase()
  if (lower === 'owner' || lower === 'helper') return ''
  return name
}

/** A barn title the owner typed. The placeholder "My barn" is not one. */
export function explicitBarnName(value: string | null | undefined): string {
  const name = value?.trim() ?? ''
  if (!name || name.toLowerCase() === 'my barn') return ''
  return name
}

/**
 * Where unfinished owner setup opens.
 * The home-screen step is 0 when this device still needs it.
 * Otherwise the first step without a typed answer: name, then barn, then horses.
 */
export function ownerSetupResume(input: {
  offerInstall: boolean
  ownerName?: string | null
  username?: string | null
  barnName?: string | null
}): { step: number; name: string } {
  const name = explicitDisplayName(input.ownerName, input.username)
  if (input.offerInstall) return { step: 0, name }
  if (!name) return { step: 1, name: '' }
  if (!explicitBarnName(input.barnName)) return { step: 2, name }
  return { step: 3, name }
}
