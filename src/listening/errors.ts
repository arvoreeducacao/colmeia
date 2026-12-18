export type ListeningErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'invalid_state'
  | 'invalid_input'
  | 'no_recipients'
  | 'sealed_required'
  | 'holders_changed'
  | 'no_key'

export class ListeningError extends Error {
  constructor(
    readonly code: ListeningErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ListeningError'
  }
}
