import { describe, expect, it } from 'vitest'
import { placementStyle, placePopup } from './popup.js'

const phone = { width: 390, height: 844 }
const desktop = { width: 1280, height: 800 }

describe('popup placement', () => {
  it('opens below the field with the field width when there is room', () => {
    expect(
      placePopup({ top: 100, left: 40, bottom: 134, width: 240 }, desktop, {
        minWidth: 180,
        preferredHeight: 300,
      }),
    ).toEqual({ side: 'below', top: 138, left: 40, width: 240, maxHeight: 300 })
  })

  it('opens above when the field is near the bottom of the screen', () => {
    const placement = placePopup({ top: 700, left: 40, bottom: 734, width: 240 }, desktop, {
      preferredHeight: 300,
    })
    expect(placement).toEqual({ side: 'above', bottom: 104, left: 40, width: 240, maxHeight: 300 })
  })

  it('stays inside a 390 px phone screen', () => {
    const calendar = placePopup({ top: 300, left: 200, bottom: 334, width: 160 }, phone, {
      width: 296,
      preferredHeight: 360,
    })
    expect(calendar.left).toBe(86)
    expect(calendar.left + calendar.width).toBeLessThanOrEqual(phone.width - 8)
    const wide = placePopup({ top: 300, left: 0, bottom: 334, width: 600 }, phone, { preferredHeight: 300 })
    expect(wide).toMatchObject({ left: 8, width: 374 })
  })

  it('hides the popup until it has a place', () => {
    expect(placementStyle(null)).toMatchObject({ position: 'fixed', visibility: 'hidden' })
    expect(placementStyle({ side: 'below', top: 10, left: 20, width: 200, maxHeight: 300 })).toEqual({
      position: 'fixed',
      top: 10,
      bottom: undefined,
      left: 20,
      width: 200,
      maxHeight: 300,
    })
  })
})
