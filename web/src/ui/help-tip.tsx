import { Question } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.js'

export type HelpTipAlign = 'center' | 'end'
export type HelpTipSide = 'above' | 'below'

export function tipPlacement(align: HelpTipAlign, side: HelpTipSide) {
  return { side: side === 'below' ? ('bottom' as const) : ('top' as const), align }
}

export function HelpTip({
  label,
  text,
  align = 'center',
  side = 'above',
}: {
  label: string
  text: string
  align?: HelpTipAlign
  side?: HelpTipSide
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const placement = tipPlacement(align, side)
  return (
    <span className="e-help">
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          type="button"
          className="e-help-button"
          aria-label={label}
          aria-describedby={id}
          onClick={() => setOpen((current) => !current)}
        >
          <Question aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side={placement.side} align={placement.align} aria-hidden="true">
          {text}
        </TooltipContent>
      </Tooltip>
      <span id={id} className="e-visually-hidden">
        {text}
      </span>
    </span>
  )
}
