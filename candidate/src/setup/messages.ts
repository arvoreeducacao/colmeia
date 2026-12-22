import { TrialRequestError } from '../api.js'

export type SkipReason = 'hidden' | 'binary' | 'too_large' | 'outside'

export const setupText = {
  title: 'Traga o seu jeito de trabalhar',
  lead: 'Opcional. O que você colocar aqui já vem instalado no Claude Code da entrevista. O time vê o que você trouxe.',
  leadWithPractice:
    'Opcional. O que você colocar aqui já vem instalado no Claude Code do treino e da entrevista. O time vê o que você trouxe.',
  locked: 'Isto foi instalado no seu ambiente. Não dá para mudar depois que a entrevista começa.',
  loading: 'Carregando…',
  loadFailed: 'Não conseguimos carregar esta parte. Recarregue a página se quiser usá-la.',
  skills: 'Skills',
  skillsHint: 'Pastas com um SKILL.md dentro, como as de ~/.claude/skills.',
  sendZip: 'Enviar .zip',
  sending: 'Conferindo…',
  paste: 'Colar um SKILL.md',
  pasteName: 'Nome da skill',
  pasteNameHint: 'Opcional se o texto já tiver um nome no começo.',
  pasteBody: 'Conteúdo do SKILL.md',
  add: 'Adicionar',
  adding: 'Adicionando…',
  cancel: 'Cancelar',
  remove: (name: string) => `Remover ${name}`,
  files: (count: number) => (count === 1 ? '1 arquivo' : `${count} arquivos`),
  skipped: 'Ficou de fora:',
  claudeMdHint: 'As suas instruções para o Claude, como as de ~/.claude/CLAUDE.md.',
  claudeMdPlaceholder: '- Mostre o plano antes de editar\n- Rode os testes depois de cada mudança',
  saving: 'Salvando…',
  saved: 'Salvo',
  notSaved: 'Não salvou',
  installed: 'A sua configuração',
  installedTitle: 'Instalado neste ambiente',
  installFailed: 'A instalação da sua configuração falhou. O ambiente funciona sem ela.',
  everyAgent: 'Todos os agentes usam esta configuração.',
}

export const skipReasons: Record<SkipReason, string> = {
  hidden: 'arquivo oculto ou de dependência',
  binary: 'não é texto',
  too_large: 'maior que 512 KB',
  outside: 'fora de uma pasta de skill',
}

const failures: Record<string, (item: string) => string> = {
  zip_too_large: () => 'O .zip passa de 10 MB.',
  too_large: () => 'O arquivo é grande demais.',
  zip_invalid: () => 'Não conseguimos abrir este arquivo. Envie um .zip sem defeito.',
  zip_encrypted: () => 'O .zip tem senha. Gere de novo sem senha.',
  zip_unsafe: (item) => `“${item}” é um atalho ou sai da pasta. Tire esse arquivo do .zip.`,
  zip_too_many: () => 'O .zip tem arquivos demais.',
  zip_no_skill: () => 'Não achamos um SKILL.md no .zip. Cada skill é uma pasta com um SKILL.md dentro.',
  zip_nested_skill: (item) => `“${item}” está dentro de outra skill. Deixe as pastas lado a lado.`,
  zip_same_name: (item) => `Duas skills do .zip se chamam “${item}”.`,
  skill_empty: () => 'O SKILL.md está vazio.',
  skill_no_name: () => 'Dê um nome para a skill.',
  skill_bad_name: () => 'Use um nome com letras ou números.',
  file_bad_name: (item) =>
    `O nome “${item}” não é aceito. Tire símbolos como : * ? e aspas, ou reduza as pastas.`,
  file_too_large: (item) => `“${item}” passa de 512 KB.`,
  file_not_text: (item) => `“${item}” não é um arquivo de texto.`,
  claude_md_too_large: () => 'O CLAUDE.md passa de 256 KB.',
  too_many_skills: () => 'Você pode trazer até 20 skills.',
  too_many_files: () => 'Você pode trazer até 50 arquivos.',
  setup_too_large: () => 'Tudo junto passa de 2 MB. Tire algum arquivo.',
  turned_off: () => 'O time desligou esta opção. Recarregue a página.',
  busy: () => 'Há muitos arquivos na fila agora. Tente de novo em um minuto.',
  invalid_state: () => 'A entrevista já começou, e a sua configuração não muda mais.',
  not_found: () => 'Este link não vale mais. Fale com o time que te enviou.',
}

export function setupFailure(error: unknown): string {
  const known = error instanceof TrialRequestError ? failures[error.code] : undefined
  if (error instanceof TrialRequestError && known) return known(error.item ?? '')
  return 'Não deu certo. Confira a internet e tente de novo.'
}
