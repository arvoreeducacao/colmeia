import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildZip } from '../careers/pages/testing.js'
import { FileReaderBusy, FileUnreadable, readIsolated } from './isolated.js'

const word = (xml: string) => buildZip([{ name: 'word/document.xml', data: xml }])

describe('files read in their own process', () => {
  let folder: string
  const program = async (name: string, code: string) => {
    const path = join(folder, `${name}.mjs`)
    await writeFile(path, code)
    return path
  }

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'isolated-'))
  })

  it('returns what the reader found and the reason it refused', async () => {
    expect(await readIsolated('docx', word('<w:p><w:t>Olá &amp; oi</w:t></w:p>'))).toBe('Olá & oi')
    expect(await readIsolated('docx', new Uint8Array([1, 2, 3]))).toBeNull()
    await expect(readIsolated('page', word('x'))).rejects.toMatchObject({ code: 'missing_index' })
    await expect(readIsolated('challenge', new Uint8Array(30))).rejects.toMatchObject({ code: 'not_zip' })
  }, 30_000)

  it('stops a file that takes too long and reads the next one', async () => {
    const endless = await program('endless', 'for (;;) {}')
    const started = Date.now()
    let ticks = 0
    const timer = setInterval(() => ticks++, 20)
    await expect(
      readIsolated('docx', new Uint8Array(), { program: endless, timeoutMs: 600 }),
    ).rejects.toBeInstanceOf(FileUnreadable)
    clearInterval(timer)
    expect(Date.now() - started).toBeLessThan(5_000)
    expect(ticks).toBeGreaterThan(5)
    expect(await readIsolated('docx', word('<w:t>oi</w:t>'))).toBe('oi')
  }, 30_000)

  it('stops a file that needs too much memory', async () => {
    const greedy = await program('greedy', 'const kept = []; for (;;) kept.push(new Array(1e6).fill({}))')
    await expect(readIsolated('docx', new Uint8Array(), { program: greedy })).rejects.toBeInstanceOf(
      FileUnreadable,
    )
  }, 30_000)

  it('gives the reader no setting of the server', async () => {
    process.env.ISOLATED_TEST_SECRET = 'fictional'
    const names = await program(
      'names',
      'process.stdout.write(JSON.stringify({ value: Object.keys(process.env).join() }))',
    )
    const seen = await readIsolated('docx', new Uint8Array(), { program: names })
    delete process.env.ISOLATED_TEST_SECRET
    expect(seen).not.toContain('ISOLATED_TEST_SECRET')
    expect(seen).not.toContain('HOME')
  }, 30_000)

  it('refuses more files than it can hold', async () => {
    const quick = await program('quick', 'process.stdout.write(JSON.stringify({ value: null }))')
    const all = await Promise.allSettled(
      Array.from({ length: 14 }, () => readIsolated('docx', new Uint8Array(), { program: quick })),
    )
    const refused = all.filter((one) => one.status === 'rejected')
    expect(refused).toHaveLength(2)
    expect(refused.every((one) => one.reason instanceof FileReaderBusy)).toBe(true)
  }, 60_000)
})
