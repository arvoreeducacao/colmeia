import { useState } from 'react'
import { initials } from '../i18n/format.js'

type AvatarSize = 'sm' | 'md' | 'lg'

export const personPhotoPath = (personId: string) => `/api/people/${encodeURIComponent(personId)}/photo`

export function AvatarView({
  name,
  size,
  photoPath,
  onPhotoError,
}: {
  name: string
  size: AvatarSize
  photoPath: string | null
  onPhotoError: () => void
}) {
  return (
    <span className={`e-ini e-ini-${size}`} aria-hidden="true">
      {initials(name)}
      {photoPath ? (
        <img
          className="e-ini-photo"
          src={photoPath}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={onPhotoError}
        />
      ) : null}
    </span>
  )
}

export function Avatar({
  name,
  personId,
  size = 'md',
}: {
  name: string
  personId?: string | null
  size?: AvatarSize
}) {
  const [failedId, setFailedId] = useState<string | null>(null)
  const showPhoto = Boolean(personId) && failedId !== personId
  return (
    <AvatarView
      name={name}
      size={size}
      photoPath={showPhoto && personId ? personPhotoPath(personId) : null}
      onPhotoError={() => setFailedId(personId ?? null)}
    />
  )
}
