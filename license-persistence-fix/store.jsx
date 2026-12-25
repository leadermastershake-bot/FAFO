import React, { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { getAll, put, putMany, del as remove, clearStore, getSetting, setSetting, ALL_STORES } from './db'
import { todayISO, inRange } from './dates'
import { DEFAULT_BENEFIT_CONFIG } from './benefits'
import { clearActivity, emptyLicense, getLastActivity, licenseKeyForUser, loadLicenseForUser, saveLicenseForUser, touchActivity, IDLE_MS } from './session'
import { loadLicenseFromSql, saveLicenseToSql } from './sqlLicenseStore'
import { getKeylessSession, clearKeylessSession, revokeKeyless } from './gsi'
import { isUserAdmin } from './adminAuth'

const StoreCtx = createContext(null)
export const useStore = () => useContext(StoreCtx)

const DEFAULT_SETTINGS = {
  license: emptyLicense(),
  benefitConfig: DEFAULT_BENEFIT_CONFIG,
  syncConfig: { googleClientId: '', localMode: false },
  paymentConfig: {
    email: 'LeaderMasterShake@gmail.com',
    venmoUrl: '',
    stripeUrl: '',
    priceLabel: '$50 / year',
  },
  adminHash: '',
  profile: { name: '', householdSize: 2, mileageRate: 0.725 },
  employmentProfile: { mode: '', jobs: [] },
  workRequirements: { snapMonthlyHours: 80, maMonthlyHours: 80, showTracker: true },
}

export function StoreProvider({ children }) {
  const [entries, setEntries] = useState([])
  const [clients, setClients] = useState([])
  const [expenses, setExpenses] = useState([])
  const [resources, setResources] = useState([])
  const [notes, setNotes] = useState([])
  const [attachments, setAttachments] = useState([])
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [user, setUser] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [toast, setToast] = useState(null)
  const [licenseModal, setLicenseModal] = useState({ open: false, feature: '' })
  const initialLoadDone = useRef(false)
  const licenseOwnerRef = useRef(null)

  const showToast = useCallback((msg, kind = 'ok') => {
    setToast({ msg, kind, id: Date.now() })
    setTimeout(() => setToast((t) => (t && t.msg === msg ? null : t)), 2800)
  }, [])

  // Load everything from IndexedDB on mount
  useEffect(() => {
    (async () => {
      const [e, c, x, r, n, a, savedSettings] = await Promise.all([
        getAll('entries'), getAll('clients'), getAll('expenses'),
        getAll('resources'), getAll('notes'), getAll('attachments'),
        getSetting('appSettings', null),
      ])
      setEntries(e)
      setClients(c)
      setExpenses(x)
      setResources(r)
      setNotes(n)
      setAttachments(a)
      let nextSettings = { ...DEFAULT_SETTINGS }
      if (savedSettings) {
        nextSettings = {
          ...nextSettings,
          ...savedSettings,
          benefitConfig: { ...DEFAULT_BENEFIT_CONFIG, ...(savedSettings.benefitConfig || {}) },
          paymentConfig: { ...DEFAULT_SETTINGS.paymentConfig, ...(savedSettings.paymentConfig || {}) },
          profile: { ...DEFAULT_SETTINGS.profile, ...(savedSettings.profile || {}) },
          employmentProfile: { ...DEFAULT_SETTINGS.employmentProfile, ...(savedSettings.employmentProfile || {}) },
          workRequirements: { ...DEFAULT_SETTINGS.workRequirements, ...(savedSettings.workRequirements || {}) },
          syncConfig: { ...DEFAULT_SETTINGS.syncConfig, ...(savedSettings.syncConfig || { googleClientId: savedSettings.syncConfig?.googleClientId || '' }) },
        }
      }
      // Scrub any legacy global license to prevent cross-account leakage.
      nextSettings = { ...nextSettings, license: emptyLicense() }
      await setSetting('appSettings', nextSettings)
      setSettings(nextSettings)
      setLoaded(true)
      initialLoadDone.current = true
    })()
  }, [])

  // Restore local/keyless session on mount. Enforce idle timeout.
  useEffect(() => {
    if (!loaded) return
    try {
      const last = getLastActivity()
      if (last && (Date.now() - last > IDLE_MS)) {
        clearKeylessSession()
        try { localStorage.removeItem('localAdminSession') } catch {}
        setUser(null)
        setSettings((prev) => ({ ...prev, license: emptyLicense() }))
        return
      }
      // Restore Google/keyless identity even if the Drive access token expired.
      let restored = null
      try {
        const ksRaw = JSON.parse(localStorage.getItem('keylessSession') || 'null')
        if (ksRaw?.user?.id) restored = ksRaw.user
      } catch {}
      if (!restored) {
        const ks = getKeylessSession()
        if (ks?.user) restored = ks.user
      }
      if (restored) {
        touchActivity()
        setUser(restored)
        return
      }
      const raw = localStorage.getItem('localAdminSession')
      if (raw) {
        const u = JSON.parse(raw)
        if (u && (u.id || u.email)) {
          touchActivity()
          setUser(u)
        }
      }
    } catch {}
  }, [loaded])

  // When user changes, load that user's license (per-user). Clear when no user.
  useEffect(() => {
    if (!loaded) return
    let cancelled = false
    licenseOwnerRef.current = null
    setSettings((prev) => ({ ...prev, license: emptyLicense() }))
    ;(async () => {
      const localLicense = user ? loadLicenseForUser(user) : emptyLicense()
      const sqlLicense = user ? await loadLicenseFromSql(user).catch(() => null) : null
      if (cancelled) return
      const nextLicense = user
        ? sqlLicense
          ? { ...localLicense, ...sqlLicense, code: sqlLicense.code || localLicense.code }
          : localLicense
        : emptyLicense()
      licenseOwnerRef.current = user ? licenseKeyForUser(user) : null
      setSettings((prev) => ({ ...prev, license: nextLicense }))
    })()
    return () => {
      cancelled = true
    }
  }, [loaded, user?.id, user?.email])

  const hardLogout = useCallback(async (msg) => {
    try { await revokeKeyless() } catch {}
    try { clearKeylessSession() } catch {}
    try { localStorage.removeItem('localAdminSession') } catch {}
    clearActivity()
    licenseOwnerRef.current = null
    setUser(null)
    setSettings((prev) => ({ ...prev, license: emptyLicense() }))
    if (msg) showToast(msg, 'warn')
  }, [showToast])

  // Idle timeout: track activity and force re-auth after 7 minutes.
  useEffect(() => {
    if (!loaded || !user) return
    let warned = false
    const mark = () => { touchActivity(); warned = false }
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click']
    events.forEach((ev) => window.addEventListener(ev, mark, { passive: true }))
    mark()
    const timer = setInterval(() => {
      const last = getLastActivity()
      if (!last) return
      const idleMs = Date.now() - last
      if (idleMs > IDLE_MS) {
        void hardLogout('Session expired after 7 minutes of inactivity. Please sign in again.')
      } else if (!warned && idleMs > IDLE_MS - 60_000) {
        warned = true
        showToast('You will be signed out in about 1 minute due to inactivity. Move the mouse or press a key to stay signed in.', 'warn')
      }
    }, 15000)
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, mark))
      clearInterval(timer)
    }
  }, [loaded, user, hardLogout, showToast])

  const signInLocalAdmin = useCallback((u) => {
    try { localStorage.setItem('localAdminSession', JSON.stringify(u)) } catch {}
    touchActivity()
    setUser(u)
  }, [])

  const setUserAndPersist = useCallback((u) => {
    setUser(u)
    if (u) touchActivity()
  }, [])

  const persistSettings = useCallback(async (patch) => {
    setSettings((prev) => {
      const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch }
      // Never persist a global license; store per-user license separately.
      const toPersist = { ...next, license: emptyLicense() }
      setSetting('appSettings', toPersist)
      return next
    })
  }, [])

  // Persist per-user license whenever it changes (and user exists).
  // IMPORTANT: never overwrite a stored license with an empty/default license.
  useEffect(() => {
    if (!loaded || !user || licenseOwnerRef.current !== licenseKeyForUser(user)) return
    const lic = settings.license
    if (!lic || (!lic.activated && !lic.code)) return
    if (!saveLicenseForUser(user, lic)) {
      showToast('Could not save the license in this browser. Check browser storage settings.', 'warn')
    }
    if (lic.code) {
      saveLicenseToSql(user, lic).catch(() => {
        showToast('Could not save the license to the database.', 'warn')
      })
    }
  }, [loaded, user, settings.license, showToast])

  const addItem = useCallback(async (store, item) => {
    await put(store, item)
    const map = { entries: setEntries, clients: setClients, expenses: setExpenses, resources: setResources, notes: setNotes, attachments: setAttachments }
    map[store]((prev) => {
      const exists = prev.find((x) => x.id === item.id)
      if (exists) return prev.map((x) => (x.id === item.id ? item : x))
      return [item, ...prev]
    })
  }, [])

  const updateItem = useCallback(async (store, item) => {
    await put(store, item)
    const map = { entries: setEntries, clients: setClients, expenses: setExpenses, resources: setResources, notes: setNotes, attachments: setAttachments }
    map[store]((prev) => prev.map((x) => (x.id === item.id ? item : x)))
  }, [])

  const removeItem = useCallback(async (store, id) => {
    await remove(store, id)
    const map = { entries: setEntries, clients: setClients, expenses: setExpenses, resources: setResources, notes: setNotes, attachments: setAttachments }
    map[store]((prev) => prev.filter((x) => x.id !== id))
  }, [])

  const addMany = useCallback(async (store, items) => {
    await putMany(store, items)
    const map = { entries: setEntries, clients: setClients, expenses: setExpenses, resources: setResources, notes: setNotes, attachments: setAttachments }
    map[store]((prev) => {
      const ids = new Set(items.map((i) => i.id))
      return [...items, ...prev.filter((p) => !ids.has(p.id))]
    })
  }, [])

  const resetAll = useCallback(async () => {
    for (const s of ALL_STORES) await clearStore(s)
    setEntries([]); setClients([]); setExpenses([]); setResources([]); setNotes([]); setAttachments([])
    setSettings((prev) => ({ ...DEFAULT_SETTINGS, syncConfig: { ...DEFAULT_SETTINGS.syncConfig, googleClientId: prev?.syncConfig?.googleClientId || '' } }))
    await setSetting('appSettings', { ...DEFAULT_SETTINGS, license: emptyLicense(), syncConfig: { ...DEFAULT_SETTINGS.syncConfig, googleClientId: settings?.syncConfig?.googleClientId || '' } })
  }, [settings?.syncConfig?.googleClientId])

  const sortedEntries = useMemo(() => [...entries].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || '').localeCompare(a.createdAt || ''))), [entries])

  const totalsForRange = useCallback((start, end) => {
    const inR = (d) => inRange(d, start, end)
    const e = entries.filter((x) => inR(x.date))
    const xps = expenses.filter((x) => inR(x.date))
    const hours = e.reduce((s, x) => s + (Number(x.hours) || 0), 0)
    const pay = e.reduce((s, x) => s + (Number(x.grossPay) || 0), 0)
    const tips = e.reduce((s, x) => s + (Number(x.tips) || 0), 0)
    const miles = e.reduce((s, x) => s + (Number(x.miles) || 0), 0)
    const jobs = e.reduce((s, x) => s + (Number(x.jobs) || 0), 0)
    const gross = pay + tips
    const expenseTotal = xps.filter((x) => x.businessExpense !== false).reduce((s, x) => s + (Number(x.amount) || 0), 0)
    return { hours, pay, tips, gross, miles, jobs, expenses: expenseTotal, net: gross - expenseTotal, count: e.length, entries: e }
  }, [entries, expenses])

  const byClient = useCallback((start, end) => {
    const e = entries.filter((x) => inRange(x.date, start, end))
    const map = new Map()
    for (const row of e) {
      const name = row.clientName || 'Unassigned'
      const cur = map.get(name) || { name, hours: 0, gross: 0, tips: 0, miles: 0, jobs: 0 }
      cur.hours += Number(row.hours) || 0
      cur.gross += (Number(row.grossPay) || 0) + (Number(row.tips) || 0)
      cur.tips += Number(row.tips) || 0
      cur.miles += Number(row.miles) || 0
      cur.jobs += Number(row.jobs) || 0
      map.set(name, cur)
    }
    return [...map.values()].sort((a, b) => b.gross - a.gross)
  }, [entries])

  const byPlatform = useCallback((start, end) => {
    const e = entries.filter((x) => inRange(x.date, start, end))
    const map = new Map()
    for (const row of e) {
      const p = row.platform || 'manual'
      const cur = map.get(p) || { platform: p, hours: 0, gross: 0, count: 0 }
      cur.hours += Number(row.hours) || 0
      cur.gross += (Number(row.grossPay) || 0) + (Number(row.tips) || 0)
      cur.count += 1
      map.set(p, cur)
    }
    return [...map.values()].sort((a, b) => b.gross - a.gross)
  }, [entries])

  const byMonth = useCallback((monthsBack = 6) => {
    const now = new Date()
    const out = []
    for (let i = monthsBack - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const start = `${ym}-01`
      const endDate = new Date(d.getFullYear(), d.getMonth() + 1, 0)
      const end = `${ym}-${String(endDate.getDate()).padStart(2, '0')}`
      out.push({ ym, start, end, ...totalsForRange(start, end) })
    }
    return out
  }, [totalsForRange])

  const effectiveHourly = useCallback((start, end) => {
    const t = totalsForRange(start, end)
    return t.hours > 0 ? t.net / t.hours : 0
  }, [totalsForRange])

  const entryTotal = useCallback((e) => (Number(e.grossPay) || 0) + (Number(e.tips) || 0), [])

  const value = {
    loaded, user, settings,
    entries, clients, expenses, resources, notes, attachments, sortedEntries,
    addItem, updateItem, removeItem, addMany, resetAll,
    persistSettings, showToast, toast,
    totalsForRange, byClient, byPlatform, byMonth, effectiveHourly, entryTotal,
    licenseModal, openLicenseModal: (feature) => setLicenseModal({ open: true, feature: feature || 'Export & Print' }),
    closeLicenseModal: () => setLicenseModal({ open: false, feature: '' }),
    setUser: setUserAndPersist, signInLocalAdmin, hardLogout,
  }

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}

export function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`
}
