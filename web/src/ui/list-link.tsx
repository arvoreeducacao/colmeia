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
  const [values, change] = useUrlFilters({ [name]: fallback })
  return [values[name] ?? fallback, (next) => change({ [name]: next })]
}

export function useUrlFilters<T extends Record<string, string>>(
  defaults: T,
): [Record<keyof T, string>, (next: Partial<Record<keyof T, string>>) => void] {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const names = Object.keys(defaults) as (keyof T & string)[]
  const values = Object.fromEntries(names.map((name) => [name, params.get(name) ?? defaults[name]]))
  return [
    values as Record<keyof T, string>,
    (next) =>
      setParams(
        (current) =>
          names.reduce((result, name) => {
            const value = next[name]
            return value === undefined ? result : withParam(result, name, value, defaults[name] ?? '')
          }, current),
        { replace: true, state },
      ),
  ]
}

export function pageOf(value: string): number {
  const page = Number(value)
  return Number.isInteger(page) && page > 0 ? page : 1
}

export function useUrlChoice<const T extends string>(
  name: string,
  choices: readonly T[],
  fallback: T,
): [T, (value: T) => void] {
  const [raw, setRaw] = useUrlValue(name, fallback)
  return [choices.find((choice) => choice === raw) ?? fallback, setRaw]
}
