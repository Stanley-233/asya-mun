import { ApiError } from '@/lib/api/core/errors'
import { refreshAccessTokenForFetch } from '@/lib/api/client'
import { getStoredAccessToken } from '@/lib/auth/token-storage'
import type { AiChatMessage } from './types'

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || ''

export interface StreamAiChatOptions {
  messages: AiChatMessage[]
  signal?: AbortSignal
  onDelta: (text: string) => void
}

export interface StreamAiInstructionChatOptions extends StreamAiChatOptions {
  instructionUuid: string
  draftComment?: string | null
}

export async function streamAiInstructionChat({
  instructionUuid,
  messages,
  draftComment,
  signal,
  onDelta,
}: StreamAiInstructionChatOptions): Promise<void> {
  return streamChat(
    `${API_BASE_URL}/api/ai/instructions/${instructionUuid}/chat`,
    {
      messages,
      draftComment: draftComment || null,
    },
    signal,
    onDelta,
  )
}

export async function streamAiGeneralChat({
  messages,
  signal,
  onDelta,
}: StreamAiChatOptions): Promise<void> {
  return streamChat(
    `${API_BASE_URL}/api/ai/chat`,
    { messages },
    signal,
    onDelta,
  )
}

async function streamChat(
  url: string,
  body: Record<string, unknown>,
  signal: AbortSignal | undefined,
  onDelta: (text: string) => void,
): Promise<void> {
  const serializedBody = JSON.stringify(body)
  const send = (token: string | null) =>
    fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: serializedBody,
      credentials: 'include',
      signal,
    })

  let response = await send(getStoredAccessToken())
  if (response.status === 401) {
    const refreshed = await refreshAccessTokenForFetch()
    if (refreshed) {
      response = await send(refreshed)
    }
  }

  if (!response.ok) {
    throw new ApiError(await readErrorMessage(response), { status: response.status })
  }

  if (!response.body) {
    throw new ApiError('AI 服务没有返回可读取的内容', { status: response.status })
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }

      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''

      for (const block of blocks) {
        const result = parseEventBlock(block)
        if (result.kind === 'done') {
          return
        }

        if (result.kind === 'error') {
          throw new ApiError(result.message)
        }

        if (result.kind === 'delta') {
          onDelta(result.text)
        }
      }
    }

    const final = parseEventBlock(buffer)
    if (final.kind === 'error') {
      throw new ApiError(final.message)
    }

    if (final.kind === 'delta') {
      onDelta(final.text)
    }
  } finally {
    reader.releaseLock()
  }
}

type ParsedEvent =
  | { kind: 'delta'; text: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string }
  | { kind: 'ignore' }

function parseEventBlock(block: string): ParsedEvent {
  const trimmed = block.trim()
  if (!trimmed) {
    return { kind: 'ignore' }
  }

  let eventName = 'message'
  const dataLines: string[] = []

  for (const line of trimmed.split(/\r?\n/)) {
    if (line.startsWith(':')) {
      continue
    }

    if (line.startsWith('event:')) {
      eventName = line.slice('event:'.length).trim()
      continue
    }

    if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).trimStart())
    }
  }

  if (dataLines.length === 0) {
    return { kind: 'ignore' }
  }

  const data = dataLines.join('\n')
  if (data === '[DONE]') {
    return { kind: 'done' }
  }

  if (eventName === 'error') {
    return { kind: 'error', message: parseErrorMessage(data) }
  }

  try {
    const parsed = JSON.parse(data) as { text?: unknown; message?: unknown }
    if (typeof parsed.text === 'string' && parsed.text.length > 0) {
      return { kind: 'delta', text: parsed.text }
    }

    if (typeof parsed.message === 'string') {
      return { kind: 'error', message: parsed.message }
    }
  } catch {
    // Ignore non-JSON keep-alive payloads.
  }

  return { kind: 'ignore' }
}

function parseErrorMessage(data: string): string {
  try {
    const parsed = JSON.parse(data) as { message?: unknown }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message
    }
  } catch {
    // Fall through.
  }

  return 'AI 请求失败，请稍后重试'
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { message?: unknown }
    if (typeof payload.message === 'string' && payload.message.trim()) {
      return payload.message
    }
  } catch {
    // Ignore non-JSON errors.
  }

  if (response.status === 401) {
    return '登录状态已失效，请重新登录'
  }

  if (response.status === 429) {
    return 'AI 请求过于频繁，请稍后再试'
  }

  return `AI 请求失败（${response.status}）`
}
