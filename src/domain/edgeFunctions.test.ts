import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

describe('edge functions', () => {
  it('typechecks every supabase function so a duplicate const cannot ship', () => {
    const output = execFileSync(
      process.execPath,
      ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.functions.json', '--noEmit', '--pretty', 'false'],
      { encoding: 'utf8' },
    )
    expect(output).toBe('')
  })
})
