import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { BackButton } from '../ui/chrome'
import { runningInStoreApp } from './runtime'

/**
 * Full-screen no-signal page for the store app. The website keeps its small banner.
 * Back dismisses it so a saved barn can still be used. Try again closes it once the signal is back.
 */
export function NativeOfflineGate() {
  const [offline, setOffline] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!runningInStoreApp()) return
    let removeNative = () => {}
    const mark = (down: boolean) => {
      setOffline(down)
      if (!down) setDismissed(false)
    }
    mark(typeof navigator !== 'undefined' ? !navigator.onLine : false)
    const onOff = () => mark(true)
    const onOn = () => mark(false)
    window.addEventListener('offline', onOff)
    window.addEventListener('online', onOn)
    void import('@capacitor/network')
      .then(async ({ Network }) => {
        const status = await Network.getStatus()
        mark(!status.connected)
        const handle = await Network.addListener('networkStatusChange', (next) => mark(!next.connected))
        removeNative = () => {
          void handle.remove()
        }
      })
      .catch(() => {
        /* the browser online/offline events still cover it */
      })
    return () => {
      window.removeEventListener('offline', onOff)
      window.removeEventListener('online', onOn)
      removeNative()
    }
  }, [])

  if (!runningInStoreApp() || !offline || dismissed) return null

  function retry() {
    const down = typeof navigator !== 'undefined' ? !navigator.onLine : true
    if (!down) {
      setOffline(false)
      setDismissed(false)
      return
    }
    setDismissed(false)
  }

  return createPortal(
    <main className="offline-screen" role="dialog" aria-modal="true" aria-label="No signal">
      <BackButton label="Back" onClick={() => setDismissed(true)} />
      <div className="offline-screen-body">
        <p className="kicker">Connection</p>
        <h1>No signal</h1>
        <p>
          This phone can't reach the barn right now. What you already saved is still here. New check-offs will sync when
          the signal comes back.
        </p>
        <button type="button" className="btn-red" onClick={retry}>
          Try again
        </button>
      </div>
    </main>,
    document.body,
  )
}
