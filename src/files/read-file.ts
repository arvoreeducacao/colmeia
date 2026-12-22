import type { FileKind } from './isolated.js'

const readers: Record<FileKind, (bytes: Buffer) => Promise<unknown>> = {
  async docx(bytes) {
    return (await import('../recruiting/docx.js')).docxText(bytes)
  },
  async page(bytes) {
    const [{ readPageBundle }, { inflateRaw }] = await Promise.all([
      import('../careers/pages/bundle.js'),
      import('../careers/pages/inflate.js'),
    ])
    return readPageBundle(bytes, inflateRaw)
  },
  async challenge(bytes) {
    const [{ readChallengeZip }, { inflateRaw }] = await Promise.all([
      import('../recruiting/coding/challenge-zip.js'),
      import('../careers/pages/inflate.js'),
    ])
    return readChallengeZip(bytes, inflateRaw)
  },
  async skills(bytes) {
    const [{ readSkillZip }, { inflateRaw }] = await Promise.all([
      import('../recruiting/coding/setup.js'),
      import('../careers/pages/inflate.js'),
    ])
    return readSkillZip(bytes, inflateRaw)
  },
  async workbook(bytes) {
    return (await import('../time/vacation-import/xlsx.js')).readXlsx(bytes)
  },
}

const chunks: Buffer[] = []
for await (const chunk of process.stdin) chunks.push(chunk as Buffer)

const answer = await readers[process.argv[2] as FileKind](Buffer.concat(chunks)).then(
  (value) => ({ value: value ?? null }),
  (error: unknown) => {
    const { code, files } = error as { code?: unknown; files?: unknown }
    return {
      failure: { code: typeof code === 'string' ? code : null, files: Array.isArray(files) ? files : [] },
    }
  },
)
process.stdout.write(JSON.stringify(answer))
