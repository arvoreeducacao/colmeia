import { type ComponentProps, useState } from 'react'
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

type UrlValues = Record<string, string>

export function urlValues(params: URLSearchParams, defaults: UrlValues): UrlValues {
  return Object.fromEntries(
    Object.entries(defaults).map(([name, fallback]) => [name, params.get(name) ?? fallback]),
  )
}

export function hasLanded(typed: UrlValues, landed: UrlValues): boolean {
  return Object.entries(typed).every(([name, value]) => landed[name] === value)
}

export function useUrlFilters<T extends UrlValues>(
  defaults: T,
): [Record<keyof T, string>, (next: Partial<Record<keyof T, string>>) => void] {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const [typed, setTyped] = useState<UrlValues | null>(null)
  const landed = urlValues(params, defaults)
  if (typed && hasLanded(typed, landed)) setTyped(null)
  return [
    { ...landed, ...typed } as Record<keyof T, string>,
    (next) => {
      const values = { ...typed, ...next } as UrlValues
      setTyped(values)
      setParams(
        (current) =>
          Object.entries(values).reduce(
            (result, [name, value]) => withParam(result, name, value, defaults[name] ?? ''),
            current,
          ),
        { replace: true, state },
      )
    },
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
