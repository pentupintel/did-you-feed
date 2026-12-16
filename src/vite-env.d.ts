/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
  readonly VITE_VAPID_PUBLIC_KEY?: string
  readonly VITE_BILLING_ENFORCE?: string
  readonly VITE_BARN_PAUSE?: string
  /** Public RevenueCat iOS SDK key. Not a secret. Absent on the website. */
  readonly VITE_REVENUECAT_IOS_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
