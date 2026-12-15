import { useState, type FormEvent } from 'react'
import { ANIMAL_CHOICES, type AnimalType } from '../domain/types'
import { setupStepLabel, installPlatform } from '../domain/install'
import { explicitBarnName, ownerSetupResume } from '../domain/ownerSetup'
import { usernameFromAccountEmail } from '../domain/ownerAccount'
import { ensureFeedingSchedule, loadSnapshot, type AnimalDraft } from '../data/db'
import { everydaySchedule, type FeedingSchedule } from '../data/feedingTimes'
import { FeedingScheduleEditor } from '../ui/FeedingSchedule'
import { connectBarn, signOut } from '../data/remote'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { markWelcomePending } from '../domain/welcomeNote'
import { BackButton, PhotoField } from '../ui/chrome'
import { plainTextField } from '../ui/plainField'
import { offerHomeScreenInstall } from '../native/shell'
import { runningInStoreApp } from '../native/runtime'
import { InstallGuide, browserInstallChoice, currentInAppBrowser, runningStandalone, saveInstallChoice, useInstallPrompt } from '../ui/InstallApp'
import { installSkipNote } from '../domain/install'
import { trackEvent } from '../data/analytics'

export function Onboarding() {
  const { snap, reload, finishOnboarding } = useBarn()
  const session = useAuthSession()
  const [offerInstall] = useState(() =>
    offerHomeScreenInstall({
      nativePlatform: runningInStoreApp(),
      standalone: runningStandalone(),
      choice: browserInstallChoice(),
    }),
  )
  const username = session.username || usernameFromAccountEmail(session.email)
  const resume = ownerSetupResume({
    offerInstall,
    ownerName: snap?.settings.ownerName,
    username,
    barnName: snap?.settings.barnName,
  })
  const [step, setStep] = useState(resume.step)
  const [confirmSkip, setConfirmSkip] = useState(false)
  const installPrompt = useInstallPrompt()
  const platform = installPlatform(typeof navigator === 'undefined' ? '' : navigator.userAgent)
  const inApp = currentInAppBrowser()
  const [name, setName] = useState(resume.name)
  const [barn, setBarn] = useState(() => explicitBarnName(snap?.settings.barnName))
  const [names, setNames] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [others, setOthers] = useState<AnimalDraft[]>([])
  const [kind, setKind] = useState<AnimalType>('chicken')
  const [kindName, setKindName] = useState('')
  const [animalName, setAnimalName] = useState('')
  const [flockCount, setFlockCount] = useState('')
  const [feed, setFeed] = useState('')
  const [supplements, setSupplements] = useState('')
  const [sitterNotes, setSitterNotes] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const [feeding, setFeeding] = useState<FeedingSchedule>(() => everydaySchedule('07:00', '17:00'))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [linkedBarnId, setLinkedBarnId] = useState<string | null>(null)

  function addHorse() {
    const clean = draft.trim()
    if (!clean) return
    setNames([...names, clean])
    setDraft('')
    setError('')
  }

  async function finish() {
    setBusy(true)
    setError('')
    try {
      await finishOnboarding({
        ownerName: name.trim(),
        barnName: barn.trim(),
        horseNames: names,
        others,
        morning: feeding.everyday[0] ?? '07:00',
        evening: feeding.everyday[1] ?? null,
      })
      await ensureFeedingSchedule(feeding)
      const linked = await connectBarn({ allowCreate: true })
      await reload()
      if (!linked.ok) {
        setError(linked.message)
        setBusy(false)
        return
      }
      const saved = await loadSnapshot()
      if (saved.settings.role !== 'helper' && saved.settings.barnId) {
        markWelcomePending(session.userId)
        trackEvent('onboarding_done', { horses: names.length, other_animals: others.length })
        setLinkedBarnId(saved.settings.barnId)
        setStep(6)
        setBusy(false)
        return
      }
      location.hash = '#/today'
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the barn.')
      setBusy(false)
    }
  }

  function advance(event: FormEvent) {
    event.preventDefault()
    if (step === 0 && confirmSkip) {
      saveInstallChoice('later')
      trackEvent('home_screen_skipped', { who: 'owner', in_app: inApp ?? 'none' })
      setConfirmSkip(false)
      setStep(1)
      return
    }
    if (step === 0) {
      void (async () => {
        if (installPrompt) {
          await installPrompt.prompt()
          const choice = await installPrompt.userChoice
          if (choice.outcome !== 'accepted') return
        }
        saveInstallChoice('added')
        setStep(1)
      })()
      return
    }
    if (step === 1) {
      if (!name.trim()) {
        setError('Add a name, even a nickname.')
        return
      }
      setError('')
      setStep(2)
      return
    }
    if (step === 2) {
      if (!barn.trim()) {
        setError('Give the place a name.')
        return
      }
      setError('')
      setStep(3)
      return
    }
    if (step === 3) {
      if (draft.trim()) {
        addHorse()
        return
      }
      if (names.length === 0) {
        setError('Add at least one horse.')
        return
      }
      setError('')
      setStep(4)
      return
    }
    if (step === 4) {
      setError('')
      setStep(5)
      return
    }
    if (step === 5) void finish()
  }

  return (
    <main className="ob">
      <form className="ob-form" onSubmit={advance}>
      <div className="ob-scroll">
      {step >= 1 && step < 6 ? (
        <BackButton
          label="Back"
          onClick={() => {
            if (step > 1) setStep(step - 1)
            else if (offerInstall) setStep(0)
            else void signOut()
          }}
        />
      ) : null}

      {step === 0 ? <InstallGuide platform={platform} inApp={inApp} /> : null}

      {step === 1 ? (
        <section className="ob-step">
          <p className="kicker">{setupStepLabel(1, offerInstall)}</p>
          <h1>What should we call you?</h1>
          <p>This name shows on the chores you check off. It is not a login.</p>
          <input
            className="field"
            value={name}
            autoComplete="name"
            placeholder="Your name"
            onChange={(event) => setName(event.target.value)}
          />
        </section>
      ) : null}

      {step === 2 ? (
        <section className="ob-step">
          <p className="kicker">{setupStepLabel(2, offerInstall)}</p>
          <h1>Name the barn</h1>
          <p>The pasture, the backyard, the one stall. Whatever you call home.</p>
          <input
            className="field"
            {...plainTextField}
            name="barn-title"
            id="barn-title"
            value={barn}
            placeholder="North gate"
            onChange={(event) => setBarn(event.target.value)}
          />
        </section>
      ) : null}

      {step === 3 ? (
        <section className="ob-step">
          <p className="kicker">{setupStepLabel(3, offerInstall)}</p>
          <h1>Who are the horses?</h1>
          <p>Horses come first. Photo, feed, and sitter notes can be filled in on each profile.</p>
          <div className="split">
            <input
              className="field"
              autoComplete="off"
              value={draft}
              placeholder="Horse name"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addHorse()
                }
              }}
            />
            <button type="button" className="btn-clay" onClick={addHorse}>
              Add
            </button>
          </div>
          <ul className="name-list">
            {names.map((horse, index) => (
              <li key={`${horse}-${index}`}>
                <span>{horse}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ${horse}`}
                  onClick={() => setNames(names.filter((_, item) => item !== index))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {step === 4 ? (
        <section className="ob-step">
          <p className="kicker">{setupStepLabel(4, offerInstall)}</p>
          <h1>Add other animals</h1>
          <p>Optional. Pigs are one animal. Chickens are one entry, not each bird. Horses, goats, and the others already here stay as they are.</p>
          <div className="chips">
            {ANIMAL_CHOICES.map((choice) => (
              <button
                type="button"
                key={choice.type}
                className={kind === choice.type ? 'chip on' : 'chip'}
                onClick={() => setKind(choice.type)}
              >
                {choice.label}
              </button>
            ))}
          </div>
          {kind === 'other' ? (
            <label className="field-wrap">
              <span>Kind of animal</span>
              <input className="field" autoComplete="off" name="animal-kind" value={kindName} placeholder="Donkey" onChange={(event) => setKindName(event.target.value)} />
            </label>
          ) : null}
          {kind === 'chicken' ? (
            <label className="field-wrap">
              <span>How many birds</span>
              <input className="field" inputMode="numeric" value={flockCount} placeholder="Optional" onChange={(event) => setFlockCount(event.target.value.replace(/[^\d]/g, ''))} />
            </label>
          ) : null}
          <PhotoField photo={photo} onChange={setPhoto} />
          <label className="field-wrap">
            <span>{kind === 'chicken' ? 'Flock name' : 'Name'}</span>
            <input className="field" autoComplete="off" value={animalName} placeholder={kind === 'chicken' ? 'Optional' : kind === 'horse' ? 'Henny' : ''} onChange={(event) => setAnimalName(event.target.value)} />
          </label>
          <label className="field-wrap">
            <span>Feed</span>
            <textarea className="field" rows={2} value={feed} placeholder="Layer pellets morning and evening" onChange={(event) => setFeed(event.target.value)} />
          </label>
          <label className="field-wrap">
            <span>Supplements</span>
            <textarea className="field" rows={2} value={supplements} placeholder="Optional" onChange={(event) => setSupplements(event.target.value)} />
          </label>
          <label className="field-wrap">
            <span>Sitter notes</span>
            <textarea
              className="field"
              rows={3}
              value={sitterNotes}
              placeholder="Close the coop at dusk. Count the hens."
              onChange={(event) => setSitterNotes(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn-clay"
            onClick={() => {
              if (!animalName.trim() && kind !== 'chicken') {
                setError('Add a name, or skip this step.')
                return
              }
              if (kind === 'other' && !kindName.trim()) {
                setError('Name the kind of animal.')
                return
              }
              setOthers([
                ...others,
                {
                  name: animalName.trim(),
                  type: kind,
                  typeLabel: kindName.trim(),
                  flockCount: kind === 'chicken' && Number(flockCount) > 0 ? Math.round(Number(flockCount)) : null,
                  feed,
                  supplements,
                  sitterNotes,
                  photoDataUrl: photo,
                },
              ])
              setAnimalName('')
              setFlockCount('')
              setFeed('')
              setSupplements('')
              setSitterNotes('')
              setPhoto(null)
              setKindName('')
              setError('')
            }}
          >
            Add this animal
          </button>
          <ul className="name-list">
            {others.map((animal, index) => (
              <li key={`${animal.name}-${index}`}>
                <span>
                  {animal.name}
                  <small> · {animal.type === 'other' ? animal.typeLabel || 'Other' : ANIMAL_CHOICES.find((choice) => choice.type === animal.type)?.label}</small>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ${animal.name}`}
                  onClick={() => setOthers(others.filter((_, item) => item !== index))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {step === 5 ? (
        <section className="ob-step">
          <p className="kicker">{setupStepLabel(5, offerInstall)}</p>
          <h1>When do you feed?</h1>
          <p>Stalls cleaned shows up as a switch when you mark a feeding done.</p>
          <FeedingScheduleEditor value={feeding} onChange={setFeeding} canWrite canDelete />
        </section>
      ) : null}

      {step === 6 && linkedBarnId ? (
        <section className="ob-step">
          <h1>The barn is ready</h1>
          <p>Morning and evening feedings are on Today. December is free, and no card is needed until January 1, 2027.</p>
          <button type="button" className="btn-red" onClick={() => { location.hash = '#/today' }}>
            Go to Today
          </button>
        </section>
      ) : null}
      </div>
      {step < 6 ? <div className="action-bar">
        {error ? <p className="hint warn">{error}</p> : null}
        {step === 0 && confirmSkip ? (
          <>
            <p className="hint">{installSkipNote(inApp)}</p>
            <button type="submit" className="btn-red">
              Skip for now
            </button>
            <BackButton label="Back" onClick={() => setConfirmSkip(false)} />
          </>
        ) : null}
        {step === 0 && !confirmSkip ? (
          <>
            <button type="submit" className="btn-red">
              {installPrompt ? 'Install app' : 'I added it'}
            </button>
            <button type="button" className="btn-quiet" onClick={() => setConfirmSkip(true)}>
              I'll do it later
            </button>
          </>
        ) : null}
        {step === 1 || step === 2 || step === 3 ? (
          <button type="submit" className="btn-red">
            Continue
          </button>
        ) : null}
        {step === 4 ? (
          <button type="submit" className="btn-red">
            {others.length === 0 ? 'Skip for now' : 'Continue'}
          </button>
        ) : null}
        {step === 5 ? (
          <button type="submit" className="btn-red" disabled={busy}>
            Start Today
          </button>
        ) : null}
      </div> : null}
      </form>
    </main>
  )
}
