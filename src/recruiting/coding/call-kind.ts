export type CallKind = 'person' | 'step' | 'internal'

const STEP = /^(?:\[\d+ tool result\(s\)\]|Tool loaded\.)$/

const internalPatterns = [
  /^\s*<session>/i,
  /write (?:a|the) (?:\d+-\d+ word )?title/i,
  /predominant language/i,
  /new conversation topic/i,
  /<policy_spec>/i,
  /command prefix/i,
  /extract any file paths/i,
  /create a detailed summary of the conversation/i,
  /^\s*quota\s*$/i,
  /^\s*warmup\s*$/i,
  /^\s*base directory for this skill:/i,
  /^\s*<system-reminder>/i,
  /^\s*caveat: the messages below were generated/i,
]

export function callKind(call: { prompt: string | null }): CallKind {
  const prompt = call.prompt?.trim() ?? ''
  if (!prompt) return 'internal'
  if (STEP.test(prompt)) return 'step'
  return internalPatterns.some((pattern) => pattern.test(prompt)) ? 'internal' : 'person'
}

export function personPrompts(calls: readonly { prompt: string | null }[]): string[] {
  return calls.filter((call) => callKind(call) === 'person').map((call) => call.prompt?.trim() ?? '')
}
