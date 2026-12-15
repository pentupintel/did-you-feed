/** Stops iOS and password managers treating a chore title as a person's name. */
export const plainTextField = {
  autoComplete: 'off',
  autoCapitalize: 'sentences',
  autoCorrect: 'on',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-form-type': 'other',
} as const
