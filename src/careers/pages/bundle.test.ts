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

const pngUri = `data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`

const page = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Vagas</title>
  <link rel="stylesheet" href="css/site.css">
  <style>.hero { color: #222; }</style>
</head>
<body>
  <section class="hero"><img src="img/logo.png" alt="Logo"><h1>{{headline}}</h1></section>
  <img src="{{logoUrl}}" alt=""><img src="https://example.com/a.png" alt="">
</body>
</html>`

describe('page bundle', () => {
  it('turns a folder with index.html, css and images into one template with the files inside', async () => {
    const bundle = await read([
      { name: 'index.html', data: page },
      { name: 'css/site.css', data: 'body { background: url("../img/bg.png"); }' },
      { name: 'css/extra.css', data: '.extra { margin: 0; }' },
      { name: 'img/logo.png', data: pngBytes, stored: true },
      { name: 'img/bg.png', data: pngBytes },
      { name: 'img/unused.png', data: pngBytes },
    ])
    expect(bundle.source.html).toMatch(/^<section class="hero">/)
    expect(bundle.source.html).not.toContain('<head')
    expect(bundle.source.html).not.toContain('<link')
    expect(bundle.source.html).toContain(`<img src="${pngUri}" alt="Logo">`)
    expect(bundle.source.html).toContain('<img src="{{logoUrl}}" alt="">')
    expect(bundle.source.html).toContain('src="https://example.com/a.png"')
    expect(bundle.source.css).toBe(
      `body { background: url("${pngUri}"); }\n\n.extra { margin: 0; }\n\n.hero { color: #222; }`,
    )
    expect(bundle.files.used).toEqual([
      'index.html',
      'css/site.css',
      'css/extra.css',
      'img/logo.png',
      'img/bg.png',
    ])
    expect(bundle.files.ignored).toEqual(['img/unused.png'])
  })

  it('accepts a fragment, a single wrapping folder and the files the system adds', async () => {
    const bundle = await read([
      { name: 'site/', data: '' },
      { name: 'site/index.html', data: '<p>Oi, {{candidateName}}.</p>' },
      { name: 'site/styles.css', data: 'p { margin: 0; }' },
      { name: '__MACOSX/site/._index.html', data: 'x' },
      { name: 'site/.DS_Store', data: 'x' },
    ])
    expect(bundle.source).toEqual({ html: '<p>Oi, {{candidateName}}.</p>', css: 'p { margin: 0; }' })
    expect(bundle.files.used).toEqual(['index.html', 'styles.css'])
    expect(bundle.files.ignored).toEqual(['__MACOSX/site/._index.html', 'site/.DS_Store'])
  })

  it('inlines srcset candidates and keeps their descriptors', async () => {
    const bundle = await read([
      {
        name: 'index.html',
        data: '<picture><source srcset="a.png 1x, b.png 2x"><img src="a.png" alt=""></picture>',
      },
      { name: 'a.png', data: pngBytes },
      { name: 'b.png', data: pngBytes },
    ])
    expect(bundle.source.html).toContain(`srcset="${pngUri} 1x, ${pngUri} 2x"`)
  })

  it('refuses what is not a zip, a zip over 2 MB and a zip without index.html', async () => {
    expect((await rejection(new TextEncoder().encode('<html></html>'))).code).toBe('not_zip')
    expect((await rejection(new Uint8Array(bundleLimits.zipBytes + 1))).code).toBe('too_large')
    expect((await rejection([{ name: 'page.html', data: '<p>x</p>' }])).code).toBe('missing_index')
    expect((await rejection([{ name: 'styles.css', data: 'p{}' }])).code).toBe('missing_index')
  })

  it('refuses scripts and every file type outside the format, naming the files', async () => {
    expect(
      await rejection([
        { name: 'index.html', data: '<p>x</p>' },
        { name: 'app.js', data: 'alert(1)' },
        { name: 'about.html', data: '<p>y</p>' },
        { name: 'data.json', data: '{}' },
      ]),
    ).toEqual({ code: 'file_type', files: ['app.js', 'about.html', 'data.json'] })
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

  it('refuses files over their size, too many files and assets over the total', async () => {
    const big = new Uint8Array(bundleLimits.assetBytes + 1)
    big.set(pngBytes)
    expect(
      await rejection([
        { name: 'index.html', data: '<p>x</p>' },
        { name: 'big.png', data: big },
      ]),
    ).toEqual({ code: 'file_too_large', files: ['big.png'] })
    expect(
      (await rejection([{ name: 'index.html', data: 'x'.repeat(bundleLimits.htmlBytes + 1) }])).files,
    ).toEqual(['index.html'])
    const many = Array.from({ length: bundleLimits.files }, (_, index) => ({
      name: `img/${index}.png`,
      data: pngBytes,
    }))
    expect((await rejection([{ name: 'index.html', data: 'x' }, ...many])).code).toBe('too_many_files')
    const half = new Uint8Array(bundleLimits.assetBytes)
    half.set(pngBytes)
    const assets = ['a', 'b', 'c', 'd'].map((name) => ({ name: `${name}.png`, data: half }))
    expect((await rejection([{ name: 'index.html', data: 'x' }, ...assets])).code).toBe('assets_too_large')
  })

  it('refuses a file whose content does not match its type and text that is not UTF-8', async () => {
    expect(
      await rejection([
        { name: 'index.html', data: '<p>x</p>' },
        { name: 'logo.png', data: '<script>alert(1)</script>' },
      ]),
    ).toEqual({ code: 'wrong_content', files: ['logo.png'] })
    expect(
      await rejection([{ name: 'index.html', data: Uint8Array.from([0x3c, 0x70, 0x3e, 0xe9, 0xff]) }]),
    ).toEqual({
      code: 'encoding',
      files: ['index.html'],
    })
  })

  it('refuses a page that points to a file missing from the zip', async () => {
    expect(
      await rejection([
        { name: 'index.html', data: '<link rel="stylesheet" href="site.css"><img src="logo.png" alt="">' },
      ]),
    ).toEqual({ code: 'missing_file', files: ['site.css', 'logo.png'] })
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
