import { crc32, deflateRawSync } from 'node:zlib'
import { people } from '../../core/fixtures.js'
import type { Person } from '../../core/types.js'
import { testPerson } from '../testing.js'
import type { Cell, RawTab, VacationSource } from './source.js'

export const sheetPeople: Person[] = [
  testPerson(people.ceo, 'Ana Teste', null, { startDate: '2020-06-01' }),
  testPerson(people.manager, 'Carla Teste', people.ceo, { startDate: '2025-01-06' }),
  testPerson(people.analyst, 'Davi Teste', people.manager, { startDate: '2025-02-10' }),
  testPerson(people.payroll, 'Folha Teste', people.ceo),
  testPerson(people.peopleTeam, 'Gente Teste', people.ceo),
]

export const sampleTabs = (): RawTab[] => [
  {
    name: 'Painel',
    rows: [['Resumo do mês'], ['Pedidos abertos', 2]],
  },
  {
    name: 'Colaboradores',
    rows: [
      [
        'E-mail',
        'Empresa',
        'Tipo de contrato',
        'Time',
        'Cargo',
        'Data de admissão',
        'Matrícula',
        'E-mail do líder',
        'Ativo',
      ],
      [
        'davi.teste@example.com',
        'Empresa Exemplo',
        'CLT',
        'Vendas',
        'Analista',
        '10/02/2025',
        '1042',
        'carla.teste@example.com',
        'Sim',
      ],
      [
        'Carla.Teste@Example.com',
        'Empresa Exemplo',
        'CLT',
        'Vendas',
        'Gerente',
        '06/01/2025',
        1001,
        'ana.teste@example.com',
        true,
      ],
      [
        'zeca.fora@example.com',
        'Empresa Exemplo',
        'PJ',
        'Vendas',
        'Analista',
        '01/03/2024',
        '9999',
        null,
        'Não',
      ],
    ],
  },
  {
    name: 'Períodos aquisitivos',
    rows: [
      [
        'E-mail',
        'Início',
        'Fim',
        'Dias de direito',
        'Dias gozados (folha)',
        'Limite de concessão',
        'Origem',
        'Data base',
      ],
      [
        'davi.teste@example.com',
        '10/02/2025',
        '09/02/2026',
        30,
        10,
        '09/02/2027',
        'Relatório da folha',
        '30/11/2026',
      ],
      [
        'davi.teste@example.com',
        '10/02/2026',
        '09/02/2027',
        '30',
        '0',
        '09/02/2028',
        'Calculado',
        '30/11/2026',
      ],
    ],
  },
  {
    name: 'Solicitações',
    rows: [
      ['Pedidos de férias'],
      [
        'Data de criação',
        'E-mail',
        'Período',
        'Início',
        'Fim',
        'Dias',
        'Dias vendidos',
        'Data de pagamento',
        'Observação',
        'Status',
        'E-mail do líder',
        'Decidido por',
        'Decidido em',
        'Comentário do líder',
        'Enviado ao contador',
        'Enviado em',
        'Coluna extra',
      ],
      [
        '01/12/2026 09:30:00',
        'davi.teste@example.com',
        '10/02/2025 a 09/02/2026',
        '11/01/2027',
        '20/01/2027',
        10,
        2,
        '08/01/2027',
        'Viagem em família',
        'Aprovado',
        'carla.teste@example.com',
        'carla.teste@example.com',
        '02/12/2026 14:00:00',
        'Boa viagem',
        'Sim',
        '03/12/2026 10:00',
        'x',
      ],
      [
        '05/12/2026 08:00',
        'carla.teste@example.com',
        '2025',
        '01/03/2027',
        '15/03/2027',
        15,
        null,
        null,
        null,
        'Pendente',
        'ana.teste@example.com',
        null,
        null,
        null,
        'Não',
        null,
      ],
      [
        '06/12/2026',
        'davi.teste@example.com',
        null,
        '04/12/2026',
        '05/12/2026',
        3,
        null,
        null,
        null,
        'Recusada',
        'carla.teste@example.com',
        'carla.teste@example.com',
        '06/12/2026 18:00',
        'Pouco tempo antes',
      ],
      [
        '07/12/2026',
        'zeca.fora@example.com',
        null,
        '11/01/2027',
        '20/01/2027',
        10,
        null,
        null,
        null,
        'Aprovado',
      ],
      [
        '08/12/2026',
        'davi.teste@example.com',
        null,
        '20/01/2027',
        '10/01/2027',
        10,
        null,
        null,
        null,
        'Pendente',
      ],
      [
        '09/12/2026',
        'davi.teste@example.com',
        null,
        '01/02/2027',
        '05/02/2027',
        5,
        null,
        null,
        null,
        'Em espera',
      ],
      [],
    ],
  },
  {
    name: 'Feriados',
    rows: [
      ['Data', 'Nome'],
      ['24/12/2026', 'Véspera de Natal'],
      ['31/12/2026', 'Véspera de Ano Novo'],
      ['20/01/2027', 'Dia do padroeiro'],
      ['sem data', 'Linha quebrada'],
    ],
  },
  {
    name: 'Configurações',
    rows: [
      ['Admins da folha', 'folha.teste@example.com, gente.teste@example.com', 'fora.teste@example.com'],
      ['Aprovador padrão', 'ana.teste@example.com'],
      ['Antecedência mínima (dias)', '30 dias'],
    ],
  },
]

export const staticSource = (tabs: () => RawTab[]): VacationSource => ({ read: async () => tabs() })

const escapeXml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function zipOf(files: Record<string, string>): Buffer {
  const locals: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content, 'utf8')
    const compressed = deflateRawSync(data)
    const nameBytes = Buffer.from(name, 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc32(data), 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, compressed)
    directory.push(central, nameBytes)
    offset += local.length + nameBytes.length + compressed.length
  }
  const directoryBytes = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(directoryBytes.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directoryBytes, end])
}

const columnName = (index: number) => {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

export function xlsxOf(tabs: readonly RawTab[]): Buffer {
  const strings: string[] = []
  const stringIndex = (value: string) => {
    const found = strings.indexOf(value)
    if (found >= 0) return found
    strings.push(value)
    return strings.length - 1
  }
  const cellXml = (cell: Cell, reference: string) => {
    if (cell === null) return ''
    if (typeof cell === 'number') return `<c r="${reference}"><v>${cell}</v></c>`
    if (typeof cell === 'boolean') return `<c r="${reference}" t="b"><v>${cell ? 1 : 0}</v></c>`
    return `<c r="${reference}" t="s"><v>${stringIndex(cell)}</v></c>`
  }
  const files: Record<string, string> = {}
  tabs.forEach((tab, index) => {
    const rows = tab.rows
      .map((row, rowIndex) => {
        const cells = row
          .map((cell, column) => cellXml(cell, `${columnName(column)}${rowIndex + 1}`))
          .join('')
        return cells ? `<row r="${rowIndex + 1}">${cells}</row>` : ''
      })
      .join('')
    files[`xl/worksheets/sheet${index + 1}.xml`] =
      `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rows}</sheetData></worksheet>`
  })
  files['xl/workbook.xml'] =
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${tabs
      .map(
        (tab, index) =>
          `<sheet name="${escapeXml(tab.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
      )
      .join('')}</sheets></workbook>`
  files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0" encoding="UTF-8"?><Relationships>${tabs
    .map((_, index) => `<Relationship Id="rId${index + 1}" Target="worksheets/sheet${index + 1}.xml"/>`)
    .join('')}</Relationships>`
  files['xl/sharedStrings.xml'] =
    `<?xml version="1.0" encoding="UTF-8"?><sst>${strings.map((value) => `<si><t xml:space="preserve">${escapeXml(value)}</t></si>`).join('')}</sst>`
  return zipOf(files)
}
