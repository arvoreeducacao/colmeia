import { signState, verifyState } from '../../auth/state.js'

const SEPARATOR = '~'

export function signConnectState(secret: string, personId: string, nonce: string, nowMs: number): string {
  return signState(secret, `${nonce}${SEPARATOR}${personId}`, nowMs)
}

export function verifyConnectState(
  secret: string,
  state: string,
  nowMs: number,
): { nonce: string; personId: string } | undefined {
  const bound = verifyState(secret, state, nowMs)
  if (!bound) return undefined
  const [nonce, personId, ...rest] = bound.split(SEPARATOR)
  if (!nonce || !personId || rest.length > 0) return undefined
  return { nonce, personId }
}
