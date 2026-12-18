export type Rgb = { r: number; g: number; b: number }

const HEX = /^#?([0-9a-f]{6})$/i

export function isHex(value: string): boolean {
  return HEX.test(value)
}

export function parseHex(value: string): Rgb {
  const match = HEX.exec(value)
  if (!match?.[1]) throw new Error(`not a hex colour: ${value}`)
  const n = Number.parseInt(match[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

export function toHex({ r, g, b }: Rgb): string {
  const part = (value: number) =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase()
}

export function mix(a: string, b: string, weightOfA: number): string {
  const x = parseHex(a)
  const y = parseHex(b)
  const w = Math.min(1, Math.max(0, weightOfA))
  return toHex({ r: x.r * w + y.r * (1 - w), g: x.g * w + y.g * (1 - w), b: x.b * w + y.b * (1 - w) })
}

function channel(value: number): number {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function luminance(hex: string): number {
  const { r, g, b } = parseHex(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

export const AA = 4.5

export function shadeUntil(colour: string, background: string, minimum = AA, toward?: string): string {
  if (contrast(colour, background) >= minimum) return colour
  const target = toward ?? (luminance(background) > 0.18 ? '#000000' : '#FFFFFF')
  for (let step = 1; step <= 40; step++) {
    const candidate = mix(target, colour, step / 40)
    if (contrast(candidate, background) >= minimum) return candidate
  }
  return target
}

export function textOn(fill: string, dark: string, light = '#FFFFFF'): string {
  return contrast(dark, fill) >= contrast(light, fill) ? dark : light
}
