import React, { useState } from 'react'
import { useStore } from '../lib/store'
import { Card, Field } from './ui'
import { licenseActive, daysRemaining } from '../lib/license'
import { saveLicenseToSql } from '../lib/sqlLicenseStore'
export default function LicenseView({ go }) {
  const { settings, persistSettings, showToast, user } = useStore()
  const pay = settings.paymentConfig
  const licensed = licenseActive(settings.license)
  const days = daysRemaining(settings.license)

  const [email, setEmail] = useState(settings.license.email || '')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const licenseEmail = user ? user.email : email

  const mailtoRequest = `mailto:${pay.email}?subject=${encodeURIComponent('SNAP Employment Tracker Colorado — License payment request ($50/year)')}&body=${encodeURIComponent(
    `Hi,\n\nI'd like to activate SNAP Employment Tracker Colorado for one year (${pay.priceLabel}), paid in cash.\n\nName:\nEmail (for the license code): ${licenseEmail || ''}\n\nPlease reply with the mailing address / drop-off details for the cash payment and my one-time license code.\n\nThank you!`
  )}`

  const activate = async () => {
    setError('')
    setBusy(true)
    try {
      const email = String(licenseEmail || '').trim().toLowerCase()
      if (!email) {
        setError('Enter/sign in with the email the code was issued for.')
        return
      }
      const license = await saveLicenseToSql(user, { email, code })
      if (!license) throw new Error('The license could not be saved to the database.')
      await persistSettings((s) => ({ ...s, license }))
      showToast('License activated - thank you for supporting SNAP Employment Tracker Colorado!')
      setCode('')
    } catch (err) {
      setError(err?.message || 'Could not verify the code. Check your connection and make sure you entered the same email the code was issued for.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-3xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl text-gold-400">License</h1>
        <p className="text-sm text-purple-300/80">SNAP Employment Tracker Colorado is free to track, import, and review. A {pay.priceLabel} license unlocks <span className="text-gold-300 font-semibold">CSV/JSON export and printing</span> for a full year — renewable, paid directly in cash or by the options below.</p>
      </div>

      <Card className={`mb-4 border ${licensed ? 'border-emerald-600/50' : 'border-ember-500/50'}`}>
        {licensed ? (
          <div>
            <div className="flex items-center gap-3 mb-3">
              <span className="text-3xl">✅</span>
              <div>
                <div className="font-display text-lg text-emerald-300">License active</div>
                <div className="text-sm text-purple-200">{days} days remaining · expires {new Date(settings.license.expiresAt).toLocaleDateString()}</div>
              </div>
            </div>
            <p className="text-xs text-purple-300/70">Licensed to {settings.license.email}</p>
            <p className="text-sm text-purple-200 mt-3">When it expires, send another {pay.priceLabel} the same way and enter your new code — your data stays put.</p>
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-3">
              <span className="text-3xl">🔒</span>
              <div>
                <div className="font-display text-lg text-ember-400">Export & print are locked</div>
                <div className="text-sm text-purple-200">Everything else keeps working while you decide.</div>
              </div>
            </div>
          </div>
        )}
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <h2 className="section-title mb-3">Step 1 — Pay & request your code</h2>
          <ol className="text-sm text-purple-100 space-y-2 list-decimal list-inside">
            <li>Pay {pay.priceLabel} — <b className="text-gold-300">cash is the primary method</b>.</li>
            <li>Email <b className="text-gold-300">{pay.email}</b> using the button below with the email you want your code bound to.</li>
            <li>You'll get a reply with payment/drop-off details and your one-time code.</li>
          </ol>
          <a className="btn-gold w-full mt-4" href={mailtoRequest}>✉ Email for payment details & code</a>
          {(pay.venmoUrl || pay.stripeUrl) && (
            <div className="mt-4 pt-4 border-t border-purple-800/60">
              <p className="label">Prefer electronic? (secondary options)</p>
              <div className="flex gap-2">
                {pay.venmoUrl && <a className="btn-ghost flex-1" href={pay.venmoUrl} target="_blank" rel="noreferrer">Venmo ↗</a>}
                {pay.stripeUrl && <a className="btn-ghost flex-1" href={pay.stripeUrl} target="_blank" rel="noreferrer">Card / Stripe ↗</a>}
              </div>
            </div>
          )}
        </Card>

        <Card>
          <h2 className="section-title mb-3">Step 2 — Enter your code</h2>
          {!user ? (
            <div>
              <div className="flex items-center gap-3 mb-4">
                <span className="text-2xl">🔐</span>
                <p className="text-sm text-purple-200">Sign in to activate — codes bind to your account email, so your license stays with you across devices.</p>
              </div>
              <button className="btn-gold w-full" onClick={() => go('account')}>Sign In / Create Account</button>
            </div>
          ) : (
            <div>
              <Field label="Your email" hint="Locked to your signed-in account.">
                <input type="email" className="input opacity-70" value={user.email || ''} disabled />
              </Field>
              {!user.email && <p className="text-xs text-ember-300 mb-2">No email on this account. Sign in with Google so the code can be bound to your email.</p>}
              <Field label="License code" hint="Format: XXXX-XXXX-XXXX-XXXX">
                <input className="input font-mono tracking-widest uppercase" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX-XXXX-XXXX" />
              </Field>
              {error && <p className="text-sm text-red-300 bg-red-900/30 border border-red-700/40 rounded-xl p-3 mb-3">{error}</p>}
              <button className="btn-ember w-full" onClick={activate} disabled={busy || !code}>{busy ? 'Checking…' : 'Activate License'}</button>
            </div>
          )}
          <p className="text-xs text-purple-300/60 mt-3">Codes are issued per email and valid for one year from activation. Each year needs a fresh {pay.priceLabel} payment and new code.</p>
        </Card>
      </div>

      <Card className="mt-4">
        <h2 className="section-title mb-2">What your $50 supports</h2>
        <p className="text-sm text-purple-200/90">One year of unlimited exports and printed verification reports for your Colorado SNAP / Medical Assistance cases, tax prep, and records — plus ongoing updates to the platform importers and Colorado rule engine.</p>
      </Card>
    </div>
  )
}
