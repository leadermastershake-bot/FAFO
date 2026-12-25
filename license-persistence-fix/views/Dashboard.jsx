import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store'
import { Card, KPI, BarChart, EmptyState, Term, InfoTip } from './ui'
import EntryModal from './EntryModal'
import { todayISO, rangeForPeriod, fmtShortDate, fmtMoney, fmtNum, fmtDate, monthLabel } from '../lib/dates'
import { PLATFORMS } from '../lib/importers'
import { licenseActive } from '../lib/license'

const PERIODS = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'year', label: 'Year' },
]

export default function Dashboard({ go }) {
  const store = useStore()
  const { byMonth, byClient, byPlatform, totalsForRange, effectiveHourly, sortedEntries, entries, expenses, clients, settings, user } = store
  const [period, setPeriod] = useState('week')
  const [anchor, setAnchor] = useState(todayISO())
  const [entryModal, setEntryModal] = useState(false)
  const [preset, setPreset] = useState(null)

  const range = rangeForPeriod(period, anchor)
  const t = totalsForRange(range.start, range.end)
  const hourly = effectiveHourly(range.start, range.end)
  const clientRows = byClient(range.start, range.end)
  const platforms = byPlatform(range.start, range.end)

  const months = useMemo(() => byMonth(6).map((m) => ({ key: monthLabel(m.ym).split(' ')[0].slice(0, 3), gross: m.gross, expenses: m.expenses })), [byMonth])

  const shift = (dir) => {
    const d = anchor
    const nd = new Date(d + 'T00:00:00')
    if (period === 'day') nd.setDate(nd.getDate() + dir)
    else if (period === 'week') nd.setDate(nd.getDate() + 7 * dir)
    else if (period === 'month') nd.setMonth(nd.getMonth() + dir)
    else nd.setFullYear(nd.getFullYear() + dir)
    setAnchor(nd.toISOString().slice(0, 10))
  }

  const periodLabel = period === 'day' ? fmtDate(anchor)
    : period === 'week' ? `${fmtShortDate(range.start)} – ${fmtShortDate(range.end)}, ${range.end.slice(0, 4)}`
    : period === 'month' ? monthLabel(anchor.slice(0, 7))
    : anchor.slice(0, 4)

  // Work requirements (monthly)
  const monthRange = rangeForPeriod('month', todayISO())
  const monthEntries = entries.filter((e) => e.date >= monthRange.start && e.date <= monthRange.end)
  const paidHoursMonth = monthEntries.filter((e) => !e.volunteer).reduce((s, e) => s + (Number(e.hours) || 0), 0)
  const volunteerHoursMonth = monthEntries.filter((e) => e.volunteer).reduce((s, e) => s + (Number(e.hours) || 0), 0)
  const totalActivityHours = paidHoursMonth + volunteerHoursMonth
  const snapTarget = Number(settings?.workRequirements?.snapMonthlyHours ?? 80)
  const maTarget = Number(settings?.workRequirements?.maMonthlyHours ?? 80)
  const reqTarget = Math.max(snapTarget, maTarget, 0)
  const reqPct = reqTarget > 0 ? Math.min(100, (totalActivityHours / reqTarget) * 100) : 0

  const mileageRate = Number(settings?.profile?.mileageRate || 0)
  const mileageDeduction = t.miles * mileageRate

  // Getting started checklist
  const hasProfile = Boolean((settings?.employmentProfile?.mode) || (settings?.profile?.name))
  const hasEntry = entries.length > 0
  const hasExpense = expenses.length > 0
  const hasVolunteerOrWorkHours = entries.some((e) => Number(e.hours) > 0)
  const reviewedBenefits = Boolean(settings?.benefitsReviewedAt) || entries.length > 0 // lightweight proxy
  const checklist = [
    { ok: hasProfile, label: 'Set up work type (W-2 / self-employment / both)', action: () => go('settings') },
    { ok: hasEntry, label: 'Log your first income or work entry', action: () => { setPreset(null); setEntryModal(true) } },
    { ok: hasExpense, label: 'Add a business expense or receipt', action: () => go('expenses') },
    { ok: hasVolunteerOrWorkHours, label: 'Track hours (paid or volunteer) for work requirements', action: () => { setPreset(null); setEntryModal(true) } },
    { ok: reviewedBenefits, label: 'Review Colorado SNAP/MA benefits estimate', action: () => go('benefits') },
  ]
  const doneCount = checklist.filter((c) => c.ok).length

  const duplicateLast = () => {
    const last = sortedEntries[0]
    if (!last) { setPreset(null); setEntryModal(true); return }
    setPreset({
      date: todayISO(),
      entryType: last.volunteer ? 'volunteer' : 'work',
      clientId: last.clientId || '',
      platform: last.platform || 'manual',
      hours: last.hours || '',
      grossPay: last.grossPay || '',
      tips: last.tips || '',
      miles: last.miles || '',
      jobs: last.jobs || '',
      notes: last.notes || '',
    })
    setEntryModal(true)
  }

  const lastEntry = sortedEntries[0]

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="font-display text-2xl text-gold-400">Your Business at a Glance</h1>
          <p className="text-sm text-purple-300/80">Plain-language view of income, expenses, and hours for <Term abbr="SNAP">SNAP</Term> / <Term abbr="MA">MA</Term> documentation.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="btn-ghost" onClick={duplicateLast}>⎘ Duplicate last</button>
          <button className="btn-gold" onClick={() => { setPreset(null); setEntryModal(true) }}>＋ Log Work / Hours</button>
        </div>
      </div>

      {/* Status / trust bar */}
      <Card className="mb-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-purple-200/90">
          <span><span className="text-purple-400">Account:</span> <b className="text-gold-200">{user ? (user.email || user.name || 'Signed in') : 'Local/offline mode'}</b></span>
          <span><span className="text-purple-400">Data:</span> stored on this device (local-first)</span>
          <span><span className="text-purple-400">License:</span> {licenseActive(store.settings.license) ? <span className="text-emerald-300">active</span> : <span className="text-ember-300">free tier (export/print locked)</span>}</span>
          <span><span className="text-purple-400">Idle protection:</span> auto sign-out after 7 min inactivity</span>
        </div>
      </Card>

      {/* Getting started checklist */}
      {doneCount < checklist.length && (
        <Card className="mb-6 border border-gold-500/20">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="section-title">Getting started</h2>
              <p className="text-xs text-purple-300/70">A quick checklist so your records are ready when a county worker asks.</p>
            </div>
            <span className="badge-gold">{doneCount}/{checklist.length} done</span>
          </div>
          <div className="space-y-2">
            {checklist.map((c, i) => (
              <button key={i} onClick={c.action} className="w-full flex items-center gap-3 text-left px-3 py-2 rounded-lg hover:bg-night-850/60 transition">
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${c.ok ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40' : 'bg-night-800 text-purple-400 border border-purple-700/50'}`}>{c.ok ? '✓' : i + 1}</span>
                <span className={`text-sm ${c.ok ? 'text-purple-300/70 line-through' : 'text-purple-100'}`}>{c.label}</span>
                {!c.ok && <span className="ml-auto text-xs text-gold-400">Do this →</span>}
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-1 bg-night-850 rounded-xl p-1">
            {PERIODS.map((p) => (
              <button key={p.key} onClick={() => setPeriod(p.key)} className={`px-4 py-1.5 rounded-lg text-sm font-semibold ${period === p.key ? 'bg-gold-500 text-night-950' : 'text-purple-200 hover:bg-night-700/60'}`}>{p.label}</button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button className="btn-ghost btn-sm" onClick={() => shift(-1)}>←</button>
            <span className="text-gold-300 font-semibold min-w-[150px] text-center">{periodLabel}</span>
            <button className="btn-ghost btn-sm" onClick={() => shift(1)}>→</button>
            <button className="btn-ember btn-sm" onClick={() => setAnchor(todayISO())}>Today</button>
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap gap-3 mb-6">
        <KPI label="Hours" value={fmtNum(t.hours)} sub={`${fmtNum(t.jobs)} jobs/trips`} tip="Total hours you logged in this period (paid + unpaid). Keep daily records for verification." />
        <KPI label="Gross Income" value={fmtMoney(t.gross)} sub={`$${fmtNum(t.pay)} pay + ${fmtMoney(t.tips)} tips`} tip="Gross = total money received before business costs. Tips count as income." />
        <KPI label="Business Expenses" value={fmtMoney(t.expenses)} accent="text-ember-400" tip="Costs of doing business (fuel, supplies, fees). These reduce countable self-employment income for SNAP/MA." />
        <KPI label="Net After Expenses" value={fmtMoney(t.net)} accent={t.net >= 0 ? 'text-emerald-300' : 'text-red-300'} sub={hourly > 0 ? `${fmtMoney(hourly)} / hr effective` : 'no hours logged'} tip="Net = gross income minus business expenses. This is the number most used for self-employment benefit estimates." />
        <KPI label="Miles" value={fmtNum(t.miles, 0)} sub={mileageRate > 0 ? `~${fmtMoney(mileageDeduction)} deduction` : 'set mileage rate in Settings'} tip="Business miles driven. You can use the IRS mileage rate to estimate deductible mileage cost." />
        <KPI label="Active Clients" value={clientRows.length} sub="in this period" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Card>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <h2 className="section-title">Work-requirement hours (this month)</h2>
              <p className="text-xs text-purple-300/70">Tracks progress toward monthly activity hours (paid work + verified volunteer). Targets are editable in Settings.</p>
            </div>
            <span className={`badge ${totalActivityHours >= reqTarget && reqTarget > 0 ? 'badge-green' : 'badge-ember'}`}>{fmtNum(totalActivityHours)} / {fmtNum(reqTarget)} hrs</span>
          </div>
          <div className="h-3 bg-night-850 rounded-full overflow-hidden mb-3">
            <div className="h-full bg-gradient-to-r from-gold-600 to-emerald-400" style={{ width: `${reqPct}%` }} />
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="bg-night-850/60 rounded-xl p-3"><div className="kpi-value text-base">{fmtNum(paidHoursMonth)}</div><div className="kpi-label">Paid hours</div></div>
            <div className="bg-night-850/60 rounded-xl p-3"><div className="kpi-value text-base">{fmtNum(volunteerHoursMonth)}</div><div className="kpi-label">Volunteer hours</div></div>
            <div className="bg-night-850/60 rounded-xl p-3"><div className="kpi-value text-base">{fmtNum(Math.max(0, reqTarget - totalActivityHours))}</div><div className="kpi-label">Hours remaining</div></div>
          </div>
          <p className="text-[11px] text-purple-300/60 mt-3"><Term abbr="SNAP">SNAP</Term> target: {fmtNum(snapTarget)} hrs/mo. <Term abbr="MA">MA</Term> target: {fmtNum(maTarget)} hrs/mo. Rules vary by program and exemption — confirm with your county/official notice.</p>
        </Card>

        <Card>
          <h2 className="section-title mb-3">Quick actions</h2>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-gold" onClick={() => { setPreset(null); setEntryModal(true) }}>＋ Log work / hours</button>
            <button className="btn-ghost" onClick={() => { setPreset({ entryType: 'volunteer' }); setEntryModal(true) }}>＋ Log volunteer hours</button>
            <button className="btn-ghost" onClick={duplicateLast}>⎘ Duplicate last entry</button>
            <button className="btn-ghost" onClick={() => go('expenses')}>＋ Add expense</button>
            <button className="btn-ghost" onClick={() => go('import')}>⬆ Import / scan receipt</button>
            <button className="btn-ghost" onClick={() => go('reports')}>⎙ Caseworker report</button>
          </div>
          {lastEntry && <p className="text-xs text-purple-300/60 mt-3">Last entry: {fmtShortDate(lastEntry.date)} — {lastEntry.clientName || 'Unassigned'} ({fmtNum(lastEntry.hours)} hrs).</p>}
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <h2 className="section-title mb-4">Last 6 Months — Income vs Expenses</h2>
          {months.some((m) => m.gross > 0 || m.expenses > 0) ? (
            <BarChart data={months} />
          ) : (
            <EmptyState icon="📊" title="No history yet" body="Log your first job or import records to start building your monthly picture." action={<button className="btn-gold btn-sm" onClick={() => { setPreset(null); setEntryModal(true) }}>Log Work</button>} />
          )}
          <div className="flex gap-4 text-xs text-purple-300/80 mt-3">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-gold-400 inline-block" /> Income</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-ember-500 inline-block" /> Expenses</span>
          </div>
        </Card>

        <Card>
          <h2 className="section-title mb-4">Top Clients — {periodLabel}</h2>
          {clientRows.length === 0 ? (
            <p className="text-sm text-purple-300/70">No client activity in this period.</p>
          ) : (
            <table className="table-base">
              <thead><tr><th>Client</th><th>Hours</th><th>Jobs</th><th>Income</th></tr></thead>
              <tbody>
                {clientRows.slice(0, 8).map((c) => (
                  <tr key={c.name}>
                    <td className="font-semibold text-gold-200">{c.name}</td>
                    <td>{fmtNum(c.hours)}</td>
                    <td>{fmtNum(c.jobs, 0)}</td>
                    <td className="text-gold-300">{fmtMoney(c.gross)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mt-4">
        <Card>
          <h2 className="section-title mb-4">Income by Platform — {periodLabel}</h2>
          {platforms.length === 0 ? (
            <p className="text-sm text-purple-300/70">Nothing logged for this period yet.</p>
          ) : (
            <div className="space-y-2">
              {platforms.map((p) => {
                const meta = PLATFORMS.find((x) => x.key === p.platform)
                const pct = t.gross > 0 ? (p.gross / t.gross) * 100 : 0
                return (
                  <div key={p.platform}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-semibold">{meta?.name || p.platform}</span>
                      <span className="text-purple-200">{fmtMoney(p.gross)} ({pct.toFixed(0)}%)</span>
                    </div>
                    <div className="h-2 bg-night-850 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-gold-600 to-gold-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="section-title mb-3">Plain-language summary</h2>
          <div className="text-sm text-purple-100/90 space-y-2">
            <p>For <b className="text-gold-200">{periodLabel}</b>, you logged <b className="text-gold-200">{fmtNum(t.hours)} hours</b> and earned <b className="text-gold-200">{fmtMoney(t.gross)}</b> gross.</p>
            <p>After <b className="text-ember-300">{fmtMoney(t.expenses)}</b> in business costs, your net self-employment amount is <b className={t.net >= 0 ? 'text-emerald-300' : 'text-red-300'}>{fmtMoney(t.net)}</b>.</p>
            <p>This matters because <Term abbr="SNAP">SNAP</Term>/<Term abbr="MA">MA</Term> often look at countable income and work/activity hours. Keep receipts, mileage, and contact verification for volunteer hours.</p>
          </div>
        </Card>
      </div>

      <EntryModal open={entryModal} onClose={() => { setEntryModal(false); setPreset(null) }} preset={preset} />
    </div>
  )
}
