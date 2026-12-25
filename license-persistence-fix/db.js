const DB_NAME = 'gigledger-co'
const DB_VERSION = 1

const STORES = ['entries', 'clients', 'expenses', 'resources', 'notes', 'attachments', 'settings', 'issuedCodes', 'auditLog']

let dbPromise = null

function openDB() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = (e) => {
      const db = e.target.result
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      dbPromise = null
      reject(req.error)
    }
  })
  return dbPromise
}

function tx(store, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode)
        const os = t.objectStore(store)
        let request
        try {
          request = fn(os)
        } catch (err) {
          reject(err)
          return
        }
        t.oncomplete = () => resolve(request?.result)
        t.onerror = () => reject(t.error)
        t.onabort = () => reject(t.error)
      })
  )
}

const reqP = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

export async function getAll(store) {
  const db = await openDB()
  return reqP(db.transaction(store).objectStore(store).getAll())
}

export async function put(store, obj) {
  return tx(store, 'readwrite', (os) => os.put(obj))
}

export async function putMany(store, objs) {
  return tx(store, 'readwrite', (os) => {
    for (const o of objs) os.put(o)
  })
}

export async function del(store, id) {
  return tx(store, 'readwrite', (os) => os.delete(id))
}

export async function clearStore(store) {
  return tx(store, 'readwrite', (os) => os.clear())
}

export async function getSetting(key, fallback = null) {
  const rows = await getAll('settings')
  const hit = rows.find((r) => r.id === key)
  return hit ? hit.value : fallback
}

export async function setSetting(key, value) {
  return put('settings', { id: key, value, updatedAt: new Date().toISOString() })
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID()
  return 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10)
}

export const ALL_STORES = STORES
