import { describe, expect, it } from 'vitest'
import { BundleError, bundleLimits, readPageBundle } from './bundle.js'
import { inflateRaw } from './inflate.js'
import { buildZip, pngBytes, type ZipFile } from './testing.js'

const read = (files: ZipFile[]) => readPageBundle(buildZip(files), inflateRaw)

async function rejection(files: ZipFile[] | Uint8Array): Promise<{ code: string; files: string[] }> {
  const bytes = files instanceof Uint8Array ? files : buildZip(files)
  const error = await readPageBundle(bytes, inflateRaw).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(BundleError)
  const bundleError = error as BundleError
  return { code: bundleError.code, files: bundleError.files }
}

describe('page bundle', () => {
  it('reads index.html and styles.css at the root, as the format says', async () => {
    const bundle = await read([
      { name: 'index.html', data: '<section class="hero"><h1>{{headline}}</h1></section>\n' },
      { name: 'styles.css', data: '.hero { color: #222; }\n', stored: true },
    ])
    expect(bundle.source).toEqual({
      html: '<section class="hero"><h1>{{headline}}</h1></section>',
      css: '.hero { color: #222; }',
    })
    expect(bundle.files).toEqual({ used: ['index.html', 'styles.css'], ignored: [] })
  })

  it('ignores every other file and names it, so images and scripts never enter the page', async () => {
    const bundle = await read([
      { name: 'index.html', data: '<img src="img/logo.png" alt="Logo">' },
      { name: 'styles.css', data: 'p { margin: 0; }' },
      { name: 'img/logo.png', data: pngBytes },
      { name: 'app.js', data: 'alert(1)' },
      { name: 'css/extra.css', data: '.extra { margin: 0; }' },
    ])
    expect(bundle.source).toEqual({ html: '<img src="img/logo.png" alt="Logo">', css: 'p { margin: 0; }' })
    expect(bundle.files.ignored).toEqual(['img/logo.png', 'app.js', 'css/extra.css'])
  })

  it('accepts a page without styles.css, a single wrapping folder and the files the system adds', async () => {
    const bundle = await read([
      { name: 'site/', data: '' },
      { name: 'site/index.html', data: '<p>Oi, {{candidateName}}.</p>' },
      { name: '__MACOSX/site/._index.html', data: 'x' },
      { name: 'site/.DS_Store', data: 'x' },
    ])
    expect(bundle.source).toEqual({ html: '<p>Oi, {{candidateName}}.</p>', css: '' })
    expect(bundle.files).toEqual({
      used: ['index.html'],
      ignored: ['__MACOSX/site/._index.html', 'site/.DS_Store'],
    })
  })

  it('keeps only the body when index.html is a whole document', async () => {
    const bundle = await read([
      {
        name: 'Index.html',
        data: '<!doctype html><html><head><title>Vagas</title></head><body>\n<p>x</p>\n</body></html>',
      },
      { name: 'Styles.css', data: 'p {}' },
    ])
    expect(bundle.source).toEqual({ html: '<p>x</p>', css: 'p {}' })
    expect(bundle.files.used).toEqual(['Index.html', 'Styles.css'])
  })

  it('refuses what is not a zip, a zip over the request limit and a zip without index.html', async () => {
    expect((await rejection(new TextEncoder().encode('<html></html>'))).code).toBe('not_zip')
    expect((await rejection(new Uint8Array(bundleLimits.zipBytes + 1))).code).toBe('too_large')
    expect((await rejection([{ name: 'page.html', data: '<p>x</p>' }])).code).toBe('missing_index')
    expect(
      (
        await rejection([
          { name: 'a/index.html', data: '<p>x</p>' },
          { name: 'b/styles.css', data: 'p{}' },
        ])
      ).code,
    ).toBe('missing_index')
  })

  it('refuses paths that leave the folder, links, encryption and repeated names', async () => {
    expect(
      await rejection([
        { name: 'index.html', data: '<p>x</p>' },
        { name: '../outside.png', data: pngBytes },
      ]),
    ).toEqual({ code: 'unsafe_path', files: ['../outside.png'] })
    expect((await rejection([{ name: '/etc/index.html', data: 'x' }])).code).toBe('unsafe_path')
    expect((await rejection([{ name: 'index.html', data: 'x', symlink: true }])).code).toBe('unsafe_path')
    expect((await rejection([{ name: 'index.html', data: 'x', encrypted: true }])).code).toBe('encrypted')
    expect((await rejection([{ name: 'index.html', data: 'x', method: 12 }])).code).toBe('unsupported')
    expect(
      (
        await rejection([
          { name: 'index.html', data: 'x' },
          { name: 'index.html', data: 'y' },
        ])
      ).code,
    ).toBe('duplicate')
  })

  it('refuses pages over the characters a version holds, counting characters and not bytes', async () => {
    expect(
      await rejection([{ name: 'index.html', data: 'x'.repeat(bundleLimits.htmlCharacters + 1) }]),
    ).toEqual({ code: 'file_too_large', files: ['index.html'] })
    expect(
      await rejection([
        { name: 'index.html', data: '<p>x</p>' },
        { name: 'styles.css', data: 'x'.repeat(bundleLimits.cssCharacters + 1) },
      ]),
    ).toEqual({ code: 'file_too_large', files: ['styles.css'] })
    const accented = await read([{ name: 'index.html', data: '\u00e9'.repeat(bundleLimits.htmlCharacters) }])
    expect(accented.source.html).toHaveLength(bundleLimits.htmlCharacters)
  })

  it('refuses text that is not UTF-8', async () => {
    expect(
      await rejection([{ name: 'index.html', data: Uint8Array.from([0x3c, 0x70, 0x3e, 0xe9, 0xff]) }]),
    ).toEqual({ code: 'encoding', files: ['index.html'] })
  })

  it('never inflates past the size the zip declares', async () => {
    const zip = buildZip([{ name: 'index.html', data: new Uint8Array(1024 * 1024) }])
    const view = new DataView(zip.buffer)
    const directory = view.getUint32(zip.length - 6, true)
    view.setUint32(22, 10, true)
    view.setUint32(directory + 24, 10, true)
    expect((await rejection(zip)).code).toBe('not_zip')
  })
})
