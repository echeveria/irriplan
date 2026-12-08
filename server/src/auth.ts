import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

// scrypt with the cost stored beside the hash, so it can be raised later
// without locking anyone out: "scrypt$<log2 N>$<r>$<p>$<salt>$<hash>".
const COST = { logN: 15, r: 8, p: 1 }
const KEY_LENGTH = 64

function derive(password: string, salt: Buffer, logN: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { N: 2 ** logN, r, p, maxmem: 256 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, COST.logN, COST.r, COST.p)
  return ['scrypt', COST.logN, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, logN, r, p, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !hash) return false
  const cost = [Number(logN), Number(r), Number(p)]
  if (!cost.every(Number.isInteger) || cost[0] < 10 || cost[0] > 20 || cost[1] > 16 || cost[2] > 4) return false
  const expected = Buffer.from(hash, 'base64url')
  const key = await derive(password, Buffer.from(salt, 'base64url'), cost[0], cost[1], cost[2])
  return key.length === expected.length && timingSafeEqual(key, expected)
}

/** A hash to check against when the account does not exist, so the answer takes as long either way. */
export const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'))

export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

/** Sessions are stored by the hash of their token: a leaked database opens no account. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
