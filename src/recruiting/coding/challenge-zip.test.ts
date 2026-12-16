import { describe, expect, it } from 'vitest'
import { inflateRaw } from '../../careers/pages/inflate.js'
import { buildZip, pngBytes, type ZipFile } from '../../careers/pages/testing.js'
import { DEFAULT_RUBRIC, readChallengeZip } from './challenge-zip.js'
import { overlay, secretFiles } from './checking.js'

const read = (files: ZipFile[]) => readChallengeZip(buildZip(files), inflateRaw)

describe('challenge zip', () => {
  it('sorts the package into brief, starter, hidden checks, reference and team files', async () => {
    const imported = await read([
      {
        name: 'estoque/colmeia.json',
        data: JSON.stringify({ title: 'Estoque', minutes: 90, traps: [{ label: 'Fuso' }] }),
      },
      { name: 'estoque/README.md', data: '# O estoque que não fecha\n\nCorrija o saldo.' },
      { name: 'estoque/rubrica.md', data: 'Correção primeiro.' },
      { name: 'estoque/stock.py', data: 'def balance():\n    return 0\n' },
      { name: 'estoque/requirements.txt', data: 'pytest\n' },
      { name: 'estoque/hidden-tests/test_stock.py', data: 'def test_balance(): ...' },
      { name: 'estoque/solucao/stock.py', data: 'def balance():\n    return 42\n' },
      { name: 'estoque/defesa/perguntas.md', data: 'Por que assim?' },
      { name: 'estoque/node_modules/x/index.js', data: '' },
      { name: 'estoque/logo.png', data: pngBytes },
    ])
    expect(imported.input).toMatchObject({
      title: 'Estoque',
      brief: '# O estoque que não fecha\n\nCorrija o saldo.',
      rubric: 'Correção primeiro.',
      durationMinutes: 90,
      setupCommand: null,
      hiddenFiles: [{ path: '.colmeia-checks/test_stock.py', content: 'def test_balance(): ...' }],
      checks: [{ name: 'Testes escondidos', command: 'python3 -m pytest -q .colmeia-checks' }],
      traps: [{ label: 'Fuso', description: '' }],
    })
    expect(imported.input.starterFiles.map((file) => file.path).sort()).toEqual([
      'README.md',
      'requirements.txt',
      'stock.py',
    ])
    expect(imported.referenceFiles).toEqual([
      { path: 'stock.py', content: 'def balance():\n    return 42\n' },
    ])
    expect(imported.ignored).toEqual(
      expect.arrayContaining(['estoque/node_modules/x/index.js', 'defesa/perguntas.md', 'logo.png']),
    )
  })

  it('takes the title from the brief and a default rubric and node checks without a manifest', async () => {
    const imported = await read([
      { name: 'challenge.md', data: '# Fila de pedidos\n\nTexto.' },
      { name: 'queue.js', data: 'export const next = () => null\n' },
      { name: 'hidden/queue.test.js', data: 'test' },
    ])
    expect(imported.input).toMatchObject({
      title: 'Fila de pedidos',
      rubric: DEFAULT_RUBRIC,
      durationMinutes: 60,
      checks: [{ command: 'node --test .colmeia-checks/' }],
    })
  })

  it('names what is missing or wrong', async () => {
    await expect(read([{ name: 'a.py', data: '' }])).rejects.toMatchObject({ code: 'missing_brief' })
    await expect(
      read([
        { name: 'README.md', data: '# A' },
        { name: 'a.py', data: '' },
      ]),
    ).rejects.toMatchObject({ code: 'no_hidden_checks' })
    await expect(
      read([
        { name: 'colmeia.json', data: '{"title": 3}' },
        { name: 'README.md', data: '# A' },
      ]),
    ).rejects.toMatchObject({ code: 'bad_manifest' })
    await expect(
      read([
        { name: 'colmeia.json', data: JSON.stringify({ title: 'A', minutes: 900 }) },
        { name: 'README.md', data: '# A' },
      ]),
    ).rejects.toMatchObject({ code: 'bad_manifest' })
    await expect(readChallengeZip(new Uint8Array([1, 2, 3]), inflateRaw)).rejects.toMatchObject({
      code: 'not_zip',
    })
    await expect(read([{ name: '../escape.py', data: '' }])).rejects.toMatchObject({ code: 'unsafe_path' })
  })

  it('finds secrets and lays the reference over the starter', () => {
    const awsLike = ['AKIA', 'Q'.repeat(16)].join('')
    expect(
      secretFiles([
        { path: '.env', content: 'A=1' },
        { path: '.env.example', content: 'A=' },
        { path: 'config.js', content: `const key = '${awsLike}'` },
        { path: 'ok.js', content: 'const skip = 1' },
      ]),
    ).toEqual(['.env', 'config.js'])
    expect(
      overlay(
        [
          { path: 'a.py', content: 'old' },
          { path: 'b.py', content: 'b' },
        ],
        [{ path: 'a.py', content: 'new' }],
      ),
    ).toEqual([
      { path: 'b.py', content: 'b' },
      { path: 'a.py', content: 'new' },
    ])
  })
})
