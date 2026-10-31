'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useCreateAiInstructionDraft } from '@/lib/api/hooks/ai'
import { streamAiGeneralChat, streamAiInstructionChat } from '@/lib/api/ai/stream'
import type {
  AiInstructionDraftResponse,
  AiInstructionStatus,
  AiInstructionSummary,
} from '@/lib/api/ai/types'

export interface AgentReviewRegistrationInput {
  key: string
  instruction: AiInstructionSummary
  reviewComment: string
  canApply: boolean
  applyComment?: (comment: string) => void
  applyStatus?: (status: AiInstructionStatus) => void
  priority?: number
}

interface AgentRegistration extends AgentReviewRegistrationInput {
  id: string
  priority: number
}

export interface AgentActiveContext {
  key: string
  instruction: AiInstructionSummary
  reviewComment: string
  canApply: boolean
  applyComment?: (comment: string) => void
  applyStatus?: (status: AiInstructionStatus) => void
}

export interface AgentChatEntry {
  id: string
  role: 'user' | 'assistant'
  content: string
  pending?: boolean
  error?: string
  draft?: AiInstructionDraftResponse
}

type AgentView = 'chat' | 'settings'

interface AgentContextValue {
  open: boolean
  pinned: boolean
  view: AgentView
  input: string
  messages: AgentChatEntry[]
  isStreaming: boolean
  isDrafting: boolean
  error: string | null
  activeContext: AgentActiveContext | null
  activeHostId: string | null
  hostCount: number
  setInput: (value: string) => void
  setOpen: (value: boolean) => void
  setPinned: (value: boolean | ((current: boolean) => boolean)) => void
  setView: (value: AgentView) => void
  openPanel: (pin?: boolean) => void
  closePanel: () => void
  send: (preset?: string) => void
  generateDraft: (extraInstruction?: string) => Promise<void>
  stop: () => void
  clear: () => void
  applyComment: (entry: AgentChatEntry) => void
  applyStatus: (status: AiInstructionStatus) => void
  upsertReviewContext: (id: string, context: AgentReviewRegistrationInput) => void
  removeReviewContext: (id: string) => void
  registerHost: (id: string) => () => void
}

const AgentContext = createContext<AgentContextValue | undefined>(undefined)
const EMPTY_MESSAGES: AgentChatEntry[] = []

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const { mutateAsync: createDraft, isPending: isDrafting } = useCreateAiInstructionDraft()

  const [registrations, setRegistrations] = useState<Record<string, AgentRegistration>>({})
  const [messagesByContext, setMessagesByContext] = useState<Record<string, AgentChatEntry[]>>({})
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [view, setView] = useState<AgentView>('chat')
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hostIds, setHostIds] = useState<string[]>([])

  const abortRef = useRef<AbortController | null>(null)
  const isStreamingRef = useRef(false)
  const isDraftingRef = useRef(false)

  const activeRegistration = useMemo(() => {
    const list = Object.values(registrations)
    if (list.length === 0) {
      return null
    }

    return list.reduce((best, item) => (item.priority > best.priority ? item : best), list[0])
  }, [registrations])

  const activeKey = activeRegistration?.key ?? 'general'
  const activeContext = useMemo<AgentActiveContext | null>(() => {
    if (!activeRegistration) {
      return null
    }

    return {
      key: activeRegistration.key,
      instruction: activeRegistration.instruction,
      reviewComment: activeRegistration.reviewComment,
      canApply: activeRegistration.canApply,
      applyComment: activeRegistration.applyComment,
      applyStatus: activeRegistration.applyStatus,
    }
  }, [activeRegistration])

  const messages = messagesByContext[activeKey] ?? EMPTY_MESSAGES

  const updateContextMessages = useCallback(
    (key: string, updater: (entries: AgentChatEntry[]) => AgentChatEntry[]) => {
      setMessagesByContext(previous => {
        const current = previous[key] ?? []
        const next = updater(current)
        return next === current ? previous : { ...previous, [key]: next }
      })
    },
    [],
  )

  const stop = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    isStreamingRef.current = false
    setIsStreaming(false)
  }, [])

  const send = useCallback(
    (preset?: string) => {
      const content = (preset ?? input).trim()
      if (!content || isStreamingRef.current || isDraftingRef.current) {
        return
      }

      setError(null)
      setInput('')
      setPinned(true)

      const contextKey = activeKey
      const registration = activeRegistration
      const userId = nextId()
      const assistantId = nextId()
      const userEntry: AgentChatEntry = { id: userId, role: 'user', content }
      const history = [...(messagesByContext[contextKey] ?? []), userEntry]
        .filter(entry => !entry.pending && !entry.error && entry.content.trim())
        .slice(-12)
        .map(entry => ({ role: entry.role, content: entry.content }))

      updateContextMessages(contextKey, previous => [
        ...previous,
        userEntry,
        { id: assistantId, role: 'assistant', content: '', pending: true },
      ])

      setIsStreaming(true)
      isStreamingRef.current = true

      const controller = new AbortController()
      abortRef.current = controller

      const request = registration
        ? streamAiInstructionChat({
            instructionUuid: registration.instruction.uuid,
            messages: history,
            draftComment: registration.reviewComment.trim() || null,
            signal: controller.signal,
            onDelta: delta => {
              updateContextMessages(contextKey, previous =>
                previous.map(entry =>
                  entry.id === assistantId
                    ? { ...entry, content: entry.content + delta, pending: true }
                    : entry,
                ),
              )
            },
          })
        : streamAiGeneralChat({
            messages: history,
            signal: controller.signal,
            onDelta: delta => {
              updateContextMessages(contextKey, previous =>
                previous.map(entry =>
                  entry.id === assistantId
                    ? { ...entry, content: entry.content + delta, pending: true }
                    : entry,
                ),
              )
            },
          })

      void request
        .then(() => {
          updateContextMessages(contextKey, previous =>
            previous.map(entry =>
              entry.id === assistantId ? { ...entry, pending: false } : entry,
            ),
          )
        })
        .catch((caught: unknown) => {
          if (isAbortError(caught)) {
            updateContextMessages(contextKey, previous =>
              previous.filter(entry => entry.id !== assistantId || entry.content.trim().length > 0)
                .map(entry =>
                  entry.id === assistantId ? { ...entry, pending: false } : entry,
                ),
            )
            return
          }

          const message = getErrorMessage(caught, 'AI 请求失败，请稍后重试')
          updateContextMessages(contextKey, previous =>
            previous.map(entry =>
              entry.id === assistantId
                ? { ...entry, pending: false, error: message }
                : entry,
            ),
          )
        })
        .finally(() => {
          if (abortRef.current === controller) {
            abortRef.current = null
            isStreamingRef.current = false
            setIsStreaming(false)
          }
        })
    },
    [activeKey, activeRegistration, input, messagesByContext, updateContextMessages],
  )

  const generateDraft = useCallback(
    async (extraInstruction?: string) => {
      const registration = activeRegistration
      if (!registration || isDraftingRef.current || isStreamingRef.current) {
        return
      }

      setError(null)
      setPinned(true)
      isDraftingRef.current = true

      const contextKey = activeKey
      const placeholderId = nextId()
      const contextMessages = messagesByContext[contextKey] ?? []
      const lastDraft = [...contextMessages]
        .reverse()
        .find(entry => entry.draft?.comment?.trim())?.draft?.comment
        ?.trim()
      const baseComment = registration.reviewComment.trim() || lastDraft || null

      updateContextMessages(contextKey, previous => [
        ...previous,
        { id: placeholderId, role: 'assistant', content: '', pending: true },
      ])

      try {
        const draft = await createDraft({
          uuid: registration.instruction.uuid,
          data: {
            extraInstruction: extraInstruction || null,
            draftComment: baseComment,
          },
        })

        updateContextMessages(contextKey, previous =>
          previous.map(entry =>
            entry.id === placeholderId
              ? { ...entry, content: draft.comment, draft, pending: false }
              : entry,
          ),
        )
      } catch (caught) {
        const message = getErrorMessage(caught, 'AI 生成失败，请稍后重试')
        setError(message)
        updateContextMessages(contextKey, previous =>
          previous.map(entry =>
            entry.id === placeholderId
              ? { ...entry, pending: false, error: message }
              : entry,
          ),
        )
      } finally {
        isDraftingRef.current = false
      }
    },
    [activeKey, activeRegistration, createDraft, messagesByContext, updateContextMessages],
  )

  const clear = useCallback(() => {
    stop()
    updateContextMessages(activeKey, () => [])
    setError(null)
    setInput('')
  }, [activeKey, stop, updateContextMessages])

  const applyComment = useCallback(
    (entry: AgentChatEntry) => {
      if (!activeRegistration?.canApply || !activeRegistration.applyComment) {
        return
      }

      const text = entry.draft?.comment || entry.content
      if (!text.trim()) {
        return
      }

      activeRegistration.applyComment(text)
    },
    [activeRegistration],
  )

  const applyStatus = useCallback(
    (status: AiInstructionStatus) => {
      if (!activeRegistration?.canApply || !activeRegistration.applyStatus) {
        return
      }

      activeRegistration.applyStatus(status)
    },
    [activeRegistration],
  )

  const upsertReviewContext = useCallback((id: string, context: AgentReviewRegistrationInput) => {
    setRegistrations(previous => ({
      ...previous,
      [id]: {
        ...context,
        id,
        priority: context.priority ?? 0,
      },
    }))
  }, [])

  const removeReviewContext = useCallback((id: string) => {
    setRegistrations(previous => {
      if (!previous[id]) {
        return previous
      }

      const next = { ...previous }
      delete next[id]
      return next
    })
  }, [])

  const registerHost = useCallback((id: string) => {
    setHostIds(current => [...current, id])
    return () => {
      setHostIds(current => current.filter(item => item !== id))
    }
  }, [])

  const openPanel = useCallback((pin = false) => {
    setOpen(true)
    if (pin) {
      setPinned(true)
    }
  }, [])

  const closePanel = useCallback(() => {
    stop()
    setOpen(false)
    setPinned(false)
    setView('chat')
  }, [stop])

  const previousContextKeyRef = useRef(activeKey)
  useEffect(() => {
    if (previousContextKeyRef.current === activeKey) {
      return
    }

    previousContextKeyRef.current = activeKey
    abortRef.current?.abort()
    abortRef.current = null
    isStreamingRef.current = false
    setIsStreaming(false)
    setError(null)
    setInput('')
  }, [activeKey])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const value: AgentContextValue = {
    open,
    pinned,
    view,
    input,
    messages,
    isStreaming,
    isDrafting,
    error,
    activeContext,
    activeHostId: hostIds.length > 0 ? hostIds[hostIds.length - 1] : null,
    hostCount: hostIds.length,
    setInput,
    setOpen,
    setPinned,
    setView,
    openPanel,
    closePanel,
    send,
    generateDraft,
    stop,
    clear,
    applyComment,
    applyStatus,
    upsertReviewContext,
    removeReviewContext,
    registerHost,
  }

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>
}

export function useAgent() {
  const context = useContext(AgentContext)
  if (context === undefined) {
    throw new Error('useAgent must be used within an AgentProvider')
  }

  return context
}

export function useAgentReviewContext(input: AgentReviewRegistrationInput | null) {
  const { upsertReviewContext, removeReviewContext } = useAgent()
  const [id] = useState(() => nextId())
  const key = input?.key
  const uuid = input?.instruction.uuid
  const title = input?.instruction.title
  const instructionType = input?.instruction.instructionType
  const status = input?.instruction.status
  const reviewComment = input?.reviewComment
  const canApply = input?.canApply
  const applyComment = input?.applyComment
  const applyStatus = input?.applyStatus
  const priority = input?.priority

  useEffect(() => {
    if (!key || !uuid) {
      removeReviewContext(id)
      return
    }

    upsertReviewContext(id, {
      key,
      instruction: {
        uuid,
        title: title ?? '',
        instructionType: instructionType ?? '',
        status: status ?? 'SUBMITTED',
      },
      reviewComment: reviewComment ?? '',
      canApply: canApply ?? false,
      applyComment,
      applyStatus,
      priority,
    })
  }, [
    upsertReviewContext,
    removeReviewContext,
    id,
    key,
    uuid,
    title,
    instructionType,
    status,
    reviewComment,
    canApply,
    applyComment,
    applyStatus,
    priority,
  ])

  useEffect(() => {
    return () => removeReviewContext(id)
  }, [removeReviewContext, id])
}

export function useAgentModalHost() {
  const { registerHost } = useAgent()
  const [id] = useState(() => nextId())
  useEffect(() => registerHost(id), [registerHost, id])
  return id
}

function nextId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function isAbortError(error: unknown) {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && (error as { name?: unknown }).name === 'AbortError'
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }

  return fallback
}
