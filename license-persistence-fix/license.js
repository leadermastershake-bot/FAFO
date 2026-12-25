export const APP_SECRET = 'SNAPTrackerCO::LMShake::v1'
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

function rotr(n, x) { return (x >>> n) | (x << (32 - n)) }
function sha256Bytes(msgBytes) {
  const K = new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ])
  const l = msgBytes.length * 8
  const withOne = new Uint8Array(((msgBytes.length + 9 + 63) >> 6) << 6)
  withOne.set(msgBytes)
  withOne[msgBytes.length] = 0x80
  const view = new DataView(withOne.buffer)
  view.setUint32(withOne.length - 4, l >>> 0, false)
  view.setUint32(withOne.length - 8, Math.floor(l / 4294967296), false)
  let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19
  const w = new Uint32Array(64)
  for (let i=0;i<withOne.length;i+=64){
    for(let j=0;j<16;j++) w[j]=view.getUint32(i+j*4,false)
    for(let j=16;j<64;j++){
      const s0=(rotr(7,w[j-15])^rotr(18,w[j-15])^(w[j-15]>>>3))>>>0
      const s1=(rotr(17,w[j-2])^rotr(19,w[j-2])^(w[j-2]>>>10))>>>0
      w[j]=(w[j-16]+s0+w[j-7]+s1)>>>0
    }
    let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7
    for(let j=0;j<64;j++){
      const S1=(rotr(6,e)^rotr(11,e)^rotr(25,e))>>>0
      const ch=((e&f)^(~e&g))>>>0
      const t1=(h+S1+ch+K[j]+w[j])>>>0
      const S0=(rotr(2,a)^rotr(13,a)^rotr(22,a))>>>0
      const maj=((a&b)^(a&c)^(b&c))>>>0
      const t2=(S0+maj)>>>0
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0
    }
    h0=(h0+a)>>>0; h1=(h1+b)>>>0; h2=(h2+c)>>>0; h3=(h3+d)>>>0; h4=(h4+e)>>>0; h5=(h5+f)>>>0; h6=(h6+g)>>>0; h7=(h7+h)>>>0
  }
  const out=new Uint8Array(32); const dv=new DataView(out.buffer)
  ;[h0,h1,h2,h3,h4,h5,h6,h7].forEach((v,i)=>dv.setUint32(i*4,v,false))
  return out
}
function hmacSha256(keyBytes, msgBytes){
  const block=64
  let k=keyBytes
  if(k.length>block) k=sha256Bytes(k)
  const ipad=new Uint8Array(block), opad=new Uint8Array(block)
  for(let i=0;i<block;i++){ const b=k[i]||0; ipad[i]=b^0x36; opad[i]=b^0x5c }
  const inner=new Uint8Array(block+msgBytes.length); inner.set(ipad); inner.set(msgBytes,block)
  const innerHash=sha256Bytes(inner)
  const outer=new Uint8Array(block+innerHash.length); outer.set(opad); outer.set(innerHash,block)
  return sha256Bytes(outer)
}

async function hmacBuf(msg) {
  const enc = new TextEncoder()
  const keyBytes = enc.encode(APP_SECRET)
  const msgBytes = enc.encode(msg)
  try {
    if (globalThis.crypto?.subtle) {
      const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      const sig = await crypto.subtle.sign('HMAC', key, msgBytes)
      return new Uint8Array(sig)
    }
  } catch {}
  return hmacSha256(keyBytes, msgBytes)
}

export function toB32(bytes, len) {
  let out = ''
  let bits = 0
  let acc = 0
  for (const b of bytes) {
    acc = (acc << 8) | b
    bits += 8
    while (bits >= 5 && out.length < len) {
      out += B32[(acc >>> (bits - 5)) & 31]
      bits -= 5
    }
    if (out.length >= len) break
  }
  while (out.length < len) out += B32[0]
  return out
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

export function formatCode(raw) {
  return raw.replace(/(.{4})/g, '$1-').replace(/-$/, '')
}

export async function deriveCode(email, year) {
  const digest = await hmacBuf(`${normalizeEmail(email)}|${year}|${APP_SECRET}`)
  return formatCode(toB32(digest, 16))
}

export async function currentYear() {
  return new Date().getFullYear()
}

export async function validateCode(email, code) {
  const norm = normalizeEmail(email)
  const clean = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (!norm) return { ok: false, error: 'Missing email. Sign in with the email the code was issued for.' }
  if (!clean) return { ok: false, error: 'Enter the license code you received.' }
  const thisYear = new Date().getFullYear()
  for (const y of [thisYear, thisYear - 1]) {
    const expected = await deriveCode(norm, y)
    if (clean === expected.replace(/-/g, '')) {
      const activatedAt = Date.now()
      return {
        ok: true,
        activated: true,
        activatedAt,
        email: norm,
        year: y,
        expiresAt: activatedAt + 365 * 24 * 60 * 60 * 1000,
        code: expected,
      }
    }
  }
  return { ok: false, error: 'That code does not match this email for the current or prior year. Double-check the email used for payment and the code exactly as provided.' }
}

export function licenseActive(license) {
  if (!license || (!license.activated && !license.code)) return false
  return Date.now() < (license.expiresAt || 0)
}

export function daysRemaining(license) {
  if (!licenseActive(license)) return 0
  return Math.max(0, Math.ceil((license.expiresAt - Date.now()) / 86400000))
}
