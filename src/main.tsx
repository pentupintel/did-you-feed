import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/fredoka/latin-600.css'
import '@fontsource/fredoka/latin-700.css'
import '@fontsource/nunito/latin-600.css'
import '@fontsource/nunito/latin-700.css'
import '@fontsource/nunito/latin-800.css'
import './index.css'
import App from './App.tsx'
import { beginBuildCheck } from './data/buildGuard'
import { APP_VERSION } from './domain/feedback'
import { watchViewport } from './domain/viewport'
import { captureFirstTouch } from './data/signupSource'
import { startAnalytics } from './data/analytics'
import { bootNativeShell } from './native/boot'

bootNativeShell()
captureFirstTouch()
startAnalytics()
watchViewport()

void beginBuildCheck(APP_VERSION).then((gate) => {
  if (!gate.render) return
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
