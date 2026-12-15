export type Org = {
  name: string
  domain: string
  label: string
  tld: string
  reportEmail: string
  privacyEmail: string
  address: (localPart: string) => string
  lookalike: {
    hyphen: (word: string, tld?: string) => string
    typo: () => string
    otherTld: () => string
    trap: (host: string) => string
  }
}

function splitDomain(domain: string): { label: string; tld: string } {
  const parts = domain.toLowerCase().split('.').filter(Boolean)
  if (parts.length < 2) return { label: parts[0] ?? 'empresa', tld: 'com' }
  const last = parts[parts.length - 1]
  const secondLast = parts[parts.length - 2]
  const isSecondLevelTld = parts.length >= 3 && last.length === 2 && secondLast.length <= 3
  if (isSecondLevelTld) return { label: parts[parts.length - 3], tld: `${secondLast}.${last}` }
  return { label: secondLast, tld: last }
}

function typoLabel(label: string): string {
  if (label.includes('m')) return label.replace('m', 'rn')
  if (label.includes('o')) return label.replace('o', '0')
  const vowels = 'aeiou'
  const middle = Math.floor(label.length / 2)
  for (let i = middle; i < label.length; i++) {
    if (!vowels.includes(label[i])) return label.slice(0, i + 1) + label[i] + label.slice(i + 1)
  }
  return `${label}${label[label.length - 1]}`
}

export function buildOrg(name: string, domain: string, reportEmail = '', privacyEmail = ''): Org {
  const cleanDomain = domain.trim().toLowerCase()
  const { label, tld } = splitDomain(cleanDomain)
  return {
    name,
    domain: cleanDomain,
    label,
    tld,
    reportEmail: reportEmail.trim(),
    privacyEmail: privacyEmail.trim(),
    address: (localPart) => `${localPart}@${cleanDomain}`,
    lookalike: {
      hyphen: (word, otherTld = 'com') => `${label}-${word}.${otherTld}`,
      typo: () => `${typoLabel(label)}.${tld}`,
      otherTld: () => (tld === 'com' ? `${label}.net` : `${label}.com`),
      trap: (host) => `${cleanDomain}.${host}`,
    },
  }
}
