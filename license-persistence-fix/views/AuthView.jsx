import React, { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { Card, Field } from './ui'
import { googleKeylessSignIn } from '../lib/gsi'
import { syncDriveNow, restoreDrive } from '../lib/driveSync'
import { replaceAllStores } from '../lib/restore'
import { verifyAdmin } from '../lib/adminAuth'
import { verifyTokenCode } from '../lib/verifyToken'
import { getSetting } from '../lib/db'
import { licenseActive, daysRemaining } from '../lib/license'
import SetupWizard from './SetupWizard'

export default function AuthView({ go }) {
  const store = useStore()
  const { user, settings, persistSettings, showToast, signInLocalAdmin, hardLogout, entries, clients, expenses, resources, notes, attachments } = store
  const sync = settings.syncConfig || { googleClientId: '', localMode: false }
  const licensed = licenseActive(settings.license)
  const days = daysRemaining(settings.license)

  const [wizard, setWizard] = useState(false)
  const [email, setEmail] = useState(() => {
    try { return localStorage.getItem('lastLoginEmail') || '' } catch { return '' }
  })
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [driveBusy, setDriveBusy] = useState(false)
  const [showTokenForm, setShowTokenForm] = useState(false)
  const [showAdmin, setShowAdmin] = useState(false)
  const [tokenEmail, setTokenEmail] = useState('')
  const [tokenValue, setTokenValue] = useState('')
  const [tokenError, setTokenError] = useState('')

  useEffect(() => {
    // Auto-walkthrough on first local setup if not configured and not in local mode.
    if (!user && !sync.googleClientId && !sync.localMode) setWizard(true)
  }, []) // eslint-disable-line

  const run = async (fn, okMsg) => {
    setError('')
    setBusy(true)
    try {
      await fn()
      if (okMsg) showToast(okMsg)
    } catch (err) {
      setError(String(err?.message || err || 'Something went wrong.'))
    } finally {
      setBusy(false)
    }
  }

  const setSync = (k, v) => persistSettings((s) => ({ ...s, syncConfig: { ...(s.syncConfig || {}), [k]: v } }))
  const rememberEmail = (e) => { try { localStorage.setItem('lastLoginEmail', e.trim().toLowerCase()) } catch {} }

  const redeemToken = async (e) => {
    e?.preventDefault?.()
    setTokenError('')
    setBusy(true)
    try {
      const res = await verifyTokenCode(tokenEmail, tokenValue)
      if (!res.ok) { setTokenError(res.error); return }
      signInLocalAdmin({
        id: `fallback-${tokenEmail.trim().toLowerCase()}`,
        email: tokenEmail.trim().toLowerCase(),
        name: tokenEmail.trim().toLowerCase(),
        provider: 'email-token',
      })
      rememberEmail(tokenEmail)
      setTokenValue('')
      showToast(`Verified by admin token - welcome, ${tokenEmail.trim().toLowerCase()}.`)
    } catch (err) {
      setTokenError(err.message || 'Could not verify the token.')
    } finally {
      setBusy(false)
    }
  }

  const signInGoogle = async () => {
    setError('')
    setBusy(true)
    try {
      if (!sync.googleClientId) {
        setWizard(true)
        throw new Error('Add your Google OAuth Client ID first (one-time setup).')
      }
      const session = await googleKeylessSignIn(sync.googleClientId)
      signInLocalAdmin(session.user)
      rememberEmail(session.user.email || '')
      showToast(`Signed in as ${session.user.email || session.user.name || 'Google user'}.`)
    } catch (err) {
      setError(String(err?.message || err || 'Google sign-in failed.'))
    } finally {
      setBusy(false)
    }
  }

  const tryLocalAdmin = async (id, pass) => {
    const stored = await getSetting('adminPassHash', '')
    if (!(await verifyAdmin({ id, pass, storedHash: stored || settings.adminHash }))) return false
    signInLocalAdmin({
      id: 'local-admin',
      email: String(id).trim().toLowerCase(),
      name: 'Admin (offline)',
      provider: 'local-admin',
    })
    return true
  }

  const submitAdmin = () => {
    if (!email || !password || busy) return
    run(async () => {
      if (await tryLocalAdmin(email, password)) {
        rememberEmail(email)
        showToast('Signed in as the offline admin account.')
        return
      }
      throw new Error('Wrong admin email or password.')
    })
  }

  const driveBackup = async () => {
    const token = (JSON.parse(localStorage.getItem('keylessSession') || 'null') || {}).accessToken
    if (!token) return showToast('Sign in with Google first.', 'err')
    setDriveBusy(true)
    try {
      const payload = { entries, clients, expenses, resources, notes, attachments }
      const { merged } = await syncDriveNow(token, payload, passphrase)
      await replaceAllStores(store, merged)
      showToast(passphrase ? 'Backup encrypted and saved to your Google Drive.' : 'Backup saved to your Google Drive.')
    } catch (err) {
      showToast(err.message, 'err')
    } finally { setDriveBusy(false) }
  }

  const driveRestore = async () => {
    const token = (JSON.parse(localStorage.getItem('keylessSession') || 'null') || {}).accessToken
    if (!token) return showToast('Sign in with Google first.', 'err')
    setDriveBusy(true)
    try {
      const data = await restoreDrive(token, passphrase)
      await replaceAllStores(store, data)
      showToast('Restored and merged from your Google Drive.')
    } catch (err) {
      showToast(err.message, 'err')
    } finally { setDriveBusy(false) }
  }

  if (user) {
    return (
      <div className="max-w-xl">
        <div className="mb-6">
          <h1 className="font-display text-2xl text-gold-400">Account</h1>
          <p className="text-sm text-purple-300/80">You're signed in. Your license is tied to this account and synced to MySQL.</p>
        </div>

        <Card className="mb-4">
          <div className="flex items-center gap-3">
            <span className="text-3xl">👤</span>
            <div className="min-w-0">
              <div className="font-display text-lg text-gold-300 truncate">{user.name || user.email || 'Signed in'}</div>
              <div className="text-sm text-purple-200 truncate">{user.email || 'No email'}</div>
              <div className="text-[11px] text-purple-300/60 mt-0.5">Signed in with {user.provider === 'google-keyless' ? 'Google' : user.provider === 'local-admin' ? 'offline admin account' : user.provider === 'email-token' ? 'admin verification token' : user.provider}{user.id === 'local-admin' ? '' : ` • ID ${String(user.id || '').slice(0, 12)}…`}</div>
            </div>
          </div>
          <button className="btn-danger w-full mt-4" onClick={() => run(async () => { await hardLogout('Signed out.'); }, undefined)} disabled={busy}>
            Sign Out
          </button>
        </Card>

        <Card className={`mb-4 border ${licensed ? 'border-emerald-600/50' : 'border-purple-700/50'}`}>
          <h2 className="section-title mb-2">Subscription</h2>
          {licensed ? (
            <p className="text-sm text-emerald-300 font-semibold">✓ Active — {days} days remaining</p>
          ) : (
            <p className="text-sm text-purple-200">
              No active subscription. Subscribe for {settings.paymentConfig.priceLabel} to unlock export &amp; printing — it binds to <b className="text-gold-300">{user.email || 'this account'}</b>.
            </p>
          )}
          {!licensed && (
            <button className="btn-gold w-full mt-4" onClick={() => go('license')}>
              Subscribe — {settings.paymentConfig.priceLabel}
            </button>
          )}
        </Card>

        {user.provider === 'google-keyless' && (
          <Card className="mb-4">
            <h2 className="section-title mb-2">Google Drive backup (optional)</h2>
            <p className="text-xs text-purple-300/70 mb-2">Your data lives on this device. You can also save an encrypted backup to a hidden app folder in your own Google Drive. Add an optional passphrase and the backup is encrypted (AES-GCM) so even Google can't read it.</p>
            <input
              type="password"
              className="input mb-2"
              placeholder="Optional passphrase (8+ characters)"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoComplete="off"
            />
            <div className="flex gap-2">
              <button className="btn-gold flex-1" onClick={driveBackup} disabled={driveBusy}>
                {driveBusy ? 'Working…' : '⬆ Backup & merge now'}
              </button>
              <button className="btn-ghost flex-1" onClick={driveRestore} disabled={driveBusy || !passphrase}>
                ⬇ Restore & merge
              </button>
            </div>
            <p className="text-[11px] text-purple-300/60 mt-2">No Supabase. Sign-in is verified directly with Google, and backup storage is your own Drive. Revoke access anytime at myaccount.google.com/permissions.</p>
          </Card>
        )}

        <Card>
          <h2 className="section-title mb-2">Local data</h2>
          <p className="text-sm text-purple-200">Your records are stored locally on this device (IndexedDB). Signing out does not delete them, but paid-feature access is cleared until you sign in again.</p>
        </Card>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto mt-6">
      <div className="mb-6 text-center">
        <h1 className="font-display text-2xl text-gold-400">Welcome</h1>
        <p className="text-sm text-purple-300/80">Sign in with Google to use your account. No Supabase setup required.</p>
      </div>

      <Card>
        <button className="btn-gold w-full" onClick={signInGoogle} disabled={busy}>
          🔑 Continue with Google
        </button>
        <p className="text-xs text-purple-300/60 mt-2 mb-3 text-center">
          Keyless Google sign-in. Your data stays on this device; Google Drive backup is optional.
        </p>

        {(!sync.googleClientId) && (
          <div className="bg-ember-900/20 border border-ember-500/30 rounded-xl p-3 mb-3 text-xs text-purple-100/90">
            <div className="font-semibold text-gold-200 mb-1">First-time setup needed</div>
            <p className="mb-2">Google sign-in needs a one-time public OAuth Client ID for this app. The setup wizard will walk you through it.</p>
            <button className="btn-ghost btn-sm w-full" onClick={() => setWizard(true)}>Open setup wizard</button>
          </div>
        )}

        {sync.googleClientId && (
          <button className="btn-ghost w-full mb-3" onClick={() => setWizard(true)}>⚙ Google setup / change Client ID</button>
        )}

        {error && <p className="text-sm text-red-300 bg-red-900/30 border border-red-700/40 rounded-xl p-3 mb-3">{error}</p>}

        <div className="flex items-center gap-3 my-4">
          <div className="flex-1 h-px bg-purple-800/60" />
          <span className="text-[11px] text-purple-300/60 uppercase tracking-wider">or</span>
          <div className="flex-1 h-px bg-purple-800/60" />
        </div>

        <button
          className="btn-ghost w-full"
          onClick={() => {
            persistSettings((s) => ({ ...s, syncConfig: { ...(s.syncConfig || {}), localMode: true } }))
            showToast('Offline mode — data stays on this device.')
          }}
        >
          Continue without signing in →
        </button>
        <p className="text-xs text-purple-300/60 mt-2 text-center">Offline mode keeps everything local on this device. You can sign in later from Settings.</p>

        <div className="mt-4 border-t border-purple-800/40 pt-3">
          {!showAdmin ? (
            <button className="btn-ghost btn-sm w-full" onClick={() => setShowAdmin(true)}>Admin / recovery sign-in</button>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-purple-300/70">Offline admin sign-in (for the configured admin account only).</p>
              <Field label="Email / ID"><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin email" autoComplete="username" /></Field>
              <Field label="Password"><input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password" autoComplete="current-password" onKeyDown={(e) => { if (e.key === 'Enter') submitAdmin() }} /></Field>
              <button className="btn-ghost w-full" onClick={submitAdmin} disabled={busy || !email || !password}>{busy ? 'Please wait…' : 'Admin sign in'}</button>
            </div>
          )}

          {!showTokenForm ? (
            <button className="btn-ghost btn-sm w-full mt-2" onClick={() => { setShowTokenForm(true); setError('') }}>
              Can't sign in? Use an admin verification token
            </button>
          ) : (
            <div className="mt-3 bg-night-850/70 border border-purple-800/50 rounded-xl p-4">
              <p className="text-xs text-purple-300/70 mb-2">Locked out? The admin can issue you a short-lived verification token bound to your email. Enter both below to sign in.</p>
              <input type="email" className="input mb-2" placeholder="Your email" autoComplete="email" value={tokenEmail} onChange={(e) => { setTokenEmail(e.target.value); setTokenError('') }} />
              <input className="input mb-2 font-mono" placeholder="Token (e.g. ABCDE-FGHJK)" value={tokenValue} onChange={(e) => { setTokenValue(e.target.value.toUpperCase()); setTokenError('') }} onKeyDown={(e) => e.key === 'Enter' && tokenEmail && tokenValue && !busy && redeemToken()} />
              {tokenError && <p className="text-sm text-red-300 bg-red-900/30 border border-red-700/40 rounded-xl p-3 mb-3">{tokenError}</p>}
              <div className="flex gap-2">
                <button className="btn-gold flex-1" onClick={redeemToken} disabled={busy || !tokenEmail || !tokenValue}>{busy ? 'Verifying…' : 'Verify & sign in'}</button>
                <button className="btn-ghost" onClick={() => { setShowTokenForm(false); setTokenError('') }}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <SetupWizard open={wizard} onClose={() => setWizard(false)} />
    </div>
  )
}
