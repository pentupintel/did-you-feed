import { useEffect, useState } from 'react'
import { canCancelBilling, canEditAnimalCare, canManageBarn } from '../domain/memberAccess'
import { signOut } from '../data/remote'
import { accountSignIn, profileDisplayName } from '../domain/ownerAccount'
import { needsRecoveryEmail } from '../domain/accountSecurity'
import { AddEmailSheet, ChangePasswordSheet } from './AccountSheets'
import { showRecoveryCode } from '../domain/recoveryCode'
import { RecoveryCodePanel } from '../ui/RecoveryCode'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { checkoutReachable } from '../domain/billing'
import { AppleBarnPlan } from '../ui/ApplePlan'
import { BillingButton, SubscriptionCard } from '../ui/billing'
import { appleBillingEnabled } from '../native/runtime'
import { PushPanel } from './Access'
import { plainTextField } from '../ui/plainField'
import { BackButton } from '../ui/chrome'
import { LegalLinks } from '../ui/LegalLinks'
import { DeleteAccountSheet } from './DeleteAccount'
import { finishAccountDeletion } from '../data/accountDeletion'

export function Profile({ onSignIn }: { onSignIn: () => void }) {
  const { snap, reload, updateProfile, billingStatus } = useBarn()
  const session = useAuthSession()
  const shownName = profileDisplayName({
    peopleName: snap?.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap?.settings.ownerName,
    username: session.username,
  })
  const [owner, setOwner] = useState(shownName)
  const [sheet, setSheet] = useState<'password' | 'email' | 'delete' | null>(null)

  useEffect(() => {
    const next = profileDisplayName({
      peopleName: snap?.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
      settingsName: snap?.settings.ownerName,
      username: session.username,
    })
    setOwner(next)
    const username = session.username?.trim().toLowerCase() || ''
    if (!snap || (snap.settings.role ?? 'owner') !== 'owner') return
    if (!next || next === snap.settings.ownerName || next.toLowerCase() === username) return
    void updateProfile({ ownerName: next })
  }, [snap, session.username, updateProfile])

  if (!snap) return null
  const managesBarn = canManageBarn(snap.settings.role)
  const email = session.email || (session.status === 'loading' ? snap.settings.userEmail : null)
  const signedIn = session.status === 'in' || (session.status === 'loading' && Boolean(snap.settings.userEmail))
  const account = accountSignIn({
    name: session.name || snap.settings.ownerName,
    email,
    username: session.username,
  })
  const recovery = showRecoveryCode({
    owner: managesBarn,
    email: session.email ?? (session.status === 'loading' ? snap.settings.userEmail : null),
  })

  return (
    <div className="screen">
      <BackButton label="Today" onClick={() => { location.hash = '#/today' }} />
      <header className="page-head">
        <div>
          <h1>{snap.settings.barnName.trim() || 'Profile'}</h1>
          <p className="hint">Profile</p>
        </div>
      </header>

      <PushPanel />

      <section className="clay pad">
        <h2 className="block-label">Account</h2>
        {signedIn ? (
          <>
            <p className="hint">{account.line}</p>
            {account.email ? <p className="hint">{account.email}</p> : null}
            <p className="hint">
              {snap.settings.barnId
                ? snap.settings.role === 'sitter'
                  ? "You're a sitter in this barn."
                  : snap.settings.coOwner
                    ? "You're a co-owner in this barn."
                    : snap.settings.role === 'helper'
                      ? "You're a helper in this barn."
                      : "You're the owner of this barn."
                : 'Connecting this barn…'}
            </p>
            {canCancelBilling(snap.settings.role, snap.settings.coOwner) && snap.settings.barnId && appleBillingEnabled() ? (
              <AppleBarnPlan barnId={snap.settings.barnId} />
            ) : null}
            {canCancelBilling(snap.settings.role, snap.settings.coOwner) && snap.settings.barnId && !appleBillingEnabled() ? (
              <SubscriptionCard barnId={snap.settings.barnId} />
            ) : null}
            {canCancelBilling(snap.settings.role, snap.settings.coOwner) && snap.settings.barnId && !appleBillingEnabled() && checkoutReachable(new Date(), billingStatus) ? (
              <BillingButton barnId={snap.settings.barnId} label="Billing" />
            ) : null}
            {snap.settings.coOwner ? <p className="hint">Billing stays with the barn owner.</p> : null}
            <button type="button" className="btn-clay" onClick={() => setSheet('password')}>
              Change password
            </button>
            {needsRecoveryEmail(email) ? (
              <>
                <button type="button" className="btn-clay" onClick={() => setSheet('email')}>
                  Add your email
                </button>
                <p className="hint">An email lets you reset your own password. You still sign in with your username.</p>
              </>
            ) : null}
            <button
              type="button"
              className="btn-quiet"
              onClick={() => {
                void signOut().then(() => reload())
              }}
            >
              Sign out
            </button>
            <button type="button" className="btn-quiet" onClick={() => setSheet('delete')}>
              Delete my account
            </button>
          </>
        ) : (
          <>
            <p className="hint">Sign in to share this barn.</p>
            <button type="button" className="btn-clay" onClick={onSignIn}>
              Sign in
            </button>
          </>
        )}
      </section>
      {recovery ? <RecoveryCodePanel /> : null}
      {sheet === 'password' ? <ChangePasswordSheet onClose={() => setSheet(null)} /> : null}
      {sheet === 'email' ? <AddEmailSheet onClose={() => setSheet(null)} /> : null}
      {sheet === 'delete' ? (
        <DeleteAccountSheet
          onClose={() => setSheet(null)}
          onDeleted={() => {
            void finishAccountDeletion().then(() => {
              history.replaceState(null, '', `${location.origin}/#/today`)
              return reload()
            })
          }}
        />
      ) : null}
      {managesBarn ? (
        <section className="clay pad">
          <label className="field-wrap">
            <span>Your name</span>
            <input
              className="field"
              {...plainTextField}
              name="profile-given"
              id="profile-given"
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              onBlur={() => {
                if (owner.trim() && owner.trim() !== shownName) void updateProfile({ ownerName: owner })
              }}
            />
          </label>
        </section>
      ) : null}
      {canEditAnimalCare(snap.settings.role, snap.settings.coOwner) ? (
        <p className="hint">Feeding times, people, and barn settings are in Barn setup.</p>
      ) : (
        <p className="hint">Your name: {(snap.members ?? []).find((row) => row.userId && row.userId === session.userId)?.name || 'Helper'}</p>
      )}

      <LegalLinks help />
    </div>
  )
}
