import { CaretDown, CaretRight } from '@phosphor-icons/react'
import { useCallback, useId, useState } from 'react'
import { Link } from 'react-router'
import { pageKeys } from '../../../../src/careers/pages/types.js'
import { Button } from '../../ui/button.js'
import { useLoader } from '../recruiting/use-loader.js'
import { messages } from './messages.js'
import { pageCodePath, pageState, usePagesSource } from './pages-editor.js'

const text = messages.pages

export function PagesCodeSection({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen)
  const listId = useId()
  return (
    <section className="pp-section pp-code" aria-labelledby="pp-code">
      <h2 id="pp-code">{text.section.eyebrow}</h2>
      <Button
        variant="tertiary"
        className="pp-code-toggle"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <CaretDown aria-hidden="true" /> : <CaretRight aria-hidden="true" />}
        {text.section.heading}
      </Button>
      {open ? <PagesCodeList id={listId} /> : null}
    </section>
  )
}

function PagesCodeList({ id }: { id: string }) {
  const { client } = usePagesSource()
  const load = useCallback(() => client.list(), [client])
  const { state } = useLoader(load)
  const states = state.status === 'ready' ? state.data.pages : []
  return (
    <div id={id} className="pp-code-body">
      <p className="pp-section-lead">{text.section.lead}</p>
      <ul className="pp-code-list" aria-label={text.section.label}>
        {pageKeys.map((page) => {
          const summary = states.find((item) => item.page === page)
          return (
            <li key={page} className="pp-code-item">
              <Link className="pp-code-link" to={pageCodePath(page)}>
                <span className="pp-code-name">{text.names[page]}</span>
                <span className="pp-code-state">{summary ? pageState(summary) : null}</span>
                <CaretRight aria-hidden="true" />
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
