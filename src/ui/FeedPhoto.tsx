import { useEffect, useState } from 'react'
import { signedFeedPhoto } from '../data/feedPhoto'
import { PhotoViewer } from './chrome'

/** A feed photo. Tap a picture to enlarge it. An empty slot can take a new photo. */
function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M8.2 7.2 9.4 5.6A1.4 1.4 0 0 1 10.6 5h2.8a1.4 1.4 0 0 1 1.2.6l1.2 1.6H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9.2a2 2 0 0 1 2-2h2.2z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12.6" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

export function FeedPhoto({
  photo,
  onPick,
}: {
  photo: { dataUrl: string | null; path: string | null } | null
  onPick?: (dataUrl: string | null) => void
}) {
  const [shared, setShared] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!photo?.path) {
      setShared(null)
      return
    }
    let cancel = false
    void signedFeedPhoto(photo.path).then((url) => {
      if (!cancel) setShared(url)
    })
    return () => {
      cancel = true
    }
  }, [photo?.path])
  const src = photo?.dataUrl || shared || null
  function choose(file: File | undefined) {
    if (!file || !onPick) return
    const reader = new FileReader()
    reader.onload = () => onPick(String(reader.result))
    reader.readAsDataURL(file)
  }
  return (
    <div className="feed-shot">
      {src ? (
        <button type="button" className="feed-shot-open" onClick={() => setOpen(true)} aria-label="View photo">
          <img src={src} alt="" />
        </button>
      ) : onPick ? (
        <label className="feed-shot-add">
          <CameraIcon />
          <input
            type="file"
            accept="image/*"
            aria-label="Add a photo"
            onChange={(event) => {
              choose(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </label>
      ) : null}
      {src && onPick ? (
        <button type="button" className="feed-shot-x" onClick={() => onPick(null)} aria-label="Remove photo">
          ×
        </button>
      ) : null}
      {open && src ? <PhotoViewer src={src} onClose={() => setOpen(false)} /> : null}
    </div>
  )
}
