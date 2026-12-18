import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createMockRecruitingClient, exampleSlackChannels } from './api/mock.js'
import { ApprovalDeliveryForm } from './approval-delivery.js'

const view = (mode: 'direct' | 'channel' | 'both', slack = true) => ({
  delivery: { mode, channel: mode === 'direct' ? null : (exampleSlackChannels[1] ?? null) },
  slack,
  channels: exampleSlackChannels,
})

const render = (props: Parameters<typeof ApprovalDeliveryForm>[0]) =>
  renderToStaticMarkup(<ApprovalDeliveryForm {...props} />)

describe('approval card delivery settings', () => {
  const onSave = async () => view('direct').delivery

  it('starts on direct messages with nothing to save and no channel picker', () => {
    const html = render({ view: view('direct'), onSave })
    expect(html).toContain('Na mensagem direta de cada pessoa do time de Gente')
    expect(html).toContain('Num canal do Slack')
    expect(html).toContain('Na mensagem direta e num canal')
    expect(html).not.toContain('Escolha o canal')
    expect(html).toContain('Tudo salvo')
  })

  it('shows the chosen channel and how the channel card behaves', () => {
    const html = render({ view: view('channel'), onSave })
    expect(html).toContain('#gente')
    expect(html).toContain('atualiza o cartão para todo mundo')
    expect(html).toContain('Adicione a Colmeia ao canal no Slack')
  })

  it('says when Slack is off', () => {
    expect(render({ view: view('direct', false), onSave })).toContain('O Slack não está ligado')
  })

  it('keeps the choice in the example client', async () => {
    const client = createMockRecruitingClient()
    expect((await client.getApprovalDelivery()).delivery).toEqual({ mode: 'direct', channel: null })
    const saved = await client.setApprovalDelivery({
      mode: 'both',
      channel: { id: 'C0EXEMPLO2', name: 'gente' },
    })
    expect(saved.mode).toBe('both')
    expect((await client.getApprovalDelivery()).delivery.channel?.name).toBe('gente')
  })
})
