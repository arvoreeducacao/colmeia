import { Check, LockSimple } from '@phosphor-icons/react'
import type { CodingOverview } from '../api.js'
import { clock, timeOfDay } from '../copy.js'
import { say } from '../i18n.js'

export function End({ overview }: { overview: CodingOverview }) {
  const { challenges } = overview.set
  const delivered = challenges.filter((challenge) => challenge.status === 'delivered').length
  const name = overview.firstName
  return (
    <div className="k-end">
      <h1>
        {delivered === 0
          ? say(`A entrevista terminou, ${name}.`, `The interview is over, ${name}.`)
          : say(`Pronto, ${name}.`, `Done, ${name}.`)}
        {delivered === 0 ? null : <br />}
        {delivered === 0
          ? null
          : delivered === 1
            ? say('Recebemos a sua entrega.', 'We got your work.')
            : say(`Recebemos as suas ${delivered} entregas.`, `We got your ${delivered} challenges.`)}
      </h1>
      <p className="k-lead">
        {say(
          'O time vai avaliar e avisa você do próximo passo pela mesma conversa. Não falta mais nada: você pode fechar esta página.',
          'The team will review it and tell you the next step in the same conversation. There is nothing else to do: you can close this page.',
        )}
      </p>
      <ol className="k-challenges">
        {challenges.map((challenge) => (
          <li key={challenge.position}>
            <span className={challenge.title ? '' : 'locked'}>
              {challenge.title ??
                say(`Desafio ${challenge.position + 1}`, `Challenge ${challenge.position + 1}`)}
            </span>
            {challenge.status === 'delivered' ? (
              <span className="k-minutes">
                <Check weight="bold" aria-hidden="true" />
                {say('Entregue', 'Submitted')}
                {challenge.seconds === null
                  ? ''
                  : say(` em ${clock(challenge.seconds)}`, ` in ${clock(challenge.seconds)}`)}
              </span>
            ) : (
              <span className="k-minutes">
                {challenge.status === 'opened'
                  ? say('Não entregue', 'Not submitted')
                  : say('Não aberto', 'Not opened')}
              </span>
            )}
          </li>
        ))}
      </ol>
      {overview.aiOffAt ? (
        <p className="k-off">
          <LockSimple aria-hidden="true" />
          <span>
            <strong>
              {say(
                `O acesso à IA foi desligado às ${timeOfDay(overview.aiOffAt)}.`,
                `AI access was turned off at ${timeOfDay(overview.aiOffAt)}.`,
              )}
            </strong>{' '}
            {say(
              'A chave que você usou não funciona mais, nem aqui nem em outro lugar.',
              'The key you used no longer works, here or anywhere else.',
            )}
          </span>
        </p>
      ) : null}
    </div>
  )
}
