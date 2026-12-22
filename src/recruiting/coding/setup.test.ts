import { describe, expect, it } from 'vitest'
import { inflateRaw } from '../../careers/pages/inflate.js'
import { buildZip, type ZipFile } from '../../careers/pages/testing.js'
import {
  allowedSetup,
  checkClaudeMd,
  checkSetup,
  nameFromArchive,
  pastedSkill,
  readSkillZip,
  SETUP_LIMITS,
  setupView,
  skillNameFrom,
  withSkills,
} from './setup.js'

const SKILL = '---\nname: review-helper\ndescription: "Reviews diffs"\n---\nRead the diff first.\n'

const read = (files: ZipFile[]) => readSkillZip(buildZip(files), inflateRaw)
const file = (name: string, data: string | Uint8Array = 'x'): ZipFile => ({ name, data })
const codeOf = (work: () => unknown) => {
  try {
    work()
  } catch (error) {
    return (error as { code?: string }).code
  }
}

describe('what the candidate brings', () => {
  it('takes a pasted skill and names it from the field or the frontmatter', () => {
    expect(pastedSkill(SKILL, null)).toEqual({
      name: 'review-helper',
      files: [{ path: 'SKILL.md', content: SKILL }],
    })
    expect(pastedSkill(SKILL, ' Revisão de código ').name).toBe('revisao-de-codigo')
    expect(pastedSkill('text', '../../evil').name).toBe('evil')
    expect(skillNameFrom('---')).toBe('')
  })

  it('refuses a skill without a name, without text or too large', () => {
    expect(codeOf(() => pastedSkill('no frontmatter', ''))).toBe('skill_no_name')
    expect(codeOf(() => pastedSkill('  ', 'x'))).toBe('skill_empty')
    expect(codeOf(() => pastedSkill('a\0', 'x'))).toBe('file_not_text')
    expect(codeOf(() => pastedSkill('a'.repeat(SETUP_LIMITS.fileBytes + 1), 'x'))).toBe('file_too_large')
  })

  it('treats a blank CLAUDE.md as none and refuses a huge one', () => {
    expect(checkClaudeMd(' \n')).toBeNull()
    expect(checkClaudeMd('- plan first')).toBe('- plan first')
    expect(codeOf(() => checkClaudeMd('a'.repeat(SETUP_LIMITS.claudeMdBytes + 1)))).toBe(
      'claude_md_too_large',
    )
  })

  it('replaces a skill of the same name and keeps the limits', () => {
    const first = withSkills({ skills: [], claudeMd: null, mcpServers: [] }, [
      pastedSkill('one', 'a'),
      pastedSkill('two', 'b'),
    ])
    const second = withSkills(first, [pastedSkill('three', 'a')])
    expect(second.skills.map((skill) => [skill.name, skill.files[0]?.content])).toEqual([
      ['b', 'two'],
      ['a', 'three'],
    ])
    const many = Array.from({ length: SETUP_LIMITS.skills + 1 }, (_, i) => pastedSkill('x', `s${i}`))
    expect(codeOf(() => withSkills(first, many))).toBe('too_many_skills')
    const heavy = Array.from({ length: 5 }, (_, i) => pastedSkill('x'.repeat(500 * 1024), `s${i}`))
    expect(codeOf(() => checkSetup({ skills: heavy, claudeMd: null, mcpServers: [] }))).toBe(
      'setup_too_large',
    )
  })

  it('shows names, descriptions and sizes, and drops what the team turned off', () => {
    const setup = { skills: [pastedSkill(SKILL, null)], claudeMd: 'hi', mcpServers: [] }
    expect(setupView(setup)).toEqual({
      skills: [
        {
          name: 'review-helper',
          description: 'Reviews diffs',
          files: [{ path: 'SKILL.md', size: Buffer.byteLength(SKILL) }],
        },
      ],
      claudeMd: 'hi',
      mcpServers: [],
    })
    expect(allowedSetup(setup, { skills: false, claudeMd: true, mcpServers: true })).toEqual({
      skills: [],
      claudeMd: 'hi',
      mcpServers: [],
    })
  })
})

describe('the skill zip', () => {
  it('reads one folder, several folders and a bare SKILL.md', async () => {
    const one = await read([
      file('review-helper/notes/list.md', '- one'),
      file('review-helper/SKILL.md', SKILL),
    ])
    expect(one.skills).toEqual([
      {
        name: 'review-helper',
        files: [
          { path: 'SKILL.md', content: SKILL },
          { path: 'notes/list.md', content: '- one' },
        ],
      },
    ])
    const many = await read([
      file('skills/a/SKILL.md'),
      file('skills/b/SKILL.md'),
      file('skills/README.md'),
      file('__MACOSX/._a'),
    ])
    expect(many.skills.map((skill) => skill.name)).toEqual(['a', 'b'])
    expect(many.skipped).toEqual([{ path: 'skills/README.md', reason: 'outside' }])
    expect((await read([file('SKILL.md', SKILL)])).skills[0]?.name).toBe('review-helper')
    const plain = await read([file('SKILL.md', 'plain')])
    expect(nameFromArchive(plain, 'Meu Guia.zip')[0]?.name).toBe('meu-guia')
    expect(nameFromArchive(plain, '.zip')[0]?.name).toBe('skill')
    expect(nameFromArchive(many, 'other.zip').map((skill) => skill.name)).toEqual(['a', 'b'])
  })

  it('leaves hidden, binary and huge files out, and says so', async () => {
    const { skills, skipped } = await read([
      file('s/SKILL.md', 'a'),
      file('s/logo.png', Uint8Array.from([0x89, 0x50, 0])),
      file('s/latin.md', Uint8Array.from([0xff, 0xfe, 0x41])),
      file('s/huge.md', 'a'.repeat(SETUP_LIMITS.fileBytes + 1)),
      file('s/.git/config'),
      file('s/.git/HEAD'),
      file('s/node_modules/x/index.js'),
    ])
    expect(skills).toEqual([{ name: 's', files: [{ path: 'SKILL.md', content: 'a' }] }])
    expect(skipped).toEqual([
      { path: 's/logo.png', reason: 'binary' },
      { path: 's/latin.md', reason: 'binary' },
      { path: 's/huge.md', reason: 'too_large' },
      { path: 's/.git/', reason: 'hidden' },
      { path: 's/node_modules/', reason: 'hidden' },
    ])
  })

  it('accepts accented and spaced names, the way people name files', async () => {
    const { skills } = await read([file('s/SKILL.md'), file('s/refs/padrões.md'), file('s/Guia (v2).md')])
    expect(skills[0]?.files.map((item) => item.path)).toEqual(['SKILL.md', 'Guia (v2).md', 'refs/padrões.md'])
  })

  it.each<[string, ZipFile[], string]>([
    ['a path that leaves the folder', [file('s/SKILL.md'), file('s/../../etc/x')], 'zip_unsafe'],
    ['a link', [file('s/SKILL.md'), { ...file('s/link'), symlink: true }], 'zip_unsafe'],
    ['a password', [{ ...file('s/SKILL.md'), encrypted: true }], 'zip_encrypted'],
    ['an odd file name', [file('s/SKILL.md'), file('s/a:b.md')], 'file_bad_name'],
    ['a folder too deep', [file('s/SKILL.md'), file('s/1/2/3/4/5/6/7/8.md')], 'file_bad_name'],
    ['no skill', [file('a/README.md')], 'zip_no_skill'],
    ['a skill inside another', [file('a/SKILL.md'), file('a/b/SKILL.md')], 'zip_nested_skill'],
    ['two skills with one name', [file('x/a/SKILL.md'), file('y/a/SKILL.md')], 'zip_same_name'],
    ['a binary SKILL.md', [file('s/SKILL.md', Uint8Array.from([0x41, 0]))], 'file_not_text'],
    ['a huge SKILL.md', [file('s/SKILL.md', 'a'.repeat(SETUP_LIMITS.fileBytes + 1))], 'file_too_large'],
    [
      'too many files',
      Array.from({ length: SETUP_LIMITS.files + 1 }, (_, i) => file(i ? `s/f${i}.md` : 's/SKILL.md')),
      'too_many_files',
    ],
  ])('refuses %s', async (_name, files, code) => {
    await expect(read(files)).rejects.toMatchObject({ code })
  })

  it('refuses what is not a zip', async () => {
    await expect(
      readSkillZip(new TextEncoder().encode('not a zip, just some text here'), inflateRaw),
    ).rejects.toMatchObject({ code: 'zip_invalid' })
  })
})
