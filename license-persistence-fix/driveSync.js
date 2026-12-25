// Google Drive appDataFolder backup (optional).
// No Supabase. Sign-in identity comes from Google; storage is the user's own Drive.
// Optional passphrase encryption (AES-GCM, PBKDF2-SHA256) means the blob stored
// in Drive is ciphertext even from Google's side. Merge uses latest-wins by updatedAt.

const FILE_NAME = 'snaptracker-co-data.json'

const b64 = (bytes) => btoa(String.fromCharCode(...bytes))
const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0))
const enc = new TextEncoder()

async function deriveKey(pass, salt) {
  const material = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function encryptPayload(payload, pass) {
  if (!pass || pass.length < 8) throw new Error('Passphrase must be at least 8 characters (there is no recovery without it).')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(pass, salt)
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(payload)))
  return { v: 1, enc: 'aes-256-gcm', salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(cipher)) }
}

export async function decryptPayload(wrapper, pass) {
  if (!wrapper || wrapper.enc !== 'aes-256-gcm') return wrapper
  if (!pass) throw new Error('This backup is encrypted - enter your passphrase to restore it.')
  const key = await deriveKey(pass, unb64(wrapper.salt))
  let plain
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(wrapper.iv) }, key, unb64(wrapper.data))
  } catch {
    throw new Error('Wrong passphrase (or the backup is corrupted).')
  }
  return JSON.parse(new TextDecoder().decode(plain))
}

async function driveFetch(token, url, init = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Google Drive error (${res.status}): ${text.slice(0, 160)}`)
  }
  return res
}

async function findFile(token) {
  const q = encodeURIComponent(`name='${FILE_NAME}' and 'appDataFolder' in parents and trashed=false`)
  const res = await driveFetch(token, `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=1`)
  const data = await res.json()
  return (data.files && data.files[0]) || null
}

async function readFile(token, id) {
  const res = await driveFetch(token, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`)
  const text = await res.text()
  try { return JSON.parse(text) } catch { return null }
}

async function writeFile(token, fileId, payload) {
  const body = JSON.stringify(payload)
  const meta = { name: FILE_NAME, mimeType: 'application/json', ...(fileId ? {} : { parents: ['appDataFolder'] }) }
  if (fileId) {
    await driveFetch(token, `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    return fileId
  }
  const form = new FormData()
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }))
  form.append('file', new Blob([body], { type: 'application/json' }))
  const res = await driveFetch(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', { method: 'POST', body: form })
  const created = await res.json()
  return created.id
}

export async function pullDrive(token, passphrase) {
  const file = await findFile(token)
  if (!file) return { payload: null, fileId: null }
  const raw = await readFile(token, file.id)
  return { payload: await decryptPayload(raw, passphrase), fileId: file.id }
}

export async function restoreDrive(token, passphrase) {
  const { payload } = await pullDrive(token, passphrase)
  const raw = payload && payload.payload ? payload.payload : payload
  if (!raw) throw new Error('No backup found in your Google Drive app folder yet.')
  return raw
}

function latest(a, b) {
  return (a.updatedAt || a.createdAt || '') >= (b.updatedAt || b.createdAt || '') ? a : b
}

export function mergePayload(remote, local) {
  if (!remote) return local
  const out = {}
  const keys = new Set([...Object.keys(local || {}), ...Object.keys(remote || {})])
  for (const k of keys) {
    const l = local[k]
    const r = remote[k]
    if (!Array.isArray(l) || !Array.isArray(r)) {
      out[k] = l !== undefined ? l : r
      continue
    }
    const map = new Map()
    for (const item of r) map.set(item.id, item)
    for (const item of l) {
      map.set(item.id, map.has(item.id) ? latest(item, map.get(item.id)) : item)
    }
    out[k] = [...map.values()]
  }
  return out
}

export async function syncDriveNow(token, localPayload, passphrase) {
  const { payload: remoteWrapped, fileId } = await pullDrive(token, passphrase)
  const remote = remoteWrapped && remoteWrapped.payload ? remoteWrapped.payload : remoteWrapped
  const merged = mergePayload(remote, localPayload)
  const envelope = { app: 'SNAPTrackerCO', version: 1, updatedAt: new Date().toISOString(), payload: merged }
  const toStore = passphrase ? await encryptPayload(envelope, passphrase) : envelope
  await writeFile(token, fileId, toStore)
  return { merged, hadRemote: Boolean(remote) }
}
