import React, { useState } from 'react'
import { useStore } from '../lib/store'
import { Modal, Field } from './ui'
import { saveLicenseToSql } from '../lib/sqlLicenseStore'

export default function LicenseModal({ go }) {
  const { settings, persistSettings, showToast, user, licenseModal, closeLicenseModal } = useStore()
  const pay = settings.paymentConfig
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!licenseModal?.open) return null

  const mailtoRequest = `mailto:${pay.email}?subject=${encodeURIComponent('SNAP Employment Tracker Colorado — License payment request ($50/year)')}&body=${encodeURIComponent(
    `Hi,\n\nI'd like to unlock SNAP Employment Tracker Colorado full access for one year (${pay.priceLabel}), paid in cash.\n\nName:\nEmail (for the license code): ${user ? user.email : ''}\n\nPlease reply with the mailing address / drop-off details for the cash payment and my one-time license code.\n\nThank you!`
  )}`

  const activate = async () => {
    setError('')
    setBusy(true)
    try {
      const email = String(user?.email || '').trim().toLowerCase()
      if (!email) {
        setError('This account has no email address. Sign in with Google (or an account with an email) so the license can be bound to your email.')
        return
      }
      const license = await saveLicenseToSql(user, { email, code })
      if (!license) throw new Error('The license could not be saved to the database.')
      await persistSettings((s) => ({ ...s, license }))
      showToast('Payment verified - full access unlocked for one year!')
      setCode('')
      closeLicenseModal()
    } catch (err) {
      setError(err?.message || 'Could not verify the code. Check your connection and make sure you entered the same email the code was issued for.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={!!licenseModal?.open} onClose={closeLicenseModal} title={`Unlock ${licenseModal} — ${pay.priceLabel}`}>
      <div className="flex items-start gap-3 mb-4">
        <span className="text-3xl">🔑</span>
        <p className="text-sm text-purple-200">
          This feature needs a <b className="text-gold-300">one-time payment code</b>. Pay {pay.priceLabel} in cash, email{' '}
          <b className="text-gold-300">{pay.email}</b> for payment details, and the admin replies with your single-use code — valid for a full year.
        </p>
      </div>

      {!user ? (
        <div>
          <p className="text-sm text-purple-200 bg-purple-900/30 border border-purple-700/50 rounded-xl p-3 mb-4">
            Codes bind to your account email — sign in first so your license follows you across devices.
          </p>
          <button
            className="btn-gold w-full"
            onClick={() => {
              closeLicenseModal()
              go && go('account')
            }}
          >
            Sign In / Create Account
          </button>
        </div>
      ) : (
        <div>
          <Field label="Your email" hint="Locked to your signed-in account.">
            <input type="email" className="input opacity-70" value={user.email || ''} disabled />
          </Field>
          {!user.email && <p className="text-xs text-ember-300 mb-2">No email on this account. Sign in with Google so the code can be bound to your email.</p>}
          <Field label="Single-use code" hint="Format: XXXX-XXXX-XXXX-XXXX">
            <input className="input font-mono tracking-widest uppercase" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX-XXXX-XXXX" />
          </Field>
          {error && <p className="text-sm text-red-300 bg-red-900/30 border border-red-700/40 rounded-xl p-3 mb-3">{error}</p>}
          <button className="btn-gold w-full" onClick={activate} disabled={busy || !code}>
            {busy ? 'Verifying…' : 'Verify Payment & Unlock'}
          </button>
          <a className="btn-ghost w-full mt-3 text-center" href={mailtoRequest}>
            ✉ Email for payment details &amp; your code
          </a>
        </div>
      )}

      <p className="text-xs text-purple-300/60 mt-4">
        Each code works once and lasts one year from activation. When it expires, pay again for a fresh code — your data stays put.
      </p>
    </Modal>
  )
}
