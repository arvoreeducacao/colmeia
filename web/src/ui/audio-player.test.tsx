import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AudioPlayer, clock, seekKey } from './audio-player.js'

describe('audio player', () => {
  it('writes the time as minutes and seconds', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(400)).toBe('6:40')
    expect(clock(3725)).toBe('1:02:05')
    expect(clock(Number.NaN)).toBe('0:00')
  })

  it('moves with the keys of a slider and stays inside the recording', () => {
    expect(seekKey('ArrowRight', 10, 60)).toBe(15)
    expect(seekKey('ArrowLeft', 2, 60)).toBe(0)
    expect(seekKey('PageUp', 50, 60)).toBe(60)
    expect(seekKey('Home', 30, 60)).toBe(0)
    expect(seekKey('End', 30, 60)).toBe(60)
    expect(seekKey('a', 30, 60)).toBeNull()
  })

  it('draws its own controls with a name for screen readers', () => {
    const html = renderToStaticMarkup(<AudioPlayer src="/call.mp3" label="Gravação" duration={215} />)
    expect(html).toContain('<audio src="/call.mp3" preload="metadata">')
    expect(html).not.toContain('controls')
    expect(html).toContain('aria-label="Tocar"')
    expect(html).toContain('role="slider" tabindex="0" aria-label="Gravação"')
    expect(html).toContain('aria-valuemax="215"')
    expect(html).toContain('aria-valuetext="0:00 de 3:35"')
  })

  it('says when there is no recording', () => {
    expect(renderToStaticMarkup(<AudioPlayer src={null} label="Gravação" />)).toContain('Sem gravação')
  })
})
