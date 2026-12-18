import { useReloadable } from '../time/use-reloadable.js'
import { ListeningRequestError } from './api.js'
import { type KeyStatus, loadKeyStatus, loadRecovery, type Recovery } from './e2e-api.js'

export type VaultData = { status: KeyStatus | null; recovery: Recovery | null }

export async function loadVault(): Promise<VaultData> {
  const [status, recovery] = await Promise.all([
    loadKeyStatus().catch((error: unknown) => {
      if (error instanceof ListeningRequestError && error.status === 403) return null
      throw error
    }),
    loadRecovery().catch(() => null),
  ])
  return { status, recovery }
}

export function useVaultData() {
  return useReloadable(() => () => loadVault())
}
