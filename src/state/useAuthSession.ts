import { useEffect, useState } from 'react'
import { supabase } from '../data/supabase'

export interface AuthSessionState {
  status: 'loading' | 'in' | 'out'
  email: string | null
  userId: string | null
  username: string | null
  name: string | null
}

function identity(user: { id?: string; email?: string | null; user_metadata?: Record<string, unknown> } | null | undefined): AuthSessionState {
  if (!user?.id) return { status: 'out', email: null, userId: null, username: null, name: null }
  const meta = user.user_metadata ?? {}
  return {
    status: 'in',
    email: user.email ?? null,
    userId: user.id,
    username: typeof meta.username === 'string' ? meta.username : null,
    name: typeof meta.name === 'string' ? meta.name : null,
  }
}

/** The Supabase session, including one restored from this phone after a reload. */
export function useAuthSession(): AuthSessionState {
  const [state, setState] = useState<AuthSessionState>({ status: 'loading', email: null, userId: null, username: null, name: null })

  useEffect(() => {
    if (!supabase) {
      setState({ status: 'out', email: null, userId: null, username: null, name: null })
      return
    }
    let live = true
    void supabase.auth.getSession().then(({ data }) => {
      if (!live) return
      setState(data.session?.user ? { ...identity(data.session.user), status: 'in' } : { status: 'out', email: null, userId: null, username: null, name: null })
    })
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setState(session?.user ? identity(session.user) : { status: 'out', email: null, userId: null, username: null, name: null })
    })
    return () => {
      live = false
      data.subscription.unsubscribe()
    }
  }, [])

  return state
}
