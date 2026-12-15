export function parseTechEmails(value: string | undefined): string[] {
  return [
    ...new Set(
      (value ?? '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email.includes('@')),
    ),
  ]
}

export function loadSecurityTechEmails(env: NodeJS.ProcessEnv = process.env): string[] {
  return parseTechEmails(env.SECURITY_TECH_EMAILS)
}
