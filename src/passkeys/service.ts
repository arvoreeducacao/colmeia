import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
  WebAuthnCredential,
} from '@simplewebauthn/server'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { z } from 'zod'
import { hashOf } from '../auth/sessions.js'
import type { Person, Viewer } from '../core/types.js'
import type { PasskeyPurpose, PasskeyStore } from './store.js'

export const CHALLENGE_TTL_MS = 5 * 60 * 1000
export const FIRST_PASSKEY_WINDOW_MS = 24 * 60 * 60 * 1000

const ROLE = 'listening_recipient'

export type PasskeyErrorCode =
  | 'forbidden'
  | 'passkey_required'
  | 'registration_closed'
  | 'no_passkey'
  | 'invalid_challenge'
  | 'verification_failed'
  | 'already_registered'
  | 'not_found'
  | 'invalid_input'

export class PasskeyError extends Error {
  constructor(
    readonly code: PasskeyErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'PasskeyError'
  }
}

export type PasskeyChange = 'registered' | 'removed'

export type PasskeySessions = {
  markPasskeyVerified(token: string | undefined): Promise<boolean>
  hasFreshPasskey(token: string | undefined): Promise<boolean>
}

export type PasskeyDeps = {
  store: PasskeyStore
  sessions: PasskeySessions
  people: { getPerson(id: string): Promise<Person | undefined> }
  notify: (personId: string, change: PasskeyChange) => Promise<void>
  baseUrl: string
  rpName?: string
  now?: () => Date
}

const base64Url = z.string().min(1).max(8192)

const registrationSchema = z.object({
  id: base64Url,
  rawId: base64Url,
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  response: z.object({
    clientDataJSON: base64Url,
    attestationObject: base64Url,
    transports: z.array(z.string().max(32)).max(8).optional(),
  }),
})

const authenticationSchema = z.object({
  id: base64Url,
  rawId: base64Url,
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  response: z.object({
    clientDataJSON: base64Url,
    authenticatorData: base64Url,
    signature: base64Url,
    userHandle: base64Url.optional(),
  }),
})

export type PasskeyStatus = {
  registered: boolean
  fresh: boolean
  canRegister: boolean
  passkeys: { id: string; createdAt: string }[]
}

export class PasskeyService {
  private readonly now: () => Date
  private readonly rpID: string
  private readonly origin: string
  private readonly rpName: string

  constructor(private readonly deps: PasskeyDeps) {
    this.now = deps.now ?? (() => new Date())
    const url = new URL(deps.baseUrl)
    this.rpID = url.hostname
    this.origin = url.origin
    this.rpName = deps.rpName ?? 'Colmeia'
  }

  private requireRecipient(viewer: Viewer): void {
    if (!viewer.roles.includes(ROLE))
      throw new PasskeyError('forbidden', 'only who receives the listening channel uses passkeys')
  }

  private requireSession(token: string | undefined): string {
    if (!token) throw new PasskeyError('forbidden', 'a browser session is required')
    return hashOf(token)
  }

  private async withinFirstWindow(personId: string): Promise<boolean> {
    const grantedAt = await this.deps.store.roleGrantedAt(personId, ROLE)
    return grantedAt !== undefined && this.now().getTime() - grantedAt.getTime() <= FIRST_PASSKEY_WINDOW_MS
  }

  private async mayRegister(viewer: Viewer, token: string | undefined, existing: number): Promise<boolean> {
    if (existing > 0) return this.deps.sessions.hasFreshPasskey(token)
    return this.withinFirstWindow(viewer.personId)
  }

  private async saveChallenge(tokenHash: string, purpose: PasskeyPurpose, challenge: string): Promise<void> {
    await this.deps.store.saveChallenge(
      tokenHash,
      purpose,
      challenge,
      new Date(this.now().getTime() + CHALLENGE_TTL_MS),
    )
  }

  private async takeChallenge(tokenHash: string, purpose: PasskeyPurpose): Promise<string> {
    const challenge = await this.deps.store.takeChallenge(tokenHash, purpose, this.now())
    if (!challenge) throw new PasskeyError('invalid_challenge', 'the challenge is missing or expired')
    return challenge
  }

  async status(viewer: Viewer, token: string | undefined): Promise<PasskeyStatus> {
    this.requireRecipient(viewer)
    const passkeys = await this.deps.store.forPerson(viewer.personId)
    return {
      registered: passkeys.length > 0,
      fresh: await this.deps.sessions.hasFreshPasskey(token),
      canRegister: await this.mayRegister(viewer, token, passkeys.length),
      passkeys: passkeys.map((passkey) => ({ id: passkey.credentialId, createdAt: passkey.createdAt })),
    }
  }

  async registrationOptions(
    viewer: Viewer,
    token: string | undefined,
  ): Promise<PublicKeyCredentialCreationOptionsJSON> {
    this.requireRecipient(viewer)
    const tokenHash = this.requireSession(token)
    const existing = await this.deps.store.forPerson(viewer.personId)
    if (!(await this.mayRegister(viewer, token, existing.length)))
      throw new PasskeyError(
        existing.length > 0 ? 'passkey_required' : 'registration_closed',
        'registering a passkey is not open for this person',
      )
    const person = await this.deps.people.getPerson(viewer.personId)
    if (!person) throw new PasskeyError('not_found', 'person not found')
    const options = await generateRegistrationOptions({
      rpName: this.rpName,
      rpID: this.rpID,
      userName: person.workEmail,
      userDisplayName: person.preferredName ?? person.name,
      userID: new TextEncoder().encode(person.id),
      attestationType: 'none',
      excludeCredentials: existing.map((passkey) => ({
        id: passkey.credentialId,
        transports: passkey.transports,
      })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    })
    await this.saveChallenge(tokenHash, 'registration', options.challenge)
    return options
  }

  async registrationVerify(viewer: Viewer, token: string | undefined, body: unknown): Promise<PasskeyStatus> {
    this.requireRecipient(viewer)
    const tokenHash = this.requireSession(token)
    const parsed = registrationSchema.safeParse(body)
    if (!parsed.success) throw new PasskeyError('invalid_input', 'the registration response is malformed')
    const challenge = await this.takeChallenge(tokenHash, 'registration')
    const existing = await this.deps.store.forPerson(viewer.personId)
    if (!(await this.mayRegister(viewer, token, existing.length)))
      throw new PasskeyError(
        existing.length > 0 ? 'passkey_required' : 'registration_closed',
        'registering a passkey is not open for this person',
      )
    const response: RegistrationResponseJSON = {
      id: parsed.data.id,
      rawId: parsed.data.rawId,
      type: parsed.data.type,
      authenticatorAttachment: parsed.data.authenticatorAttachment,
      clientExtensionResults: {},
      response: parsed.data.response,
    }
    let verified: Awaited<ReturnType<typeof verifyRegistrationResponse>>
    try {
      verified = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.rpID,
        requireUserVerification: true,
      })
    } catch {
      throw new PasskeyError('verification_failed', 'the registration could not be verified')
    }
    if (!verified.verified) throw new PasskeyError('verification_failed', 'the registration was not verified')
    const { credential } = verified.registrationInfo
    const added = await this.deps.store.add({
      credentialId: credential.id,
      personId: viewer.personId,
      publicKey: credential.publicKey,
      counter: credential.counter,
      transports: credential.transports ?? [],
    })
    if (!added) throw new PasskeyError('already_registered', 'this passkey is already registered')
    await this.deps.sessions.markPasskeyVerified(token)
    await this.deps.notify(viewer.personId, 'registered')
    return this.status(viewer, token)
  }

  async authenticationOptions(
    viewer: Viewer,
    token: string | undefined,
  ): Promise<PublicKeyCredentialRequestOptionsJSON> {
    this.requireRecipient(viewer)
    const tokenHash = this.requireSession(token)
    const passkeys = await this.deps.store.forPerson(viewer.personId)
    if (passkeys.length === 0) throw new PasskeyError('no_passkey', 'no passkey is registered')
    const options = await generateAuthenticationOptions({
      rpID: this.rpID,
      userVerification: 'required',
      allowCredentials: passkeys.map((passkey) => ({
        id: passkey.credentialId,
        transports: passkey.transports,
      })),
    })
    await this.saveChallenge(tokenHash, 'authentication', options.challenge)
    return options
  }

  async authenticationVerify(
    viewer: Viewer,
    token: string | undefined,
    body: unknown,
  ): Promise<PasskeyStatus> {
    this.requireRecipient(viewer)
    const tokenHash = this.requireSession(token)
    const parsed = authenticationSchema.safeParse(body)
    if (!parsed.success) throw new PasskeyError('invalid_input', 'the assertion is malformed')
    const challenge = await this.takeChallenge(tokenHash, 'authentication')
    const passkey = await this.deps.store.find(viewer.personId, parsed.data.id)
    if (!passkey)
      throw new PasskeyError('verification_failed', 'the passkey is not registered for this person')
    const response: AuthenticationResponseJSON = {
      id: parsed.data.id,
      rawId: parsed.data.rawId,
      type: parsed.data.type,
      authenticatorAttachment: parsed.data.authenticatorAttachment,
      clientExtensionResults: {},
      response: parsed.data.response,
    }
    let verified: Awaited<ReturnType<typeof verifyAuthenticationResponse>>
    try {
      verified = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.rpID,
        requireUserVerification: true,
        credential: {
          id: passkey.credentialId,
          publicKey: passkey.publicKey,
          counter: passkey.counter,
          transports: passkey.transports as WebAuthnCredential['transports'],
        },
      })
    } catch {
      throw new PasskeyError('verification_failed', 'the assertion could not be verified')
    }
    if (!verified.verified) throw new PasskeyError('verification_failed', 'the assertion was not verified')
    await this.deps.store.setCounter(passkey.credentialId, verified.authenticationInfo.newCounter)
    await this.deps.sessions.markPasskeyVerified(token)
    return this.status(viewer, token)
  }

  async remove(viewer: Viewer, token: string | undefined, credentialId: string): Promise<PasskeyStatus> {
    this.requireRecipient(viewer)
    if (!(await this.deps.sessions.hasFreshPasskey(token)))
      throw new PasskeyError('passkey_required', 'confirm with a passkey first')
    if (!(await this.deps.store.remove(viewer.personId, credentialId)))
      throw new PasskeyError('not_found', 'passkey not found')
    await this.deps.notify(viewer.personId, 'removed')
    return this.status(viewer, token)
  }
}
