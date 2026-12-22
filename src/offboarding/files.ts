import { type AgentActionLog, runAgentStep } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import { type FlowEngine, FlowError, requestRef } from '../flows/engine.js'
import { leaderOf } from '../flows/handoff.js'
import { addDays } from '../flows/model.js'
import {
  type ConversationOutput,
  conversationOutputSchema,
  DAYS_UNTIL_DELETION,
  driveFolderId,
  type FilesChoice,
  type KeptFile,
  type LeaverFiles,
  leaverFilesSchema,
} from './model.js'
import { filesPrompt, filesSchema, filesSystem } from './prompts.js'

const CONVERSATION = 'prepare_conversation'
const AGENT = 'offboarding'
const FRESH_MS = 10 * 60 * 1000
const RETRY_MS = 30 * 60 * 1000
const TICK_MS = 60 * 1000
const RECENT_MS = 60 * 24 * 60 * 60 * 1000
const READ_BY_AI = 200

export type UsedFile = {
  id: string
  title: string
  type: string
  lastUsedAt: string
  people: { email: string; uses: number }[]
}

export type FilesUsage = {
  read(exit: { requestId: string; email: string }): Promise<UsedFile[] | null>
}

type TeamFile = Omit<UsedFile, 'people'> & { people: string[] }

export type FileRow = KeptFile & {
  lastUsedAt: string | null
  people: string[]
  others: number
  suggested: boolean
  kept: boolean
}

export type FilesView = {
  name: string
  deletesFrom: string
  suggestedBy: LeaverFiles['suggestedBy']
  rows: FileRow[]
  folder: string | null
  chosenAt: string | null
  chosenByName: string | null
  savedAt: string | null
  canChange: boolean
}

export type LeaverFilesDeps = {
  engine: FlowEngine
  core: CoreStore
  usage: FilesUsage
  gateway: ModelGateway
  actions: AgentActionLog
  notify?: (personId: string, text: string) => Promise<unknown>
  peopleTeam?: () => Promise<string[]>
  linkTo?: (requestId: string) => string
  now?: () => Date
}

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const shownName = (person: Pick<Person, 'name' | 'preferredName'> | undefined) =>
  person?.preferredName ?? person?.name ?? 'quem saiu'

export const usedALot = (file: Pick<TeamFile, 'people' | 'lastUsedAt'>, now: Date) =>
  file.people.length >= 2 && now.getTime() - Date.parse(file.lastUsedAt) <= RECENT_MS

export const filesText = {
  ask: (name: string, count: number, marked: number) =>
    count === 0
      ? `*O que fica dos arquivos de ${name}*\nNinguém mais usou os arquivos do Drive nos últimos 6 meses. Confirme que nenhum precisa ficar.`
      : `*O que fica dos arquivos de ${name}*\n${count === 1 ? 'Outras pessoas usaram 1 arquivo' : `Outras pessoas usaram ${count} arquivos`} nos últimos 6 meses.${marked === 0 ? '' : marked === 1 ? ' A Colmeia já marcou 1 para ficar.' : ` A Colmeia já marcou ${marked} para ficar.`}`,
  open: 'Escolher os arquivos',
  chosen: (by: string, name: string, count: number) =>
    `*${count === 1 ? 'Guarde 1 arquivo' : `Guarde ${count} arquivos`} de ${name} na pasta do time*\n${by} escolheu o que fica do Drive.`,
  see: 'Abrir o desligamento',
}

export class LeaverFilesDesk {
  private readonly fresh = new Map<string, { at: number; files: TeamFile[] }>()
  private readonly retryAt = new Map<string, number>()
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(private readonly deps: LeaverFilesDeps) {}

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))()
  }

  start(intervalMs = TICK_MS): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), intervalMs)
    this.timer.unref()
    void this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    this.dropOld()
    try {
      for (const request of await this.deps.engine.openRequests('offboarding')) {
        if (request.status !== 'running' || (this.retryAt.get(request.id) ?? 0) > this.now().getTime())
          continue
        await this.prepare(request.id).catch((error: unknown) => {
          this.retryAt.set(request.id, this.now().getTime() + RETRY_MS)
          console.error('files of who left not read', error instanceof Error ? error.message : error)
        })
      }
    } catch (error) {
      console.error('files of who left tick failed', error instanceof Error ? error.message : error)
    } finally {
      this.ticking = false
    }
  }

  private dropOld(): void {
    const now = this.now().getTime()
    for (const [id, entry] of this.fresh) if (now - entry.at >= FRESH_MS) this.fresh.delete(id)
  }

  async prepare(requestId: string): Promise<void> {
    const found = await this.find(requestId)
    if (!found || found.output.files) return
    if (found.output.cutoff?.lines.find((line) => line.system === 'google')?.state !== 'done') return
    const files = await this.read(requestId, found.person)
    if (!files) return
    const { ids, by } = await this.suggest(requestId, files)
    let opened = false
    await this.change(requestId, found.key, (current) => {
      if (current) return current
      opened = true
      return leaverFilesSchema.parse({
        readAt: this.now().toISOString(),
        count: files.length,
        suggested: ids,
        suggestedBy: by,
      })
    })
    if (opened) await this.askLeader(requestId, found.person, found.output, files.length, ids.length)
  }

  async view(viewer: Viewer, requestId: string): Promise<FilesView> {
    const { state, person, output } = await this.open(viewer, requestId)
    const files = state.savedAt ? [] : await this.readNow(requestId, person)
    const kept = new Set(state.kept.map((file) => file.id))
    const suggested = new Set(state.suggested)
    const seen = new Set(files.map((file) => file.id))
    return {
      name: shownName(person),
      deletesFrom: addDays(output.lastDay, DAYS_UNTIL_DELETION),
      suggestedBy: state.suggestedBy,
      rows: [
        ...files.map((file) => ({
          id: file.id,
          title: file.title,
          type: file.type,
          lastUsedAt: file.lastUsedAt,
          people: file.people.slice(0, 2),
          others: Math.max(0, file.people.length - 2),
          suggested: suggested.has(file.id),
          kept: kept.has(file.id),
        })),
        ...state.kept
          .filter((file) => !seen.has(file.id))
          .map((file) => ({
            ...file,
            lastUsedAt: null,
            people: [],
            others: 0,
            suggested: false,
            kept: true,
          })),
      ],
      folder: state.folder,
      chosenAt: state.chosenAt,
      chosenByName: state.chosenByName,
      savedAt: state.savedAt,
      canChange: state.savedAt === null,
    }
  }

  async choose(viewer: Viewer, requestId: string, choice: FilesChoice): Promise<LeaverFiles> {
    const { key, person, state } = await this.open(viewer, requestId)
    const known = new Map<string, KeptFile>(state.kept.map((file) => [file.id, file]))
    if (choice.keep.some((id) => !known.has(id)))
      for (const { id, title, type } of await this.readNow(requestId, person))
        known.set(id, { id, title, type })
    const kept = [...new Set(choice.keep)].map((id) => known.get(id))
    if (kept.some((file) => !file)) throw new FlowError('invalid_input', 'this file is not in the list')
    const folder = kept.length > 0 ? (choice.folder?.trim() ?? '') : null
    if (folder !== null && !driveFolderId(folder))
      throw new FlowError('invalid_input', 'the files need the link of a Google Drive folder')
    const by = await this.deps.core.getPerson(viewer.personId)
    const files = await this.change(requestId, key, (current) => {
      if (!current || current.savedAt)
        throw new FlowError('invalid_state', 'the files of this person are already saved')
      return {
        ...current,
        kept: kept as KeptFile[],
        folder,
        chosenAt: this.now().toISOString(),
        chosenBy: viewer.personId,
        chosenByName: by ? shownName(by) : 'A liderança',
      }
    })
    if (files.kept.length > 0 && !viewer.roles.includes('people_team'))
      await this.tellPeopleTeam(requestId, person, files)
    return files
  }

  async markSaved(viewer: Viewer, requestId: string): Promise<LeaverFiles> {
    if (!viewer.roles.includes('people_team'))
      throw new FlowError('forbidden', 'only the people team says that the files are saved')
    const { key } = await this.open(viewer, requestId)
    return this.change(requestId, key, (current) => {
      if (!current?.chosenAt || current.kept.length === 0 || current.savedAt)
        throw new FlowError('invalid_state', 'there are no files to save')
      this.fresh.delete(requestId)
      return { ...current, savedAt: this.now().toISOString(), savedBy: viewer.personId }
    })
  }

  async of(requestId: string): Promise<LeaverFiles | null> {
    return (await this.find(requestId))?.output.files ?? null
  }

  private async open(viewer: Viewer, requestId: string) {
    const { request, steps } = await this.deps.engine.view(viewer, requestId)
    const step = steps.find((item) => item.definition.action === CONVERSATION)
    if (!step?.canAct || viewer.personId === request.personId)
      throw new FlowError('forbidden', 'only the leadership and the people team see the files')
    const found = await this.find(requestId)
    if (!found?.output.files) throw new FlowError('invalid_state', 'the files of this person are not ready')
    return { ...found, state: found.output.files }
  }

  private async find(
    requestId: string,
  ): Promise<{ key: string; person: Person; output: ConversationOutput } | null> {
    const { engine, core } = this.deps
    const request = await engine.requestOf(requestId)
    if (request?.kind !== 'offboarding' || request.status !== 'running' || !request.personId) return null
    const step = (await engine.stepsOf(requestId)).find((item) => item.definition.action === CONVERSATION)
    const output = conversationOutputSchema.safeParse(step?.output).data
    const person = await core.getPerson(request.personId)
    if (!step || step.status !== 'done' || !output?.cutoff || !person) return null
    return { key: step.key, person, output }
  }

  private async readNow(requestId: string, person: Person): Promise<TeamFile[]> {
    const files = await this.read(requestId, person).catch((error: unknown) => {
      console.error('files of who left not read', error instanceof Error ? error.message : error)
      return null
    })
    if (!files) throw new FlowError('agents_off', 'Google did not answer with the files of this person')
    return files
  }

  private async read(requestId: string, person: Person): Promise<TeamFile[] | null> {
    const known = this.fresh.get(requestId)
    const now = this.now().getTime()
    if (known && now - known.at < FRESH_MS) return known.files
    const [used, everyone] = await Promise.all([
      this.deps.usage.read({ requestId, email: person.workEmail }),
      this.deps.core.listPeople(),
    ])
    if (!used) return null
    const colleagues = new Map(
      everyone
        .filter((item) => item.id !== person.id && item.status !== 'offboarded')
        .map((item) => [item.workEmail.toLowerCase(), shownName(item)]),
    )
    const files = used
      .map((file) => ({
        ...file,
        title: file.title.trim() || 'Sem título',
        people: file.people.flatMap((user) => colleagues.get(user.email.toLowerCase()) ?? []),
      }))
      .filter((file) => file.people.length > 0)
    this.dropOld()
    this.fresh.set(requestId, { at: now, files })
    return files
  }

  private async suggest(
    requestId: string,
    files: readonly TeamFile[],
  ): Promise<{ ids: string[]; by: LeaverFiles['suggestedBy'] }> {
    const byUsage = () => files.filter((file) => usedALot(file, this.now())).map((file) => file.id)
    if (files.length === 0) return { ids: [], by: 'usage' }
    const shown = files.slice(0, READ_BY_AI)
    try {
      const answer = await runAgentStep(this.deps.gateway, this.deps.actions, {
        agent: AGENT,
        action: 'suggest_files',
        subjectRef: requestRef(requestId),
        recordedInput: { files: shown.length },
        recordedOutput: (picked) => ({ keep: picked.keep.length }),
        call: {
          feature: 'offboarding_files',
          system: filesSystem,
          prompt: filesPrompt(
            this.now().toISOString().slice(0, 10),
            shown.map((file) => ({ ...file, people: file.people.length })),
          ),
          schema: filesSchema,
          effort: 'low',
        },
      })
      const ids = [...new Set(answer.keep)].flatMap((number) => shown[number - 1]?.id ?? [])
      return { ids, by: 'ai' }
    } catch {
      return { ids: byUsage(), by: 'usage' }
    }
  }

  private async change(
    requestId: string,
    key: string,
    next: (files: LeaverFiles | null) => LeaverFiles,
  ): Promise<LeaverFiles> {
    let changed: LeaverFiles | null = null
    await this.deps.engine.patchStep(requestId, key, (step) => {
      const parsed = conversationOutputSchema.safeParse(step.output)
      if (step.status !== 'done' || !parsed.success) return undefined
      changed = next(parsed.data.files)
      const output: ConversationOutput = { ...parsed.data, files: changed }
      return { output }
    })
    if (!changed) throw new FlowError('invalid_state', 'the conversation is not confirmed yet')
    return changed
  }

  private async askLeader(
    requestId: string,
    person: Person,
    output: ConversationOutput,
    count: number,
    marked: number,
  ): Promise<void> {
    const leader = (await leaderOf(this.deps.core, person)) ?? output.cutoff?.confirmedBy
    if (!leader || leader === person.id) return
    const link = this.deps.linkTo?.(requestId)
    const text = filesText.ask(escapeText(shownName(person)), count, marked)
    await this.tell([leader], link ? `${text}\n<${link}/files|${filesText.open}>` : text)
  }

  private async tellPeopleTeam(requestId: string, person: Person, files: LeaverFiles): Promise<void> {
    if (!this.deps.peopleTeam) return
    const link = this.deps.linkTo?.(requestId)
    const text = filesText.chosen(
      escapeText(files.chosenByName ?? 'A liderança'),
      escapeText(shownName(person)),
      files.kept.length,
    )
    const ids = (await this.deps.peopleTeam()).filter((id) => id !== person.id)
    await this.tell(ids, link ? `${text}\n<${link}|${filesText.see}>` : text)
  }

  private async tell(ids: readonly string[], text: string): Promise<void> {
    for (const id of ids) {
      await this.deps.notify?.(id, text).catch((error: unknown) => {
        console.error('files of who left notice failed', error instanceof Error ? error.message : error)
      })
    }
  }
}
