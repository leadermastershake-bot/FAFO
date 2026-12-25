import { licenseKeyForUser } from './session'

const API_URL = globalThis.LICENSE_API_URL || '/api/license.php'

async function request(action, user, license) {
  const key = licenseKeyForUser(user)
  if (!key) return null
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, key, license: license || null }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `License API error (${response.status})`)
  return data
}

export async function loadLicenseFromSql(user) {
  const result = await request('get', user)
  return result?.license || null
}

export async function saveLicenseToSql(user, license) {
  const result = await request('put', user, license)
  return result?.license || null
}

export async function deleteLicenseFromSql(user) {
  await request('delete', user)
}
