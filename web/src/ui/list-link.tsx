import type { ComponentProps } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'

type ListState = { listSearch?: unknown } | null

export function ListLink(props: Omit<ComponentProps<typeof Link>, 'state'>) {
  const { search } = useLocation()
  return <Link {...props} state={{ listSearch: search }} />
}

export function listSearchOf(state: unknown): string | null {
  const search = (state as ListState)?.listSearch
  return typeof search === 'string' ? search : null
}

export function useListSearch(fallback = ''): string {
  return listSearchOf(useLocation().state) ?? fallback
}

export function withParam(
  params: URLSearchParams,
  name: string,
  value: string,
  fallback: string,
): URLSearchParams {
  const next = new URLSearchParams(params)
  if (value === fallback) next.delete(name)
  else next.set(name, value)
  return next
}

export function useUrlValue(name: string, fallback = ''): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams()
  const value = params.get(name) ?? fallback
  return [
    value,
    (next) => setParams((current) => withParam(current, name, next, fallback), { replace: true }),
  ]
}

export function useUrlChoice<const T extends string>(
  name: string,
  choices: readonly T[],
  fallback: T,
): [T, (value: T) => void] {
  const [raw, setRaw] = useUrlValue(name, fallback)
  return [choices.find((choice) => choice === raw) ?? fallback, setRaw]
}
