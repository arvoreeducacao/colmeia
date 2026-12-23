export const messages = {
  title: 'Entrar na Colmeia',
  text: 'Use a sua conta Google da empresa.',
  button: 'Entrar com Google',
  errors: {
    not_registered: 'Seu e-mail ainda não está cadastrado na Colmeia. Fale com o time de Gente.',
    not_open_yet:
      'A Colmeia ainda não abriu para toda a empresa. O time de Gente avisa quando a sua entrada for liberada.',
    domain_not_allowed: 'Use a conta Google de trabalho para entrar.',
    access_denied: 'A entrada foi cancelada no Google. Tente de novo.',
    other: 'Não deu para entrar. Tente de novo.',
  },
} as const

export type SignInError = keyof typeof messages.errors

export function signInErrorMessage(code: string | null): string | null {
  if (!code) return null
  const known = Object.hasOwn(messages.errors, code) ? (code as SignInError) : 'other'
  return messages.errors[known]
}
