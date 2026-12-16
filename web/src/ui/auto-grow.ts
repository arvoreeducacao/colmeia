import { useEffect, useLayoutEffect, useRef } from 'react'

type Sized = Pick<HTMLTextAreaElement, 'scrollHeight' | 'offsetHeight' | 'clientHeight'> & {
  style: Pick<CSSStyleDeclaration, 'height'>
}

export function fitHeight(element: Sized): void {
  element.style.height = 'auto'
  const borders = element.offsetHeight - element.clientHeight
  element.style.height = `${element.scrollHeight + borders}px`
}

export function useAutoGrow(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (ref.current && value !== undefined) fitHeight(ref.current)
  }, [value])
  useEffect(() => {
    const refit = () => {
      if (ref.current) fitHeight(ref.current)
    }
    window.addEventListener('resize', refit)
    return () => window.removeEventListener('resize', refit)
  }, [])
  return ref
}
