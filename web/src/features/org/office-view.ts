export type OfficeView = 'plan' | 'scene'

const viewKey = 'colmeia.office.view'

export function readOfficeView(): OfficeView {
  try {
    return globalThis.localStorage?.getItem(viewKey) === 'scene' ? 'scene' : 'plan'
  } catch {
    return 'plan'
  }
}

export function rememberOfficeView(view: OfficeView): void {
  try {
    globalThis.localStorage?.setItem(viewKey, view)
  } catch {}
}
