import pg from 'pg'

pg.types.setTypeParser(1082, (value) => value)

export type Pool = pg.Pool
export type PoolClient = pg.PoolClient

export const POOL_MAX = 8

export function createPool(connectionString: string, options: { searchPath?: string } = {}): pg.Pool {
  return new pg.Pool({
    connectionString,
    max: POOL_MAX,
    options: options.searchPath ? `-c search_path=${options.searchPath}` : undefined,
  })
}
