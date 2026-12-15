import { useEffect, useState } from 'react'
import { signedNotePhoto } from '../data/notePhoto'
import { PhotoViewer } from './chrome'

/** Thumbnail for a note photo. Tap it to see the full picture. The phone copy shows until the barn copy is ready. */
export function NotePhoto({
  photoPath,
  photoDataUrl,
  sitterUrl,
}: {
  photoPath?: string | null
  photoDataUrl?: string | null
  sitterUrl?: string | null
}) {
  const [shared, setShared] = useState<string | null>(sitterUrl ?? null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (sitterUrl) {
      setShared(sitterUrl)
      return
    }
    if (!photoPath) {
      setShared(null)
      return
    }
    let cancel = false
    void signedNotePhoto(photoPath).then((url) => {
      if (!cancel) setShared(url)
    })
    return () => {
      cancel = true
    }
  }, [photoPath, sitterUrl])
  const src = shared || photoDataUrl
  if (!src) return null
  return (
    <>
      <button type="button" className="note-thumb" onClick={() => setOpen(true)} aria-label="View note photo">
        <img src={src} alt="" />
      </button>
      {open ? <PhotoViewer src={src} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
