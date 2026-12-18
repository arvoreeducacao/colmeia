import { createCipheriv, createDecipheriv, randomBytes as nodeRandomBytes, randomUUID } from 'node:crypto'
import { Aes256Gcm, CipherSuite, HkdfSha256 } from '@hpke/core'
import { DhkemX25519HkdfSha256 } from '@hpke/dhkem-x25519'
import { describe, expect, it } from 'vitest'
import {
  AUDIO_SUITE,
  audioSubject,
  channelSubject,
  channelSuite,
  generateKeyPair,
  openAudio,
  openAudioContentKey,
  openContent,
  publicKeyOf,
  sealAudio,
  sealFor,
  toBase64Url,
  unwrapContentKey,
} from './index.js'

const plainSuite = () =>
  new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() })

const toBuffer = (bytes: Uint8Array) =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

async function sealLikeTheSpec(audio: Buffer, audioId: string, keyId: string, publicKey: Uint8Array) {
  const contentKey = nodeRandomBytes(32)
  const iv = nodeRandomBytes(12)
  const aad = Buffer.from(`colmeia:seal:v1:audio:${audioId}:content`)
  const cipher = createCipheriv('aes-256-gcm', contentKey, iv)
  cipher.setAAD(aad)
  const body = Buffer.concat([cipher.update(audio), cipher.final()])
  const ciphertext = Buffer.concat([iv, body, cipher.getAuthTag()])
  const hpke = plainSuite()
  const sender = await hpke.createSenderContext({
    recipientPublicKey: await hpke.kem.deserializePublicKey(toBuffer(publicKey)),
    info: toBuffer(Buffer.from(`colmeia:envelope:v1:audio:${audioId}:content:channel:${keyId}`)),
  })
  const sealedKey = await sender.seal(toBuffer(contentKey), toBuffer(aad))
  const envelope = Buffer.concat([Buffer.from(sender.enc), Buffer.from(sealedKey)]).toString('base64url')
  return { ciphertext, envelope }
}

async function openLikeTheSpec(
  ciphertext: Uint8Array,
  envelope: string,
  audioId: string,
  keyId: string,
  privateKey: Uint8Array,
) {
  const bytes = Buffer.from(envelope, 'base64url')
  const aad = Buffer.from(`colmeia:seal:v1:audio:${audioId}:content`)
  const hpke = plainSuite()
  const recipient = await hpke.createRecipientContext({
    recipientKey: await hpke.kem.deserializePrivateKey(toBuffer(privateKey)),
    enc: toBuffer(bytes.subarray(0, 32)),
    info: toBuffer(Buffer.from(`colmeia:envelope:v1:audio:${audioId}:content:channel:${keyId}`)),
  })
  const contentKey = Buffer.from(await recipient.open(toBuffer(bytes.subarray(32)), toBuffer(aad)))
  const raw = Buffer.from(ciphertext)
  const decipher = createDecipheriv('aes-256-gcm', contentKey, raw.subarray(0, 12))
  decipher.setAAD(aad)
  decipher.setAuthTag(raw.subarray(raw.length - 16))
  return Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()])
}

describe('the audio wire format of the listening channel', () => {
  const audio = Buffer.from(nodeRandomBytes(5000))

  it('opens in the browser code an audio sealed exactly as the written spec says', async () => {
    const channel = generateKeyPair()
    const audioId = randomUUID()
    const keyId = randomUUID()
    const sealed = await sealLikeTheSpec(audio, audioId, keyId, channel.publicKey)
    expect(sealed.ciphertext.length).toBe(audio.length + 12 + 16)
    expect(Buffer.from(sealed.envelope, 'base64url').length).toBe(32 + 32 + 16)
    const contentKey = await openAudioContentKey(sealed.envelope, audioId, {
      keyId,
      privateKey: channel.privateKey,
    })
    expect(Buffer.from(await openAudio(sealed.ciphertext, contentKey, audioId))).toEqual(audio)
  })

  it('seals in the shared code what a plain implementation of the spec opens', async () => {
    const channel = generateKeyPair()
    const audioId = randomUUID()
    const keyId = randomUUID()
    const sealed = await sealAudio(audio, audioId, { keyId, publicKey: channel.publicKey })
    const opened = await openLikeTheSpec(
      sealed.ciphertext,
      sealed.envelope,
      audioId,
      keyId,
      channel.privateKey,
    )
    expect(opened).toEqual(audio)
  })

  it('binds the audio to its identifier and to the channel key', async () => {
    const channel = generateKeyPair()
    const audioId = randomUUID()
    const keyId = randomUUID()
    const sealed = await sealLikeTheSpec(audio, audioId, keyId, channel.publicKey)
    await expect(
      openAudioContentKey(sealed.envelope, randomUUID(), { keyId, privateKey: channel.privateKey }),
    ).rejects.toThrow()
    await expect(
      openAudioContentKey(sealed.envelope, audioId, { keyId: randomUUID(), privateKey: channel.privateKey }),
    ).rejects.toThrow()
    await expect(
      openAudioContentKey(sealed.envelope, audioId, { keyId, privateKey: generateKeyPair().privateKey }),
    ).rejects.toThrow()
    const contentKey = await openAudioContentKey(sealed.envelope, audioId, {
      keyId,
      privateKey: channel.privateKey,
    })
    await expect(openAudio(sealed.ciphertext, contentKey, randomUUID())).rejects.toThrow()
    const tampered = Uint8Array.from(sealed.ciphertext)
    tampered[20] = (tampered[20] as number) ^ 1
    await expect(openAudio(tampered, contentKey, audioId)).rejects.toThrow()
  })

  it('names the suite and the strings the spec promises', () => {
    expect(AUDIO_SUITE).toBe('HPKE-Base-X25519-HKDF-SHA256-AES-256-GCM')
    expect(channelSuite.info).toBe('colmeia:envelope:v1:audio:<audioId>:content:channel:<keyId>')
    expect(channelSuite.aad).toBe('colmeia:seal:v1:audio:<audioId>:content')
    expect(audioSubject('a')).toEqual({ kind: 'audio', id: 'a', field: 'content' })
    expect(channelSubject('k')).toEqual({ kind: 'channel', id: 'k', field: 'private' })
  })

  it('seals the private key of the channel for a holder like any other item', async () => {
    const channel = generateKeyPair()
    const holder = generateKeyPair()
    const keyId = randomUUID()
    const holderId = randomUUID()
    const subject = channelSubject(keyId)
    const sealed = await sealFor(channel.privateKey, subject, [
      { kind: 'recipient', id: holderId, publicKey: holder.publicKey },
    ])
    const contentKey = await unwrapContentKey(
      sealed.envelopes[0]?.wrapped as string,
      subject,
      { kind: 'recipient', id: holderId },
      holder.privateKey,
    )
    const opened = await openContent(sealed.ciphertext, contentKey, subject)
    expect(toBase64Url(publicKeyOf(opened))).toBe(toBase64Url(channel.publicKey))
  })
})
