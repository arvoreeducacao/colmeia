import type { Feature } from './feature.js'

export function collectFeatures(modules: Record<string, Feature>): Feature[] {
  const features = Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, feature]) => feature)
  const ids = new Set<string>()
  for (const feature of features) {
    if (ids.has(feature.id)) throw new Error(`feature ${feature.id} is registered twice`)
    ids.add(feature.id)
  }
  return features
}

export const features: Feature[] = collectFeatures(
  import.meta.glob<Feature>('../features/*/feature.tsx', { eager: true, import: 'feature' }),
)
