import './feedShots.css'
import type { FeedLinePhoto } from '../domain/types'
import { FeedPhoto } from './FeedPhoto'
import { shownFeedPhotos } from './feedPhotoView'

/** Small read-only pictures of a feed (bag, container, feed). Tap one to see it bigger. Nothing shows when there are none. */
export function FeedShots({ photos }: { photos: FeedLinePhoto[] | null | undefined }) {
  const shown = shownFeedPhotos(photos)
  if (shown.length === 0) return null
  return (
    <span className="feed-shots feed-view-shots">
      {shown.map((photo) => (
        <FeedPhoto key={photo.slot} photo={photo} />
      ))}
    </span>
  )
}
