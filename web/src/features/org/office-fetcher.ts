export type OfficeFetcher = (input: string, init?: RequestInit) => Promise<Response>

export const officeFetcher: OfficeFetcher = async (input, init) => {
  if (!import.meta.env.DEV) return fetch(input, init)
  return (await import('./dev-office.js')).devAwareFetch(input, init)
}
