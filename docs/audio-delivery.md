# Audio delivery for compliance cases

The meeting recorder delivers the audio of a meeting that Colmeia flagged for compliance. The audio is encrypted before it leaves the recorder, with a public key that only the recipients of the listening channel can open. Colmeia and its operators store and serve ciphertext and cannot play it.

This page is the wire format. A client that follows it needs no Colmeia code.

## Who may call

Every call below uses the same bearer token as `POST /hooks/conversations`:

```
Authorization: Bearer <CONVERSATIONS_INBOUND_TOKEN>
```

A missing or wrong token answers 401 `{"error":"unauthorized"}`.

The production host sits behind a firewall that blocks the default user agent of some HTTP libraries. The client must send its own `User-Agent`, for example `meeting-recorder-audio/1`, and must not rely on the default of `urllib` (Python) or of another library. The presigned `PUT` to the bucket goes straight to the storage service and is not affected.

Bodies are JSON. Errors are `{"error": "<code>"}`.

## Flow

1. `GET /hooks/compliance/audio/key` returns the public key of the channel.
2. The meeting answer of `POST /hooks/conversations` carries `keepAudio: true`. Only then, encrypt the audio (below).
3. `POST /hooks/compliance/audio/uploads` with the envelope. The answer holds a presigned `PUT` address.
4. `PUT` the ciphertext to that address, before it expires.
5. `POST /hooks/compliance/audio/uploads/<audioId>/complete`.

The channel key exists only after a recipient of the channel has unlocked Colmeia once. Until then step 1 answers 404 `no_channel_key`. Retry later.

## 1. The channel key

`GET /hooks/compliance/audio/key`

```json
{
  "keyId": "0b6f2d5e-8f0c-4c0e-9d36-5a4d4a7f0c11",
  "publicKey": "<base64url, 32 bytes, X25519>",
  "fingerprint": "ab12-cd34-ef56-7890-1234",
  "suite": { "id": "HPKE-Base-X25519-HKDF-SHA256-AES-256-GCM", "...": "..." }
}
```

- `publicKey` is the raw X25519 public key (32 bytes) in base64url without padding.
- `keyId` goes into the envelope info string and into the upload request.
- `fingerprint` is `colmeia:fingerprint:v1:<publicKey>` hashed with SHA-256, the first 10 bytes in hex, in groups of four separated by `-`. Pin it on first use and alert a person when it changes: whoever can swap the key can read the audio. The recipients see the same fingerprint in Colmeia.
- 404 `no_channel_key`: nobody created the key yet.

## 2. Encrypt

Pick a fresh random `audioId` (UUID v4) for each audio. It is part of the encryption context, so choose it before encrypting.

Names used below:

- `audioId`: the UUID you chose.
- `keyId`: from the key endpoint.
- `pk`: the 32 bytes of `publicKey`.

Steps:

1. Make a fresh 32-byte content key `K` from a secure random source.
2. Make a fresh 12-byte random IV.
3. Encrypt the audio bytes with AES-256-GCM, key `K`, that IV, a 16-byte tag, and this additional authenticated data (ASCII, no trailing newline):

   ```
   colmeia:seal:v1:audio:<audioId>:content
   ```

4. The ciphertext object is `IV (12 bytes) || encrypted bytes || tag (16 bytes)`. Its length is the audio length plus 28. This is the layout that WebCrypto and most libraries give when you prepend the IV.
5. Seal `K` to `pk` with HPKE (RFC 9180), base mode:
   - KEM: DHKEM(X25519, HKDF-SHA256)
   - KDF: HKDF-SHA256
   - AEAD: AES-256-GCM
   - `info` (ASCII):

     ```
     colmeia:envelope:v1:audio:<audioId>:content:channel:<keyId>
     ```

   - Single-shot seal of the 32 bytes of `K`, with the same string as in step 3 as the AEAD `aad`:

     ```
     colmeia:seal:v1:audio:<audioId>:content
     ```

6. The envelope is `enc (32 bytes) || HPKE ciphertext (32 + 16 bytes)`, 80 bytes in total, in base64url without padding.
7. Compute the SHA-256 of the whole ciphertext object from step 4 and write it as 64 lowercase hex characters.

Wipe `K` after sealing. Never send `K` or the plain audio.

`audioId` and `keyId` are lowercase UUIDs in their canonical text form, exactly as in the request.

## 3. Start the upload

`POST /hooks/compliance/audio/uploads`

```json
{
  "source": "<same source as the conversation hook>",
  "externalId": "<same externalId as the conversation hook>",
  "audioId": "<uuid>",
  "keyId": "<keyId of the channel key>",
  "envelope": "<base64url, 80 bytes>",
  "byteSize": 123456,
  "sha256": "<64 hex characters of the ciphertext object>",
  "contentType": "audio/mpeg"
}
```

- `byteSize` is the length of the ciphertext object (audio plus 28). The most Colmeia takes is 536870912 bytes (512 MiB).
- `contentType` is the type of the audio inside, `audio/*` or `video/*`. It is not the type of the object.

Answer 201:

```json
{
  "audioId": "<uuid>",
  "upload": {
    "method": "PUT",
    "url": "https://<bucket>.s3.<region>.amazonaws.com/audio/<case>/<audioId>.bin?X-Amz-...",
    "headers": {
      "content-type": "application/octet-stream",
      "content-length": "123456",
      "x-amz-checksum-sha256": "<sha256 of the ciphertext object in base64>"
    },
    "expiresAt": "2027-03-05T12:15:00.000Z"
  }
}
```

The address is valid for 15 minutes. Errors:

| Status | `error` | Meaning |
|---|---|---|
| 400 | `invalid_input` | A field is missing or malformed. |
| 400 | `too_small` | `byteSize` is below 29 bytes. |
| 404 | `unknown_meeting` | Colmeia never received this `source` and `externalId`. |
| 404 | `no_channel_key` | Nobody created the channel key yet. |
| 409 | `not_kept` | The meeting is not kept for compliance. Send no audio. |
| 409 | `wrong_key` | `keyId` is not the current channel key. Read the key again and encrypt again. |
| 409 | `already_uploaded` | This meeting already has its audio. |
| 409 | `audio_id_taken` | The `audioId` belongs to another meeting. Pick a new one. |
| 413 | `too_large` | `byteSize` is above the limit. |

Starting again for a meeting whose audio is not complete yet replaces the earlier attempt. Use a new `audioId` and a new envelope, or the same ones: both work.

## 4. Upload

Send the ciphertext object with the method, the address and the headers of the answer, and nothing else:

```
PUT <url>
content-type: application/octet-stream
content-length: <byteSize>
x-amz-checksum-sha256: <sha256 in base64>

<ciphertext object>
```

The storage service rejects a body whose size or SHA-256 differs from the one you declared. The bucket keeps every object under a retention lock, so the storage service also refuses an upload without the checksum header.

## 5. Complete

`POST /hooks/compliance/audio/uploads/<audioId>/complete` with an empty JSON body `{}`.

Colmeia checks that the object exists with the declared size and checksum, then records the audio. Answer 200 `{"audioId": "<uuid>", "status": "ready"}`. Repeating the call is safe.

| Status | `error` | Meaning |
|---|---|---|
| 404 | `unknown_upload` | No upload with this `audioId`. |
| 409 | `not_uploaded` | The object is not in the bucket yet. Upload, then call again. |
| 409 | `size_mismatch` | The object has another size than declared. Start again. |
| 409 | `checksum_mismatch` | The object has another SHA-256 than declared. Start again. |

An upload that is not completed within an hour of its expiry is dropped together with its object.

## What the recipients do

A recipient who unlocks Colmeia opens the audio of a case they may read: the browser unwraps the channel private key (sealed to every recipient key and to the recovery key like any report), unwraps `K` from your envelope, downloads the ciphertext and decrypts it. After the first successful opening the browser seals `K` again to the readers of the case and to the recovery key, with the same HPKE suite and the subject `audio`/`<audioId>`/`content`, so later access no longer needs the channel key. A person who took part in the meeting never receives the audio.

## Checking a client

A compatible client can be checked against Colmeia with a test in `src/e2e/channel.test.ts`: it seals an audio with a plain HPKE library and plain AES-GCM exactly as above and opens it with the code the browser uses, and the other way around.
