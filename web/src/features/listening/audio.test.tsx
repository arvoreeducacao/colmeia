import { createCipheriv, randomBytes, randomUUID } from 'node:crypto'
import { Aes256Gcm, CipherSuite, HkdfSha256 } from '@hpke/core'
import { DhkemX25519HkdfSha256 } from '@hpke/dhkem-x25519'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  audioSubject,
  channelSubject,
  fingerprint,
  fromBase64Url,
  generateKeyPair,
  openContent,
  sealFor,
  toBase64Url,
  unwrapContentKey,
} from '../../../../src/e2e/index.js'
import { ListeningRequestError } from './api.js'
import { type AudioApi, channelFingerprint, ensureChannelKey, openCaseAudio } from './audio.js'
import { CaseAudio } from './cases.js'
import type { CaseAudio as CaseAudioDetail, ChannelKeyStatus, registerChannelKey } from './e2e-api.js'

const buffer = (bytes: Uint8Array) =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

async function sealLikeTheSpec(audio: Buffer, audioId: string, keyId: string, publicKey: Uint8Array) {
  const contentKey = randomBytes(32)
  const iv = randomBytes(12)
  const aad = Buffer.from(`colmeia:seal:v1:audio:${audioId}:content`)
  const cipher = createCipheriv('aes-256-gcm', contentKey, iv)
  cipher.setAAD(aad)
  const body = Buffer.concat([cipher.update(audio), cipher.final()])
  const hpke = new CipherSuite({
    kem: new DhkemX25519HkdfSha256(),
    kdf: new HkdfSha256(),
    aead: new Aes256Gcm(),
  })
  const sender = await hpke.createSenderContext({
    recipientPublicKey: await hpke.kem.deserializePublicKey(buffer(publicKey)),
    info: buffer(Buffer.from(`colmeia:envelope:v1:audio:${audioId}:content:channel:${keyId}`)),
  })
  const sealedKey = await sender.seal(buffer(contentKey), buffer(aad))
  return {
    ciphertext: new Uint8Array(Buffer.concat([iv, body, cipher.getAuthTag()])),
    envelope: Buffer.concat([Buffer.from(sender.enc), Buffer.from(sealedKey)]).toString('base64url'),
  }
}

describe('opening the audio of a case in the browser', () => {
  const audio = Buffer.from(randomBytes(3000))
  const me = generateKeyPair()
  const other = generateKeyPair()
  const recovery = generateKeyPair()
  const session = { keyId: randomUUID(), privateKey: me.privateKey }
  const otherId = randomUUID()
  const recoveryId = randomUUID()
  const audioId = randomUUID()
  const channelId = randomUUID()

  const detailFor = async () => {
    const channelPair = generateKeyPair()
    const sealed = await sealLikeTheSpec(audio, audioId, channelId, channelPair.publicKey)
    const channelSeal = await sealFor(channelPair.privateKey, channelSubject(channelId), [
      { kind: 'recipient', id: session.keyId, publicKey: me.publicKey },
    ])
    const detail: CaseAudioDetail = {
      audioId,
      subject: audioSubject(audioId),
      size: sealed.ciphertext.length,
      contentType: 'audio/mpeg',
      keyId: session.keyId,
      envelope: null,
      channel: {
        id: channelId,
        subject: channelSubject(channelId),
        ciphertext: channelSeal.ciphertext,
        envelope: channelSeal.envelopes[0]?.wrapped as string,
        audioEnvelope: sealed.envelope,
      },
      holders: {
        recipients: [
          { keyId: session.keyId, publicKey: toBase64Url(me.publicKey) },
          { keyId: otherId, publicKey: toBase64Url(other.publicKey) },
        ],
        recovery: { id: recoveryId, publicKey: toBase64Url(recovery.publicKey) },
      },
    }
    return { detail, ciphertext: sealed.ciphertext }
  }

  const recording = () => {
    const shared: Parameters<AudioApi['share']>[1] = []
    return {
      shared,
      share: async (_caseId: string, envelopes: Parameters<AudioApi['share']>[1]) => {
        shared.push(...envelopes)
        return { created: envelopes.length, skipped: 0 }
      },
    }
  }

  it('opens through the channel key, then shares the content key with the readers and the recovery key', async () => {
    const { detail, ciphertext } = await detailFor()
    const { shared, share } = recording()
    const opened = await openCaseAudio(randomUUID(), session, {
      detail: async () => detail,
      bytes: async () => ciphertext,
      share,
    })
    expect(opened.kind).toBe('audio')
    if (opened.kind !== 'audio') return
    expect(Buffer.from(opened.bytes)).toEqual(audio)
    expect(opened.contentType).toBe('audio/mpeg')
    expect(shared.map((item) => item.target.kind).sort()).toEqual(['recipient', 'recipient', 'recovery'])
    const mine = shared.find((item) => item.target.id === session.keyId)
    const key = await unwrapContentKey(
      mine?.wrapped as string,
      audioSubject(audioId),
      { kind: 'recipient', id: session.keyId },
      me.privateKey,
    )
    expect(key).toHaveLength(32)
    const forRecovery = shared.find((item) => item.target.kind === 'recovery')
    const viaRecovery = await unwrapContentKey(
      forRecovery?.wrapped as string,
      audioSubject(audioId),
      { kind: 'recovery', id: recoveryId },
      recovery.privateKey,
    )
    expect(Buffer.from(viaRecovery)).toEqual(Buffer.from(key))
  })

  it('opens from its own envelope and shares nothing again', async () => {
    const { detail, ciphertext } = await detailFor()
    const first = recording()
    await openCaseAudio('c', session, {
      detail: async () => detail,
      bytes: async () => ciphertext,
      share: first.share,
    })
    const own = first.shared.find((item) => item.target.id === session.keyId)
    const again = recording()
    const opened = await openCaseAudio('c', session, {
      detail: async () => ({ ...detail, envelope: own?.wrapped ?? null, channel: null, holders: null }),
      bytes: async () => ciphertext,
      share: again.share,
    })
    expect(opened.kind).toBe('audio')
    expect(again.shared).toEqual([])
  })

  it('says the audio is not shared yet when the channel key is not sealed to this reader', async () => {
    const { detail } = await detailFor()
    const noKey: CaseAudioDetail = detail.channel
      ? { ...detail, channel: { ...detail.channel, envelope: null } }
      : detail
    const opened = await openCaseAudio('c', session, {
      detail: async () => noKey,
      bytes: async () => new Uint8Array(),
      share: recording().share,
    })
    expect(opened).toEqual({ kind: 'unshared' })
  })

  it('fails on a tampered ciphertext and shares nothing', async () => {
    const { detail, ciphertext } = await detailFor()
    const tampered = Uint8Array.from(ciphertext)
    tampered[40] = (tampered[40] as number) ^ 1
    const { shared, share } = recording()
    await expect(
      openCaseAudio('c', session, { detail: async () => detail, bytes: async () => tampered, share }),
    ).rejects.toThrow()
    expect(shared).toEqual([])
  })

  it('keeps a failed share from blocking the playback', async () => {
    const { detail, ciphertext } = await detailFor()
    const opened = await openCaseAudio('c', session, {
      detail: async () => detail,
      bytes: async () => ciphertext,
      share: async () => {
        throw new Error('offline')
      },
    })
    expect(opened.kind).toBe('audio')
  })
})

describe('creating the channel key in the unlocked browser', () => {
  const me = generateKeyPair()
  const recovery = generateKeyPair()
  const session = { keyId: randomUUID(), privateKey: me.privateKey }
  const recoveryId = randomUUID()
  const waiting = (recoveryKey: boolean, includesMe = true): ChannelKeyStatus => ({
    key: null,
    holders: {
      recipients: includesMe ? [{ keyId: session.keyId, publicKey: toBase64Url(me.publicKey) }] : [],
      recovery: recoveryKey ? { id: recoveryId, publicKey: toBase64Url(recovery.publicKey) } : null,
    },
  })

  it('seals a new key to the recipients and the recovery key and registers it', async () => {
    const registered: Parameters<typeof registerChannelKey>[0][] = []
    const outcome = await ensureChannelKey(session, {
      load: async () => waiting(true),
      register: async (input) => {
        registered.push(input)
        return waiting(true)
      },
    })
    expect(outcome).toBe('created')
    const input = registered[0]
    const subject = channelSubject(input?.keyId as string)
    expect(input?.envelopes.map((item) => item.holderKind).sort()).toEqual(['recipient', 'recovery'])
    const mine = input?.envelopes.find((item) => item.holderId === session.keyId)
    const contentKey = await unwrapContentKey(
      mine?.wrapped as string,
      subject,
      { kind: 'recipient', id: session.keyId },
      me.privateKey,
    )
    const privateKey = await openContent(input?.ciphertext as string, contentKey, subject)
    expect(privateKey).toHaveLength(32)
    const viaRecovery = await unwrapContentKey(
      input?.envelopes.find((item) => item.holderKind === 'recovery')?.wrapped as string,
      subject,
      { kind: 'recovery', id: recoveryId },
      recovery.privateKey,
    )
    expect(Buffer.from(viaRecovery)).toEqual(Buffer.from(contentKey))
    expect(fromBase64Url(input?.publicKey as string)).toHaveLength(32)
  })

  it('does nothing when the key exists, when there is no recovery key or when it is not a holder', async () => {
    const never = async () => {
      throw new Error('must not register')
    }
    const existing = { key: { id: 'k' }, holders: null } as unknown as ChannelKeyStatus
    expect(await ensureChannelKey(session, { load: async () => existing, register: never })).toBe('exists')
    expect(await ensureChannelKey(session, { load: async () => waiting(false), register: never })).toBe(
      'waiting',
    )
    expect(await ensureChannelKey(session, { load: async () => waiting(true, false), register: never })).toBe(
      'waiting',
    )
  })

  it('treats a lost race as a reload', async () => {
    const outcome = await ensureChannelKey(session, {
      load: async () => waiting(true),
      register: async () => {
        throw new ListeningRequestError(409, 'invalid_state')
      },
    })
    expect(outcome).toBe('exists')
    await expect(
      ensureChannelKey(session, {
        load: async () => waiting(true),
        register: async () => {
          throw new ListeningRequestError(500, null)
        },
      }),
    ).rejects.toThrow()
  })
})

describe('the audio card of a case', () => {
  const audio = { size: 5 * 1024 * 1024, contentType: 'audio/mpeg' }

  it('says to unlock while the vault is locked and shows no button', () => {
    const html = renderToStaticMarkup(<CaseAudio caseId="c" audio={audio} session={null} />)
    expect(html).toContain('Destrave para ouvir')
    expect(html).not.toContain('<button')
    expect(html).toContain('5 MB')
  })

  it('offers one primary action to listen once unlocked', () => {
    const html = renderToStaticMarkup(
      <CaseAudio caseId="c" audio={audio} session={{ keyId: 'k', privateKey: new Uint8Array(32) }} />,
    )
    expect(html).toContain('Ouvir o áudio')
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(html).toContain('e-btn-primary')
    expect(html).not.toContain('disabled')
  })
})

describe('showing the channel key fingerprint to an unlocked recipient', () => {
  const me = generateKeyPair()
  const session = { keyId: randomUUID(), privateKey: me.privateKey }
  const keyId = randomUUID()
  const subject = channelSubject(keyId)

  async function statusFor(sealed: Uint8Array, published: Uint8Array): Promise<ChannelKeyStatus> {
    const result = await sealFor(sealed, subject, [
      { kind: 'recipient', id: session.keyId, publicKey: me.publicKey },
    ])
    const envelope = result.envelopes.find((item) => item.holderId === session.keyId)?.wrapped ?? null
    return {
      key: {
        id: keyId,
        publicKey: toBase64Url(published),
        fingerprint: 'from-the-server',
        createdAt: new Date().toISOString(),
        subject,
        ciphertext: result.ciphertext,
        envelope,
      },
      holders: null,
    }
  }

  it('computes the fingerprint in the browser after opening the channel key', async () => {
    const channel = generateKeyPair()
    const status = await statusFor(channel.privateKey, channel.publicKey)
    expect(await channelFingerprint(session, async () => status)).toEqual({
      kind: 'verified',
      fingerprint: fingerprint(channel.publicKey),
    })
  })

  it('flags a public key that does not match the private key the recipient holds', async () => {
    const channel = generateKeyPair()
    const swapped = generateKeyPair()
    const status = await statusFor(channel.privateKey, swapped.publicKey)
    expect(await channelFingerprint(session, async () => status)).toEqual({ kind: 'mismatch' })
  })

  it('shows nothing before the key exists or before the recipient holds it', async () => {
    expect(await channelFingerprint(session, async () => ({ key: null, holders: null }))).toBeNull()
    const channel = generateKeyPair()
    const status = await statusFor(channel.privateKey, channel.publicKey)
    const unheld = { ...status, key: status.key ? { ...status.key, envelope: null } : null }
    expect(await channelFingerprint(session, async () => unheld)).toBeNull()
  })
})
