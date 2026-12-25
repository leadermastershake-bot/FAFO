export const LICENSE_PREFIX = 'snaptracker_license:'
export const ACTIVITY_KEY = 'snaptracker_last_activity'
export const IDLE_MS = 7 * 60 * 1000

export function licenseKeyForUser(user) {
  if (!user) return null
  const id = user.id || user.email
  if (!id) return null
  return LICENSE_PREFIX + String(id).trim().toLowerCase()
}

function legacyLicenseKeysForUser(user) {
  if (!user) return []
  const id = user.id || user.email
  if (!id) return []
  const value = String(id)
  const keys = new Set([
    LICENSE_PREFIX + value,
    LICENSE_PREFIX + value.toLowerCase(),
    LICENSE_PREFIX + value.trim().toLowerCase(),
  ])
  if (user.email) {
    const email = String(user.email)
    keys.add(LICENSE_PREFIX + email)
    keys.add(LICENSE_PREFIX + email.toLowerCase())
    keys.add(LICENSE_PREFIX + email.trim().toLowerCase())
  }
  return [...keys]
}

export function emptyLicense() {
  return { activated: false, expiresAt: 0, email: '', code: '', activatedAt: null, year: null }
}

export function loadLicenseForUser(user) {
  const key = licenseKeyForUser(user)
  if (!key) return emptyLicense()
  const keys = [key, ...legacyLicenseKeysForUser(user).filter((candidate) => candidate !== key)]
  for (const candidate of keys) {
    try {
      const raw = localStorage.getItem(candidate)
      if (!raw) continue
      const lic = JSON.parse(raw)
      if (!lic || typeof lic !== 'object') continue
      const merged = { ...emptyLicense(), ...lic }
      if (candidate !== key && saveLicenseForUser(user, merged)) {
        localStorage.removeItem(candidate)
      }
      return merged
    } catch {}
  }
  return emptyLicense()
}

export function saveLicenseForUser(user, license) {
  const key = licenseKeyForUser(user)
  if (!key) return false
  try {
    localStorage.setItem(key, JSON.stringify(license || emptyLicense()))
    return true
  } catch {
    return false
  }
}

export function clearLicenseForUser(user) {
  const key = licenseKeyForUser(user)
  if (!key) return false
  try {
    localStorage.removeItem(key)
    for (const legacyKey of legacyLicenseKeysForUser(user)) localStorage.removeItem(legacyKey)
    return true
  } catch {
    return false
  }
}

export function touchActivity() {
  try { localStorage.setItem(ACTIVITY_KEY, String(Date.now())) } catch {}
}

export function getLastActivity() {
  try {
    const v = Number(localStorage.getItem(ACTIVITY_KEY) || 0)
    return Number.isFinite(v) ? v : 0
  } catch {
    return 0
  }
}

export function clearActivity() {
  try { localStorage.removeItem(ACTIVITY_KEY) } catch {}
}

export function isIdleExpired(now = Date.now()) {
  const last = getLastActivity()
  if (!last) return false
  return now - last > IDLE_MS
}
