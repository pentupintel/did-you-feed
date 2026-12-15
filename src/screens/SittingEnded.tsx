import { signOut } from '../data/remote'
import { sittingEndedMessage } from '../domain/sitterLogin'
import { BackButton, Wordmark } from '../ui/chrome'

export function SittingEnded({ barn, endedOn }: { barn: string; endedOn: string }) {
  return (
    <main className="ob">
      <div className="ob-scroll">
        <BackButton label="Back" onClick={() => void signOut().then(() => { location.hash = '' })} />
        <Wordmark large />
        <h1>{sittingEndedMessage(barn, endedOn)}</h1>
      </div>
    </main>
  )
}
