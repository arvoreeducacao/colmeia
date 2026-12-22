import { createHmac } from 'node:crypto'
import { DescribeTasksCommand, type ECSClient, RunTaskCommand, StopTaskCommand } from '@aws-sdk/client-ecs'
import { z } from 'zod'

export const AGENT_PORT = 7681
const CONTAINER = 'sandbox'

export type SandboxConfig = {
  region: string
  cluster: string
  taskDefinition: string
  subnetIds: string[]
  securityGroupId: string
  sealedSecurityGroupId: string
  proxyUrl: string
  gatewayUrl: string
  internet?: { proxyUrl: string; securityGroupId: string } | null
  remoteMcp?: boolean
}

const configSchema = z.object({
  region: z.string().min(1),
  cluster: z.string().min(1),
  taskDefinition: z.string().min(1),
  subnetIds: z.array(z.string().min(1)).min(1),
  securityGroupId: z.string().min(1),
  sealedSecurityGroupId: z.string().min(1),
  proxyUrl: z.url(),
  gatewayUrl: z.url(),
  internet: z.object({ proxyUrl: z.url(), securityGroupId: z.string().min(1) }).nullable(),
  remoteMcp: z.boolean(),
})

export function loadSandboxConfig(env: NodeJS.ProcessEnv = process.env): SandboxConfig | null {
  const names = [
    'SANDBOX_CLUSTER',
    'SANDBOX_TASK_DEFINITION',
    'SANDBOX_SUBNET_IDS',
    'SANDBOX_SECURITY_GROUP_ID',
    'SANDBOX_SEALED_SECURITY_GROUP_ID',
    'SANDBOX_PROXY_URL',
    'SANDBOX_GATEWAY_URL',
  ]
  if (names.some((name) => !env[name]) || !env.AWS_REGION) return null
  const { SANDBOX_INTERNET_PROXY_URL: exit, SANDBOX_INTERNET_SECURITY_GROUP_ID: exitGroup } = env
  if (Boolean(exit) !== Boolean(exitGroup))
    throw new Error('set both SANDBOX_INTERNET_PROXY_URL and SANDBOX_INTERNET_SECURITY_GROUP_ID, or neither')
  return configSchema.parse({
    region: env.AWS_REGION,
    cluster: env.SANDBOX_CLUSTER,
    taskDefinition: env.SANDBOX_TASK_DEFINITION,
    subnetIds: (env.SANDBOX_SUBNET_IDS ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
    securityGroupId: env.SANDBOX_SECURITY_GROUP_ID,
    sealedSecurityGroupId: env.SANDBOX_SEALED_SECURITY_GROUP_ID,
    proxyUrl: env.SANDBOX_PROXY_URL,
    gatewayUrl: (env.SANDBOX_GATEWAY_URL ?? '').replace(/\/+$/, ''),
    internet: exit && exitGroup ? { proxyUrl: exit, securityGroupId: exitGroup } : null,
    remoteMcp: env.SANDBOX_REMOTE_MCP === 'on',
  })
}

export type SandboxNetwork = { proxyUrl: string; gatewayUrl: string; internetProxyUrl?: string | null }

export type TaskRole = 'main' | 'sealed'

export type TaskState =
  { status: 'pending' } | { status: 'running'; host: string } | { status: 'stopped'; reason: string }

export type SandboxDriver = {
  start(input: {
    sessionId: string
    role: TaskRole
    env: Record<string, string>
    internet?: boolean
  }): Promise<string>
  state(taskArn: string): Promise<TaskState>
  stop(taskArn: string, reason: string): Promise<void>
}

export class SandboxUnavailableError extends Error {
  constructor(message = 'the coding sandbox is not configured') {
    super(message)
  }
}

export function agentToken(secret: string, sessionId: string, role: TaskRole): string {
  return createHmac('sha256', secret).update(`sandbox-agent:${sessionId}:${role}`).digest('base64url')
}

export function createEcsSandbox(config: SandboxConfig, client: Pick<ECSClient, 'send'>): SandboxDriver {
  return {
    async start({ sessionId, role, env, internet = false }) {
      const groups = [role === 'sealed' ? config.sealedSecurityGroupId : config.securityGroupId]
      if (internet && role === 'main' && config.internet) groups.push(config.internet.securityGroupId)
      const result = await client.send(
        new RunTaskCommand({
          cluster: config.cluster,
          taskDefinition: config.taskDefinition,
          launchType: 'FARGATE',
          count: 1,
          startedBy: 'colmeia-coding',
          tags: [
            { key: 'colmeia:session', value: sessionId },
            { key: 'colmeia:role', value: role },
          ],
          networkConfiguration: {
            awsvpcConfiguration: {
              subnets: config.subnetIds,
              securityGroups: groups,
              assignPublicIp: 'DISABLED',
            },
          },
          overrides: {
            containerOverrides: [
              { name: CONTAINER, environment: Object.entries(env).map(([name, value]) => ({ name, value })) },
            ],
          },
        }),
      )
      const arn = result.tasks?.[0]?.taskArn
      if (!arn) {
        const reason = result.failures?.map((f) => f.reason).join(', ') || 'no task'
        throw new SandboxUnavailableError(`the sandbox did not start: ${reason}`)
      }
      return arn
    },
    async state(taskArn) {
      const result = await client.send(
        new DescribeTasksCommand({ cluster: config.cluster, tasks: [taskArn] }),
      )
      const task = result.tasks?.[0]
      if (!task) return { status: 'stopped', reason: 'task not found' }
      if (task.lastStatus === 'STOPPED' || task.desiredStatus === 'STOPPED') {
        return { status: 'stopped', reason: task.stoppedReason ?? 'stopped' }
      }
      const host = task.attachments
        ?.flatMap((a) => a.details ?? [])
        .find((d) => d.name === 'privateIPv4Address')?.value
      if (task.lastStatus !== 'RUNNING' || !host) return { status: 'pending' }
      return { status: 'running', host }
    },
    async stop(taskArn, reason) {
      await client.send(
        new StopTaskCommand({ cluster: config.cluster, task: taskArn, reason: reason.slice(0, 255) }),
      )
    },
  }
}
