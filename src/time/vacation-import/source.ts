import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { readIsolated } from '../../files/isolated.js'
import { parseCsv } from './csv.js'

export type Cell = string | number | boolean | null

export type RawTab = { name: string; rows: Cell[][] }

export type VacationSource = {
  read(): Promise<RawTab[]>
}

export const sourceName = 'vacation_sheet'

export function createFileVacationSource(path: string): VacationSource {
  return {
    async read() {
      if ((await stat(path)).isDirectory()) {
        const files = (await readdir(path)).filter((file) => extname(file).toLowerCase() === '.csv').sort()
        return Promise.all(
          files.map(async (file) => ({
            name: basename(file, extname(file)),
            rows: parseCsv(await readFile(join(path, file), 'utf8')),
          })),
        )
      }
      if (extname(path).toLowerCase() === '.csv') {
        return [{ name: basename(path, extname(path)), rows: parseCsv(await readFile(path, 'utf8')) }]
      }
      return readIsolated('workbook', await readFile(path))
    },
  }
}
