import { useEffect, useState } from 'react'
import { signedAnimalPhoto, type AnimalPhotoSource } from '../data/animalPhoto'

/** Shared photo when the barn has one, otherwise the copy saved on this phone. */
export function useAnimalPhoto(animal: AnimalPhotoSource | null | undefined): string | null {
  const path = animal?.photoPath ?? null
  const local = animal?.photoDataUrl ?? null
  const [shared, setShared] = useState<string | null>(null)

  useEffect(() => {
    if (!path) {
      setShared(null)
      return
    }
    let cancel = false
    void signedAnimalPhoto(path).then((url) => {
      if (!cancel) setShared(url)
    })
    return () => {
      cancel = true
    }
  }, [path])

  return shared || local
}
