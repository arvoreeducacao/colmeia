import type { Pool } from '../db/pool.js'
import { createLocalKeyProvider, type KeyProvider } from './keys.js'
import { FieldVault } from './vault.js'

export const testKeys = (): KeyProvider => createLocalKeyProvider(Buffer.alloc(32, 7))

export const createTestVault = (pool: Pool, keys: KeyProvider = testKeys()) => FieldVault.create(pool, keys)
