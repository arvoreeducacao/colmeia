import pg from 'pg'

pg.types.setTypeParser(1082, (value) => value)

export type Pool = pg.Pool

export function createPool(connectionString: string, options: { searchPath?: string } = {}): pg.Pool {
  return new pg.Pool({
    connectionString,
    options: options.searchPath ? `-c search_path=${options.searchPath}` : undefined,
  })
}
