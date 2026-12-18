import { useSyncExternalStore } from 'react'

export const IDLE_LOCK_MS = 15 * 60 * 1000

export type VaultSession = { keyId: string; privateKey: Uint8Array }

const activityEvents = ['pointerdown', 'keydown', 'touchstart'] as const

let current: VaultSession | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let lastTouch = 0
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

function onActivity() {
  touchSession()
}

function clearTimer() {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

function arm() {
  clearTimer()
  timer = setTimeout(lockSession, IDLE_LOCK_MS)
  lastTouch = Date.now()
}

export function getSession(): VaultSession | null {
  return current
}

export function unlockSession(keyId: string, privateKey: Uint8Array): VaultSession {
  lockSession()
  current = { keyId, privateKey }
  arm()
  for (const name of activityEvents) globalThis.addEventListener?.(name, onActivity, { passive: true })
  notify()
  return current
}

export function touchSession(): void {
  if (!current) return
  if (Date.now() - lastTouch < 1000) return
  arm()
}

export function lockSession(): void {
  clearTimer()
  for (const name of activityEvents) globalThis.removeEventListener?.(name, onActivity)
  if (!current) return
  current.privateKey.fill(0)
  current = null
  notify()
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useVaultSession(): VaultSession | null {
  return useSyncExternalStore(subscribeSession, getSession, () => null)
}
