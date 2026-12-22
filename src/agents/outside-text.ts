export function withoutTags(text: string, tags: readonly string[]): string {
  return text.replace(new RegExp(`<(?=/?(?:${tags.join('|')})\\b)`, 'gi'), '‹')
}
