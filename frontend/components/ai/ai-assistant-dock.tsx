'use client'

import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Check,
  Copy,
  Info,
  Loader2,
  Pin,
  PinOff,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/lib/contexts/auth-context'
import { aiKeys, useGetAiSettings } from '@/lib/api/hooks/ai'
import type { AiInstructionStatus } from '@/lib/api/ai/types'
import {
  AgentChatEntry,
  AgentReviewFormState,
  AgentReviewStatus,
  useAgent,
  useAgentModalHost,
} from './agent-context'
import { AiSettingsForm } from './ai-settings-form'

const TYPE_LABELS: Record<string, string> = {
  MILITARY: '军事',
  DIPLOMACY: '外交',
  ECONOMY: '经济',
  INTERNAL: '内政',
  OTHER: '其他',
}

const STATUS_LABELS: Record<AiInstructionStatus, string> = {
  SUBMITTED: '已提交',
  IN_PROGRESS: '处理中',
  REJECTED: '已驳回',
  FEEDBACKED: '已反馈',
}

const REVIEW_STATUS_OPTIONS: AgentReviewStatus[] = ['IN_PROGRESS', 'REJECTED', 'FEEDBACKED']

interface AgentDockProps {
  variant: 'global' | 'modal'
}

export function AgentDock({ variant }: AgentDockProps) {
  if (variant === 'modal') {
    return <ModalAgentDock />
  }

  return <GlobalAgentDock />
}

function ModalAgentDock() {
  const hostId = useAgentModalHost()
  const { activeHostId } = useAgent()
  if (activeHostId !== hostId) {
    return null
  }

  return <AgentDockSurface variant="modal" />
}

function GlobalAgentDock() {
  const { hostCount } = useAgent()
  if (hostCount > 0) {
    return null
  }

  return <AgentDockSurface variant="global" />
}

function AgentDockSurface({ variant }: AgentDockProps) {
  const { canManageConference } = useAuth()
  const {
    open,
    pinned,
    view,
    input,
    messages,
    isStreaming,
    isDrafting,
    error,
    activeContext,
    setOpen,
    setPinned,
    setView,
    setInput,
    openPanel,
    closePanel,
    send,
    generateDraft,
    stop,
    clear,
    applyComment,
    applyStatus,
  } = useAgent()
  const { data: settings, isLoading: settingsLoading } = useGetAiSettings({
    query: {
      enabled: canManageConference,
      staleTime: 30_000,
    },
  })
  const queryClient = useQueryClient()

  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [appliedId, setAppliedId] = useState<string | null>(null)

  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)

  const configured = !!settings?.configured
  const contextKey = activeContext?.key ?? 'general'

  const clearHoverTimer = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => clearHoverTimer()
  }, [])

  useEffect(() => {
    setCopiedId(null)
    setAppliedId(null)
  }, [contextKey])

  useEffect(() => {
    if (!open || !scrollRef.current) return
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [messages, open])

  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => {
      if (
        pinned
        && view === 'chat'
        && typeof window !== 'undefined'
        && window.matchMedia('(hover: hover)').matches
      ) {
        composerRef.current?.focus()
      }
    }, 80)
    return () => clearTimeout(timer)
  }, [open, pinned, view])

  useEffect(() => {
    if (!open) return

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closePanel()
    }

    document.addEventListener('keydown', handleEscape, true)
    return () => document.removeEventListener('keydown', handleEscape, true)
  }, [open, closePanel])

  const handlePointerEnter = () => {
    if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) {
      return
    }

    if (open) {
      clearHoverTimer()
      return
    }

    clearHoverTimer()
    hoverTimerRef.current = setTimeout(() => setOpen(true), 160)
  }

  const handlePointerLeave = () => {
    if (pinned || isStreaming) {
      return
    }

    clearHoverTimer()
    hoverTimerRef.current = setTimeout(() => setOpen(false), 240)
  }

  const handleCopy = async (entry: AgentChatEntry) => {
    const text = entry.draft?.comment || entry.content
    if (!text.trim()) return

    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(entry.id)
      setTimeout(() => setCopiedId(current => (current === entry.id ? null : current)), 1600)
    } catch {
      // Clipboard may be unavailable in some browsers.
    }
  }

  const handleApplyComment = (entry: AgentChatEntry) => {
    if (!activeContext?.canApply) return
    const text = entry.draft?.comment || entry.content
    if (!text.trim()) return
    applyComment(entry)
    setAppliedId(entry.id)
    setTimeout(() => setAppliedId(current => (current === entry.id ? null : current)), 1800)
  }

  const handleApplyStatus = (status: AiInstructionStatus) => {
    if (!activeContext?.canApply) return
    applyStatus(status)
  }

  if (!canManageConference) {
    return null
  }

  const isReviewContext = !!activeContext
  const canApply = !!activeContext?.canApply
  const contextTitle = activeContext?.instruction.title?.trim()
    || (isReviewContext ? '当前指令' : '通用会议助手')
  const contextType = activeContext
    ? TYPE_LABELS[activeContext.instruction.instructionType] || '指令'
    : null

  return (
    <div className={variant === 'modal' ? 'pointer-events-none absolute inset-0 z-30' : 'pointer-events-none fixed inset-0 z-40'}>
      <div className="pointer-events-none absolute inset-x-3 bottom-3 top-3 flex flex-col items-end justify-end sm:inset-x-4 sm:bottom-4 sm:top-4">
        {open ? (
          <div
            className="pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-popover text-popover-foreground shadow-2xl sm:w-[380px]"
            onMouseEnter={clearHoverTimer}
            onMouseLeave={handlePointerLeave}
            onPointerDown={event => {
              const target = event.target as HTMLElement
              if (target.closest('button')) return
              setPinned(true)
            }}
            role="complementary"
            aria-label="ASYA Agent"
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-border/70 px-3 py-2.5">
              {view === 'settings' ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setView('chat')}
                    aria-label="返回 AI 对话"
                  >
                    <ArrowLeft className="size-4" />
                  </Button>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-5">AI 设置</p>
                    <p className="truncate text-[0.68rem] text-muted-foreground">
                      OpenAI 协议兼容服务
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Sparkles className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-5">ASYA Agent</p>
                    <p className="truncate text-[0.68rem] text-muted-foreground">
                      {settingsLoading
                        ? '正在读取配置...'
                        : configured
                          ? `${settings?.model || 'OpenAI 协议'} · 已绑定`
                          : '未绑定 AI 服务'}
                    </p>
                  </div>
                  {messages.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={clear}
                      aria-label="清空对话"
                      title="清空对话"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setView('settings')}
                    aria-label="AI 设置"
                    title="AI 设置"
                  >
                    <Settings2 className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setPinned(value => !value)}
                    aria-label={pinned ? '取消固定' : '固定面板'}
                    title={pinned ? '取消固定' : '固定面板'}
                  >
                    {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={closePanel}
                aria-label="关闭 AI 面板"
              >
                <X className="size-4" />
              </Button>
            </div>

            {view === 'settings' ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <AiSettingsForm
                  compact
                  onSaved={() => {
                    void queryClient.invalidateQueries({ queryKey: aiKeys.settings() })
                    setView('chat')
                  }}
                />
              </div>
            ) : (
              <>
                <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 bg-muted/30 px-3 py-1.5 text-[0.68rem] text-muted-foreground">
                  <Sparkles className="size-3 text-primary" />
                  <span className="truncate">{contextTitle}</span>
                  {contextType && (
                    <>
                      <span className="shrink-0 text-muted-foreground/60">·</span>
                      <span className="shrink-0">{contextType}</span>
                    </>
                  )}
                  {!isReviewContext && (
                    <span className="ml-auto shrink-0 rounded bg-muted px-1.5 py-0.5 text-[0.6rem]">
                      通用
                    </span>
                  )}
                </div>

                <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3">
                  {activeContext?.review && (
                    <>
                      <AgentReviewForm review={activeContext.review} />
                      <div className="border-t border-border/60" />
                    </>
                  )}

                  {!configured && !settingsLoading ? (
                    <div className="rounded-xl border border-dashed border-border bg-muted/20 p-3">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <Sparkles className="size-4 text-primary" />
                        尚未绑定 AI 服务
                      </div>
                      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                        支持任意 OpenAI 协议兼容地址。填写服务地址、模型和 API Key 后即可使用。
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        className="mt-2.5"
                        onClick={() => setView('settings')}
                      >
                        去绑定
                      </Button>
                    </div>
                  ) : messages.length === 0 ? (
                    isReviewContext ? (
                      <div className="space-y-3">
                        <div>
                          <p className="text-sm font-medium">根据当前指令起草评语</p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            可以生成一份建议评语，也可以追问缺失信息或让 AI 改写。
                          </p>
                          {!canApply && (
                            <p className="mt-1 text-[0.65rem] text-amber-700">
                              当前为查看模式，打开【批改】后可直接填入评语。
                            </p>
                          )}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          className="w-full"
                          onClick={() => void generateDraft()}
                          disabled={isDrafting || settingsLoading}
                        >
                          {isDrafting ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="size-3.5" />
                          )}
                          {isDrafting ? '正在起草...' : '生成批改草稿'}
                        </Button>
                        <div className="flex flex-wrap gap-1.5">
                          <QuickAction
                            disabled={isDrafting || settingsLoading}
                            onClick={() =>
                              send('请指出这条指令缺失的关键信息，并说明为什么影响执行。不要给完整评语。')
                            }
                          >
                            指出缺失信息
                          </QuickAction>
                          {activeContext?.reviewComment.trim() && (
                            <QuickAction
                              disabled={isDrafting || settingsLoading}
                              onClick={() =>
                                void generateDraft('润色当前评语，保持原意，使表达更清晰、更有学团口吻。')
                              }
                            >
                              润色当前评语
                            </QuickAction>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <p className="text-sm font-medium">我是 ASYA 会议助手</p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            可以帮你梳理会议流程、起草文本，或回答批改相关的问题。打开一条代表指令的批改后，我也可以结合当前指令起草评语。
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <QuickAction disabled={settingsLoading} onClick={() => send('解释一下学团批改指令的流程。')}>
                            解释批改流程
                          </QuickAction>
                          <QuickAction disabled={settingsLoading} onClick={() => send('帮我起草一段会议通知，语气正式、简洁。')}>
                            起草会议通知
                          </QuickAction>
                          <QuickAction disabled={settingsLoading} onClick={() => send('一条好的指令批语通常应包含哪些要素？')}>
                            评语要素
                          </QuickAction>
                        </div>
                      </div>
                    )
                  ) : (
                    <>
                      {messages.map(entry => (
                        <ChatMessage
                          key={entry.id}
                          entry={entry}
                          canApply={canApply}
                          copied={copiedId === entry.id}
                          applied={appliedId === entry.id}
                          onCopy={() => void handleCopy(entry)}
                          onApply={() => handleApplyComment(entry)}
                          onApplyStatus={handleApplyStatus}
                        />
                      ))}
                      <div className="flex flex-wrap gap-1.5">
                        {isReviewContext ? (
                          <>
                            <QuickAction disabled={isDrafting || isStreaming} onClick={() => void generateDraft('把评语改得更简洁，控制在 100 字以内。')}>
                              更简洁
                            </QuickAction>
                            <QuickAction disabled={isDrafting || isStreaming} onClick={() => void generateDraft('把评语改得更严格，明确指出不能直接受理或需要补充的理由。')}>
                              更严格
                            </QuickAction>
                            <QuickAction disabled={isDrafting || isStreaming} onClick={() => void generateDraft('在评语中补充一条与执行相关的风险提示。')}>
                              补一条风险提示
                            </QuickAction>
                          </>
                        ) : (
                          <>
                            <QuickAction disabled={isStreaming} onClick={() => send('解释一下学团批改指令的流程。')}>
                              批改流程
                            </QuickAction>
                            <QuickAction disabled={isStreaming} onClick={() => send('帮我起草一段会议通知，语气正式、简洁。')}>
                              会议通知
                            </QuickAction>
                            <QuickAction disabled={isStreaming} onClick={() => send('一条好的指令批语通常应包含哪些要素？')}>
                              评语要素
                            </QuickAction>
                          </>
                        )}
                      </div>
                    </>
                  )}

                  {error && (
                    <div className="flex items-start gap-1.5 rounded-lg border border-destructive/20 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
                      <Info className="mt-0.5 size-3.5 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}
                </div>

                <div className="shrink-0 border-t border-border/60 p-2.5">
                  <div className="flex items-end gap-1.5 rounded-xl border border-border/80 bg-background p-1.5 focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10">
                    <Textarea
                      ref={composerRef}
                      aria-label="继续追问 ASYA Agent"
                      value={input}
                      onChange={event => setInput(event.target.value)}
                      onFocus={() => setPinned(true)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault()
                          send()
                        }
                      }}
                      placeholder={configured ? '继续追问，或让 Agent 改写…' : '请先绑定 AI 服务'}
                      rows={1}
                      disabled={!configured || isStreaming || isDrafting}
                      className="max-h-24 min-h-8 resize-none border-0 bg-transparent px-1.5 py-1 text-sm shadow-none focus-visible:ring-0 disabled:opacity-60"
                    />
                    {isStreaming ? (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        onClick={stop}
                        aria-label="停止生成"
                        title="停止生成"
                      >
                        <Square className="size-3.5" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="icon-sm"
                        onClick={() => send()}
                        disabled={!input.trim() || !configured || isDrafting}
                        aria-label="发送"
                        title="发送"
                      >
                        <Send className="size-3.5" />
                      </Button>
                    )}
                  </div>
                  <p className="mt-1 px-1 text-[0.62rem] text-muted-foreground">
                    {isReviewContext ? 'AI 只生成草稿，提交前请核对' : 'AI 可能会出错，请核对重要信息'}
                  </p>
                </div>
              </>
            )}
          </div>
        ) : (
          <button
            type="button"
            onMouseEnter={handlePointerEnter}
            onMouseLeave={handlePointerLeave}
            onClick={() => openPanel(true)}
            className="pointer-events-auto group relative flex size-12 items-center justify-center rounded-full border border-border/80 bg-popover text-primary shadow-xl transition-all hover:-translate-y-0.5 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            aria-label="打开 ASYA Agent"
            aria-expanded={open}
            title="ASYA Agent"
          >
            <Sparkles className="size-5" />
            <span
              className={`absolute right-0.5 top-0.5 size-2.5 rounded-full border-2 border-popover ${
                configured ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>
    </div>
  )
}

function AgentReviewForm({ review }: { review: AgentReviewFormState }) {
  return (
    <form
      onSubmit={event => {
        event.preventDefault()
        review.onSubmit()
      }}
      className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">批改</p>
        <span className="text-[0.62rem] text-muted-foreground">人工确认后提交</span>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="agent-review-status" className="flex items-center gap-2 text-xs">
          状态
          {review.aiStatusApplied && (
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[0.6rem] font-medium text-primary">
              AI 建议
            </span>
          )}
        </Label>
        <Select
          value={review.status}
          onValueChange={value => review.onStatusChange(value as AgentReviewStatus)}
          disabled={review.isSubmitting}
        >
          <SelectTrigger id="agent-review-status" className="h-8 w-full text-xs">
            <SelectValue placeholder="选择状态" />
          </SelectTrigger>
          <SelectContent align="start">
            {REVIEW_STATUS_OPTIONS.map(option => (
              <SelectItem key={option} value={option}>
                {STATUS_LABELS[option]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="agent-review-comment" className="flex items-center gap-2 text-xs">
            评语
            {review.aiDraftApplied && (
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[0.6rem] font-medium text-primary">
                AI 草稿{review.aiDraftEdited ? ' · 已修改' : ''}
              </span>
            )}
          </Label>
          {review.hasSnapshot && (
            <button
              type="button"
              onClick={review.onUndoAi}
              className="text-[0.65rem] text-muted-foreground transition-colors hover:text-foreground"
            >
              撤销 AI 建议
            </button>
          )}
        </div>
        <Textarea
          id="agent-review-comment"
          value={review.comment}
          onChange={event => review.onCommentChange(event.target.value)}
          placeholder="请输入评语，或让下方 Agent 起草"
          rows={5}
          disabled={review.isSubmitting}
          className="max-h-[220px] min-h-[110px] resize-none text-sm [field-sizing:fixed]"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.62rem] leading-4 text-muted-foreground">
          AI 只生成草稿，提交前请核对
        </p>
        <Button type="submit" size="sm" disabled={review.isSubmitting || !review.canSubmit}>
          {review.isSubmitting ? '提交中...' : '提交批改'}
        </Button>
      </div>
    </form>
  )
}

function ChatMessage({
  entry,
  canApply,
  copied,
  applied,
  onCopy,
  onApply,
  onApplyStatus,
}: {
  entry: AgentChatEntry
  canApply: boolean
  copied: boolean
  applied: boolean
  onCopy: () => void
  onApply: () => void
  onApplyStatus: (status: AiInstructionStatus) => void
}) {
  if (entry.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[88%] rounded-2xl rounded-br-md bg-muted px-3 py-2 text-sm leading-6">
          {entry.content}
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-2">
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        {entry.pending && !entry.content ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Sparkles className="size-3.5" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        {entry.pending && !entry.content ? (
          <p className="text-xs text-muted-foreground">正在生成...</p>
        ) : entry.error ? (
          <p className="rounded-lg border border-destructive/20 bg-destructive/5 px-2.5 py-2 text-xs leading-5 text-destructive">
            {entry.error}
          </p>
        ) : entry.draft ? (
          <div className="overflow-hidden rounded-xl border border-primary/15 bg-primary/[0.035]">
            <div className="flex items-center justify-between gap-2 border-b border-primary/10 px-3 py-1.5">
              <span className="text-[0.68rem] font-semibold text-primary">建议评语</span>
              {entry.draft.suggestedStatus && (
                <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[0.62rem] font-medium text-primary">
                  {STATUS_LABELS[entry.draft.suggestedStatus] || entry.draft.suggestedStatus}
                </span>
              )}
            </div>
            <div className="space-y-2 px-3 py-2.5">
              <p className="whitespace-pre-wrap text-sm leading-6">{entry.draft.comment}</p>
              {entry.draft.rationale?.trim() && (
                <p className="text-[0.68rem] leading-5 text-muted-foreground">
                  建议理由：{entry.draft.rationale.trim()}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {canApply ? (
                  <Button type="button" size="xs" onClick={onApply}>
                    {applied ? <Check className="size-3" /> : <Sparkles className="size-3" />}
                    {applied ? '已填入' : '填入评语'}
                  </Button>
                ) : (
                  <span className="text-[0.65rem] text-muted-foreground">打开批改后可填入评语</span>
                )}
                <Button type="button" size="xs" variant="ghost" onClick={onCopy}>
                  {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copied ? '已复制' : '复制'}
                </Button>
                {canApply && entry.draft.suggestedStatus && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => onApplyStatus(entry.draft!.suggestedStatus!)}
                  >
                    采用状态
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            <p className="whitespace-pre-wrap text-sm leading-6">{entry.content}</p>
            {entry.content.trim() && (
              <div className="flex items-center gap-1">
                {canApply && (
                  <Button type="button" size="xs" variant="ghost" className="text-muted-foreground" onClick={onApply}>
                    {applied ? <Check className="size-3" /> : <Sparkles className="size-3" />}
                    {applied ? '已填入' : '填入评语'}
                  </Button>
                )}
                <Button type="button" size="xs" variant="ghost" className="text-muted-foreground" onClick={onCopy}>
                  {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copied ? '已复制' : '复制'}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function QuickAction({
  children,
  disabled,
  onClick,
}: {
  children: React.ReactNode
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-full border border-border/80 bg-background px-2.5 py-1 text-[0.68rem] text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
    >
      {children}
    </button>
  )
}
