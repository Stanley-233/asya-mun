'use client'

import { useCallback, useMemo, useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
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
import { AgentDock } from '@/components/ai/ai-assistant-dock'
import { useAgent, useAgentReviewContext } from '@/components/ai/agent-context'
import { useReview } from '@/lib/api/hooks/instruction'
import type {
  InstructionResponse,
  InstructionReviewRequestStatus,
} from '@/lib/api/generated'
import type { AiInstructionStatus } from '@/lib/api/ai/types'
import { toast } from 'react-toastify'
import { INSTRUCTION_STATUS_LABELS } from './instruction-utils'

const reviewStatusOptions: InstructionReviewRequestStatus[] = [
  'IN_PROGRESS',
  'REJECTED',
  'FEEDBACKED',
]

interface InstructionReviewDialogProps {
  instruction: InstructionResponse | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess?: () => void
}

interface ReviewSnapshot {
  comment: string
  status: InstructionReviewRequestStatus
}

export function InstructionReviewDialog({
  instruction,
  open,
  onOpenChange,
  onSuccess,
}: InstructionReviewDialogProps) {
  const { open: agentOpen } = useAgent()
  const defaultStatus: InstructionReviewRequestStatus =
    instruction && instruction.status !== 'SUBMITTED' ? instruction.status : 'IN_PROGRESS'
  const { mutate: reviewInstruction, isPending } = useReview()
  const [status, setStatus] = useState<InstructionReviewRequestStatus>(defaultStatus)
  const [reviewComment, setReviewComment] = useState(instruction?.reviewComment || '')
  const [snapshot, setSnapshot] = useState<ReviewSnapshot | null>(null)
  const [aiDraftApplied, setAiDraftApplied] = useState(false)
  const [aiDraftEdited, setAiDraftEdited] = useState(false)
  const [aiStatusApplied, setAiStatusApplied] = useState(false)

  const captureSnapshot = useCallback(() => {
    setSnapshot(current => current ?? { comment: reviewComment, status })
  }, [reviewComment, status])

  const handleApplyComment = useCallback((comment: string) => {
    captureSnapshot()
    setReviewComment(comment)
    setAiDraftApplied(true)
    setAiDraftEdited(false)
  }, [captureSnapshot])

  const handleApplyStatus = useCallback((nextStatus: AiInstructionStatus) => {
    captureSnapshot()
    setStatus(nextStatus as InstructionReviewRequestStatus)
    setAiStatusApplied(true)
  }, [captureSnapshot])

  const agentContext = useMemo(() => (
    instruction
      ? {
          key: instruction.uuid,
          instruction: {
            uuid: instruction.uuid,
            title: instruction.title,
            instructionType: String(instruction.instructionType),
            status: instruction.status as unknown as AiInstructionStatus,
          },
          reviewComment,
          canApply: true,
          applyComment: handleApplyComment,
          applyStatus: handleApplyStatus,
          priority: 2,
        }
      : null
  ), [instruction, reviewComment, handleApplyComment, handleApplyStatus])
  useAgentReviewContext(open ? agentContext : null)

  const handleUndoAi = () => {
    if (!snapshot) return
    setReviewComment(snapshot.comment)
    setStatus(snapshot.status)
    setSnapshot(null)
    setAiDraftApplied(false)
    setAiDraftEdited(false)
    setAiStatusApplied(false)
  }

  const handleReviewCommentChange = (value: string) => {
    setReviewComment(value)
    if (aiDraftApplied) {
      setAiDraftEdited(true)
    }
  }

  const handleSubmit = () => {
    if (!instruction) return

    reviewInstruction(
      {
        uuid: instruction.uuid,
        data: {
          status,
          reviewComment: reviewComment.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          toast.success('批改成功')
          onSuccess?.()
          onOpenChange(false)
        },
        onError: error => {
          console.error('Failed to review instruction:', error)
          toast.error('批改失败，请稍后重试')
        },
      },
    )
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="!fixed !inset-0 !top-0 !left-0 !grid !h-[100dvh] !w-screen !max-w-none !translate-x-0 !translate-y-0 !place-items-center !gap-0 !overflow-visible !rounded-none !bg-transparent !p-0 !shadow-none !ring-0">
        <div className={`relative flex h-[min(760px,calc(100dvh-2rem))] min-h-0 w-[95vw] max-w-4xl flex-col overflow-hidden rounded-xl border bg-background shadow-lg transition-[margin,max-width] duration-200 ${agentOpen ? 'lg:mr-[400px] lg:max-w-[calc(100vw-432px)]' : ''}`}>
          <AlertDialogHeader className="shrink-0 items-start border-b px-6 py-4 text-left">
            <div className="flex w-full flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <AlertDialogTitle className="text-xl">批改指令</AlertDialogTitle>
                <AlertDialogDescription>
                  {instruction?.submitterName
                    ? `来自 ${instruction.submitterName} 的 ${instruction.title || '指令'}`
                    : '选择批改状态并填写给提交人的评语。'}
                </AlertDialogDescription>
              </div>
              {aiDraftApplied && (
                <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-1 text-[0.68rem] font-medium text-primary">
                  AI 草稿 · {aiDraftEdited ? '已修改' : '待核对'}
                </span>
              )}
            </div>
          </AlertDialogHeader>

          <div className="relative min-h-0 flex-1">
            <div className="h-full overflow-y-auto px-6 py-4">
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="instruction-review-status" className="flex items-center gap-2">
                    状态
                    {aiStatusApplied && (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[0.62rem] font-medium text-primary">
                        AI 建议
                      </span>
                    )}
                  </Label>
                  <Select value={status} onValueChange={value => {
                    setStatus(value as InstructionReviewRequestStatus)
                    setAiStatusApplied(false)
                  }}>
                    <SelectTrigger id="instruction-review-status" className="w-full">
                      <SelectValue placeholder="选择状态" />
                    </SelectTrigger>
                    <SelectContent align="start">
                      {reviewStatusOptions.map(option => (
                        <SelectItem key={option} value={option}>
                          {INSTRUCTION_STATUS_LABELS[option]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="instruction-review-comment" className="flex items-center gap-2">
                      评语
                      {aiDraftApplied && (
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[0.62rem] font-medium text-primary">
                          AI 草稿{aiDraftEdited ? ' · 已修改' : ''}
                        </span>
                      )}
                    </Label>
                    {snapshot && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={handleUndoAi}
                        className="text-muted-foreground"
                      >
                        撤销 AI 建议
                      </Button>
                    )}
                  </div>
                  <Textarea
                    id="instruction-review-comment"
                    value={reviewComment}
                    onChange={event => handleReviewCommentChange(event.target.value)}
                    placeholder="请输入评语，或让右下角的 AI 先起草"
                    rows={10}
                    className="min-h-[180px] max-h-[320px] [field-sizing:fixed] break-all"
                  />
                  <p className="text-xs text-muted-foreground">
                    右下角 AI 只生成草稿；提交前请核对内容与状态。
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/30 px-6 py-3">
            <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">
              AI 不会自动提交批改
            </span>
            <AlertDialogCancel disabled={isPending}>取消</AlertDialogCancel>
            <Button onClick={handleSubmit} disabled={isPending || !instruction}>
              {isPending ? '提交中...' : '提交批改'}
            </Button>
          </div>
        </div>

        {instruction && <AgentDock variant="modal" />}
      </AlertDialogContent>
    </AlertDialog>
  )
}
