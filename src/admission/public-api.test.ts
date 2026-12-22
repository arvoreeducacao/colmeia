import { describe, expect, it, vi } from 'vitest'
import { createPublicAdmissionApi } from './api.js'
import { MAX_FILE_BYTES } from './documents.js'
import { AdmissionError, type AdmissionService } from './service.js'

function publicApi(valid = true) {
  const service = {
    checkLink: vi.fn(async () => {
      if (!valid) throw new AdmissionError('not_found', 'link not found')
    }),
    receiveDocument: vi.fn(async () => ({ status: 'received' })),
    receiveCpf: vi.fn(async () => undefined),
  }
  return { service, api: createPublicAdmissionApi(service as unknown as AdmissionService) }
}

function streamed(chunk: Uint8Array, times: number) {
  let sent = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent === times) return controller.close()
      sent += 1
      controller.enqueue(chunk)
    },
  })
  return { body, sentChunks: () => sent }
}

const post = (body: BodyInit) =>
  ({
    method: 'POST',
    headers: { 'content-type': 'multipart/form-data; boundary=x', 'transfer-encoding': 'chunked' },
    body,
    duplex: 'half',
  }) as RequestInit

describe('public admission uploads', () => {
  it('stops reading a file that passes the limit when the size is not declared', async () => {
    const { api, service } = publicApi()
    const megabyte = new Uint8Array(1024 * 1024)
    const total = (MAX_FILE_BYTES / megabyte.length) * 3
    const upload = streamed(megabyte, total)
    const response = await api.request('/link/documents/id_document', post(upload.body))
    expect(response.headers.get('location')).toBe('/public/admission/link?error=too_large')
    expect(upload.sentChunks()).toBeLessThan(total)
    expect(service.receiveDocument).not.toHaveBeenCalled()
  })

  it('stops reading a long CPF form', async () => {
    const { api, service } = publicApi()
    const response = await api.request('/link/cpf', post(streamed(new Uint8Array(32 * 1024), 10).body))
    expect(response.headers.get('location')).toBe('/public/admission/link?error=cpf')
    expect(service.receiveCpf).not.toHaveBeenCalled()
  })

  it.each(['/link/documents/id_document', '/link/cpf'])(
    'refuses %s before reading the body when the link is not valid',
    async (path) => {
      const { api } = publicApi(false)
      const upload = streamed(new Uint8Array(1024), 50)
      const response = await api.request(path, post(upload.body))
      expect(response.status).toBe(404)
      expect(upload.sentChunks()).toBeLessThan(3)
    },
  )

  it('takes a file within the limit', async () => {
    const { api, service } = publicApi()
    const form = new FormData()
    form.set('file', new File([new Uint8Array(2048)], 'id.png'))
    const response = await api.request('/link/documents/id_document', { method: 'POST', body: form })
    expect(response.headers.get('location')).toBe('/public/admission/link?sent=id_document')
    expect(service.receiveDocument).toHaveBeenCalledOnce()
  })
})
