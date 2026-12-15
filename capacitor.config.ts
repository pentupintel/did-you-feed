import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Bundled store shell. The web files are copied into the app.
 * Do not point this shell at the live website.
 */
const config: CapacitorConfig = {
  appId: 'com.didyoufeed.app',
  appName: 'Did You Feed?',
  webDir: 'dist',
  backgroundColor: '#F1D3B2',
  server: {
    androidScheme: 'https',
    errorPath: 'offline.html',
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#F1D3B2',
    preferredContentMode: 'mobile',
  },
  android: {
    backgroundColor: '#F1D3B2',
  },
  plugins: {
    // Edge functions only allow the live site's Origin. Native HTTP skips that
    // browser check. The billing call still sends the live site as its return address.
    CapacitorHttp: {
      enabled: true,
    },
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 400,
      backgroundColor: '#F1D3B2',
      showSpinner: false,
    },
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',
    },
  },
}

export default config
