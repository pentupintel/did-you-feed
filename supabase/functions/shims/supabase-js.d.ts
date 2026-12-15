// Loose on purpose. The function check catches syntax errors such as a const
// declared twice. It is not a second copy of the Supabase client types.
export type SupabaseClient = any

export function createClient(url: string, key: string): any
