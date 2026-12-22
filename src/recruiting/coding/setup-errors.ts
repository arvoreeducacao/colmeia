export const setupErrorCodes = [
  'zip_too_large',
  'zip_invalid',
  'zip_encrypted',
  'zip_unsafe',
  'zip_too_many',
  'zip_no_skill',
  'zip_nested_skill',
  'zip_same_name',
  'skill_empty',
  'skill_no_name',
  'skill_bad_name',
  'file_bad_name',
  'file_too_large',
  'file_not_text',
  'claude_md_too_large',
  'too_many_skills',
  'too_many_files',
  'setup_too_large',
  'turned_off',
  'too_many_mcp',
  'mcp_not_json',
  'mcp_no_servers',
  'mcp_bad_name',
  'mcp_reserved_name',
  'mcp_remote',
  'mcp_address',
  'mcp_header',
  'mcp_kind',
  'mcp_command',
  'mcp_no_package',
  'mcp_secret',
] as const
export type SetupErrorCode = (typeof setupErrorCodes)[number]

export class SetupError extends Error {
  constructor(
    readonly code: SetupErrorCode,
    readonly item: string | null = null,
  ) {
    super(`candidate setup: ${code}`)
  }

  get files(): string[] {
    return this.item === null ? [] : [this.item]
  }
}
