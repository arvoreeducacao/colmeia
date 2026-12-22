import { TrialRequestError } from '../api.js'
import { linkGone } from '../copy.js'
import { say } from '../i18n.js'

export type SkipReason = 'hidden' | 'binary' | 'too_large' | 'outside'

const pt = {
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

const en: typeof pt = {
  title: 'Bring the way you work',
  lead: 'Optional. What you add here is already installed in Claude Code for the interview. The team sees what you brought.',
  leadWithPractice:
    'Optional. What you add here is already installed in Claude Code for the practice and the interview. The team sees what you brought.',
  locked: 'This was installed in your environment. It cannot change after the interview starts.',
  loading: 'Loading…',
  loadFailed: 'We could not load this part. Reload the page if you want to use it.',
  skills: 'Skills',
  skillsHint: 'Folders with a SKILL.md inside, like the ones in ~/.claude/skills.',
  sendZip: 'Upload .zip',
  sending: 'Checking…',
  paste: 'Paste a SKILL.md',
  pasteName: 'Skill name',
  pasteNameHint: 'Optional if the text already has a name at the top.',
  pasteBody: 'SKILL.md content',
  add: 'Add',
  adding: 'Adding…',
  cancel: 'Cancel',
  remove: (name: string) => `Remove ${name}`,
  files: (count: number) => (count === 1 ? '1 file' : `${count} files`),
  skipped: 'Left out:',
  claudeMdHint: 'Your instructions for Claude, like the ones in ~/.claude/CLAUDE.md.',
  claudeMdPlaceholder: '- Show the plan before editing\n- Run the tests after each change',
  saving: 'Saving…',
  saved: 'Saved',
  notSaved: 'Not saved',
  installed: 'Your setup',
  installedTitle: 'Installed in this environment',
  installFailed: 'Your setup was not installed. The environment works without it.',
  everyAgent: 'Every agent uses this setup.',
}

export const setupText = () => say(pt, en)

export const skipReasons = (): Record<SkipReason, string> => ({
  hidden: say('arquivo oculto ou de dependência', 'hidden or dependency file'),
  binary: say('não é texto', 'not text'),
  too_large: say('maior que 512 KB', 'larger than 512 KB'),
  outside: say('fora de uma pasta de skill', 'outside a skill folder'),
})

const failures: Record<string, (item: string) => string> = {
  zip_too_large: () => say('O .zip passa de 10 MB.', 'The .zip is over 10 MB.'),
  too_large: () => say('O arquivo é grande demais.', 'The file is too large.'),
  zip_invalid: () =>
    say(
      'Não conseguimos abrir este arquivo. Envie um .zip sem defeito.',
      'We could not open this file. Send a .zip that is not damaged.',
    ),
  zip_encrypted: () =>
    say('O .zip tem senha. Gere de novo sem senha.', 'The .zip has a password. Create it again without one.'),
  zip_unsafe: (item) =>
    say(
      `“${item}” é um atalho ou sai da pasta. Tire esse arquivo do .zip.`,
      `“${item}” is a shortcut or leaves the folder. Remove it from the .zip.`,
    ),
  zip_too_many: () => say('O .zip tem arquivos demais.', 'The .zip has too many files.'),
  zip_no_skill: () =>
    say(
      'Não achamos um SKILL.md no .zip. Cada skill é uma pasta com um SKILL.md dentro.',
      'There is no SKILL.md in the .zip. Each skill is a folder with a SKILL.md inside.',
    ),
  zip_nested_skill: (item) =>
    say(
      `“${item}” está dentro de outra skill. Deixe as pastas lado a lado.`,
      `“${item}” is inside another skill. Put the folders side by side.`,
    ),
  zip_same_name: (item) =>
    say(`Duas skills do .zip se chamam “${item}”.`, `Two skills in the .zip are called “${item}”.`),
  skill_empty: () => say('O SKILL.md está vazio.', 'The SKILL.md is empty.'),
  skill_no_name: () => say('Dê um nome para a skill.', 'Give the skill a name.'),
  skill_bad_name: () => say('Use um nome com letras ou números.', 'Use a name with letters or numbers.'),
  file_bad_name: (item) =>
    say(
      `O nome “${item}” não é aceito. Tire símbolos como : * ? e aspas, ou reduza as pastas.`,
      `The name “${item}” is not accepted. Remove symbols like : * ? and quotes, or use fewer folders.`,
    ),
  file_too_large: (item) => say(`“${item}” passa de 512 KB.`, `“${item}” is over 512 KB.`),
  file_not_text: (item) => say(`“${item}” não é um arquivo de texto.`, `“${item}” is not a text file.`),
  claude_md_too_large: () => say('O CLAUDE.md passa de 256 KB.', 'The CLAUDE.md is over 256 KB.'),
  too_many_skills: () => say('Você pode trazer até 20 skills.', 'You can bring up to 20 skills.'),
  too_many_files: () => say('Você pode trazer até 50 arquivos.', 'You can bring up to 50 files.'),
  setup_too_large: () =>
    say('Tudo junto passa de 2 MB. Tire algum arquivo.', 'Everything together is over 2 MB. Remove a file.'),
  turned_off: () =>
    say(
      'O time desligou esta opção. Recarregue a página.',
      'The team turned this option off. Reload the page.',
    ),
  busy: () =>
    say(
      'Há muitos arquivos na fila agora. Tente de novo em um minuto.',
      'There are many files in line right now. Try again in a minute.',
    ),
  invalid_state: () =>
    say(
      'A entrevista já começou, e a sua configuração não muda mais.',
      'The interview has started, so your setup can no longer change.',
    ),
  not_found: linkGone,
}

export function setupFailure(error: unknown): string {
  const known = error instanceof TrialRequestError ? failures[error.code] : undefined
  if (error instanceof TrialRequestError && known) return known(error.item ?? '')
  return say(
    'Não deu certo. Confira a internet e tente de novo.',
    'That did not work. Check your connection and try again.',
  )
}
