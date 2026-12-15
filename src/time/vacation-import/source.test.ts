import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseCsv } from './csv.js'
import { createFileVacationSource } from './source.js'
import { sampleTabs, xlsxOf, zipOf } from './testing.js'
import { InvalidWorkbook, readXlsx } from './xlsx.js'

const folders: string[] = []
const folder = async () => {
  const path = await mkdtemp(join(tmpdir(), 'vacation-import-'))
  folders.push(path)
  return path
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

describe('csv', () => {
  it('reads quoted fields, doubled quotes, line breaks inside quotes and a byte order mark', () => {
    const text =
      '\uFEFFE-mail,Observação\r\n"davi.teste@example.com","Diz ""oi""\nem duas linhas"\r\nana.teste@example.com,\n'
    expect(parseCsv(text)).toEqual([
      ['E-mail', 'Observação'],
      ['davi.teste@example.com', 'Diz "oi"\nem duas linhas'],
      ['ana.teste@example.com', ''],
    ])
  })

  it('uses semicolons when the header has more of them than commas', () => {
    expect(parseCsv('Início;Fim;Dias\n10/01/2027;19/01/2027;10,5')).toEqual([
      ['Início', 'Fim', 'Dias'],
      ['10/01/2027', '19/01/2027', '10,5'],
    ])
  })
})

describe('xlsx', () => {
  it('reads every tab with strings, numbers, booleans and gaps in place', () => {
    const tabs = sampleTabs()
    const read = readXlsx(xlsxOf(tabs))
    expect(read.map((tab) => tab.name)).toEqual(tabs.map((tab) => tab.name))
    const requests = read.find((tab) => tab.name === 'Solicitações')
    expect(requests?.rows[0]).toEqual(['Pedidos de férias'])
    expect(requests?.rows[2]?.slice(0, 7)).toEqual([
      '01/12/2026 09:30:00',
      'davi.teste@example.com',
      '10/02/2025 a 09/02/2026',
      '11/01/2027',
      '20/01/2027',
      10,
      2,
    ])
    expect(requests?.rows[3]?.slice(5, 8)).toEqual([15, null, null])
    const people = read.find((tab) => tab.name === 'Colaboradores')
    expect(people?.rows[2]?.[8]).toBe(true)
  })

  it('reads inline strings, rich text runs and escaped characters', () => {
    const file = zipOf({
      'xl/workbook.xml':
        '<workbook><sheets><sheet name="Feriados &amp; folgas" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/a.xml"/></Relationships>',
      'xl/sharedStrings.xml':
        '<sst><si><r><t>Véspera</t></r><r><t xml:space="preserve"> de Natal</t></r><rPh><t>x</t></rPh></si></sst>',
      'xl/worksheets/a.xml':
        '<worksheet><sheetData><row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2" t="inlineStr"><is><t>A &lt; B</t></is></c><c r="D2" t="e"><v>#N/A</v></c><c r="E2"/></row></sheetData></worksheet>',
    })
    expect(readXlsx(file)).toEqual([
      { name: 'Feriados & folgas', rows: [[], [null, 'Véspera de Natal', 'A < B', null, null]] },
    ])
  })

  it('refuses a file that is not a workbook', () => {
    expect(() => readXlsx(Buffer.from('not a zip'))).toThrow(InvalidWorkbook)
    expect(() => readXlsx(zipOf({ 'other.txt': 'x' }))).toThrow(InvalidWorkbook)
  })
})

describe('file source', () => {
  it('reads an exported workbook', async () => {
    const path = join(await folder(), 'export.xlsx')
    await writeFile(path, xlsxOf(sampleTabs()))
    const tabs = await createFileVacationSource(path).read()
    expect(tabs).toHaveLength(sampleTabs().length)
  })

  it('reads a folder with one csv per tab, named after the file', async () => {
    const path = await folder()
    await writeFile(join(path, 'Feriados.csv'), 'Data,Nome\n24/12/2026,Véspera de Natal\n')
    await writeFile(join(path, 'Configurações.csv'), 'Aprovador padrão,ana.teste@example.com\n')
    await writeFile(join(path, 'notes.txt'), 'ignored')
    const tabs = await createFileVacationSource(path).read()
    expect(tabs).toEqual([
      { name: 'Configurações', rows: [['Aprovador padrão', 'ana.teste@example.com']] },
      {
        name: 'Feriados',
        rows: [
          ['Data', 'Nome'],
          ['24/12/2026', 'Véspera de Natal'],
        ],
      },
    ])
  })
})
