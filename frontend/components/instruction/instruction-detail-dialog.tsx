'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { AgentDock } from '@/components/ai/ai-assistant-dock'
import { useAgent, useAgentReviewContext } from '@/components/ai/agent-context'
import type { AgentReviewFormState, AgentReviewStatus } from '@/components/ai/agent-context'
import type { AiInstructionStatus } from '@/lib/api/ai/types'
import { parseApiPayload } from '@/lib/api/response-utils'
import { useGetInstruction, useReview } from '@/lib/api/hooks/instruction'
import type {
  InstructionResponse,
  InstructionReviewRequestStatus,
  UserGroupResponse,
} from '@/lib/api/generated'
import { toast } from 'react-toastify'
import {
  formatInstructionGameTime,
  formatInstructionRealTime,
  getInstructionSubmitterGroupNames,
  INSTRUCTION_STATUS_CLASSNAMES,
  INSTRUCTION_STATUS_LABELS,
  INSTRUCTION_STATUS_VARIANTS,
  INSTRUCTION_TYPE_LABELS,
} from './instruction-utils'
interface InstructionDetailDialogProps {
  instructionUuid: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  canReview: boolean
  onReviewed?: () => void
  groups?: UserGroupResponse[]
}

interface ReviewSnapshot {
  comment: string
  status: InstructionReviewRequestStatus
}

export function InstructionDetailDialog({
  instructionUuid,
  open,
  onOpenChange,
  canReview,
  onReviewed,
  groups = [],
}: InstructionDetailDialogProps) {
  const { openPanel, closePanel } = useAgent()
  const { mutate: reviewInstruction, isPending: isReviewing } = useReview()
  const { data, isLoading, error, refetch } = useGetInstruction(instructionUuid || '', {
    query: {
      enabled: !!instructionUuid && open,
    },
  })

  const instruction = parseApiPayload<InstructionResponse>(data)

  const [status, setStatus] = useState<InstructionReviewRequestStatus>('IN_PROGRESS')
  const [reviewComment, setReviewComment] = useState('')
  const [snapshot, setSnapshot] = useState<ReviewSnapshot | null>(null)
  const [aiDraftApplied, setAiDraftApplied] = useState(false)
  const [aiDraftEdited, setAiDraftEdited] = useState(false)
  const [aiStatusApplied, setAiStatusApplied] = useState(false)

  useEffect(() => {
    if (!instruction) return
    setStatus(instruction.status !== 'SUBMITTED' ? instruction.status : 'IN_PROGRESS')
    setReviewComment(instruction.reviewComment ?? '')
    setSnapshot(null)
    setAiDraftApplied(false)
    setAiDraftEdited(false)
    setAiStatusApplied(false)
  }, [instruction?.uuid, instruction?.reviewedRealTime])

  const submitterGroups = useMemo(() => {
    if (!instruction) return []
    return getInstructionSubmitterGroupNames(instruction, groups)
  }, [instruction, groups])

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

  const handleStatusChange = useCallback((nextStatus: AgentReviewStatus) => {
    setStatus(nextStatus as InstructionReviewRequestStatus)
    setAiStatusApplied(false)
  }, [])

  const handleCommentChange = useCallback((value: string) => {
    setReviewComment(value)
    if (aiDraftApplied) {
      setAiDraftEdited(true)
    }
  }, [aiDraftApplied])

  const handleUndoAi = useCallback(() => {
    if (!snapshot) return
    setReviewComment(snapshot.comment)
    setStatus(snapshot.status)
    setSnapshot(null)
    setAiDraftApplied(false)
    setAiDraftEdited(false)
    setAiStatusApplied(false)
  }, [snapshot])

  const handleSubmit = useCallback(() => {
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
          refetch()
          onReviewed?.()
          closePanel()
        },
        onError: (reviewError: unknown) => {
          console.error('Failed to review instruction:', reviewError)
          toast.error('批改失败，请稍后重试')
        },
      },
    )
  }, [closePanel, instruction, onReviewed, refetch, reviewComment, reviewInstruction, status])

  const reviewState = useMemo<AgentReviewFormState | undefined>(() => (
    canReview && instruction
      ? {
          status: status as AgentReviewStatus,
          comment: reviewComment,
          isSubmitting: isReviewing,
          canSubmit: !isReviewing,
          aiDraftApplied,
          aiDraftEdited,
          aiStatusApplied,
          hasSnapshot: !!snapshot,
          onStatusChange: handleStatusChange,
          onCommentChange: handleCommentChange,
          onSubmit: handleSubmit,
          onUndoAi: handleUndoAi,
        }
      : undefined
  ), [
    aiDraftApplied,
    aiDraftEdited,
    aiStatusApplied,
    canReview,
    handleCommentChange,
    handleStatusChange,
    handleSubmit,
    handleUndoAi,
    instruction,
    isReviewing,
    reviewComment,
    snapshot,
    status,
  ])

  const agentContext = useMemo(() => (
    open && instruction
      ? {
          key: instruction.uuid,
          instruction: {
            uuid: instruction.uuid,
            title: instruction.title,
            instructionType: String(instruction.instructionType),
            status: instruction.status as unknown as AiInstructionStatus,
          },
          reviewComment,
          canApply: canReview,
          applyComment: canReview ? handleApplyComment : undefined,
          applyStatus: canReview ? handleApplyStatus : undefined,
          review: reviewState,
          priority: 1,
        }
      : null
  ), [
    canReview,
    handleApplyComment,
    handleApplyStatus,
    instruction,
    open,
    reviewComment,
    reviewState,
  ])
  useAgentReviewContext(agentContext)

  useEffect(() => {
    if (open && canReview && instruction) {
      openPanel(true)
    }
  }, [canReview, instruction?.uuid, open, openPanel])

  return (
    <>
      <AlertDialog
        open={open}
        onOpenChange={onOpenChange}
      >
        <AlertDialogContent className="!max-w-4xl max-h-[90vh] flex flex-col">
          <AlertDialogHeader className="items-start text-left">
            <div className="flex w-full flex-wrap items-start justify-between gap-3">
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {instruction && (
                    <>
                      <Badge variant="secondary">
                        {INSTRUCTION_TYPE_LABELS[instruction.instructionType]}
                      </Badge>
                      <Badge
                        variant={INSTRUCTION_STATUS_VARIANTS[instruction.status]}
                        className={INSTRUCTION_STATUS_CLASSNAMES[instruction.status]}
                      >
                        {INSTRUCTION_STATUS_LABELS[instruction.status]}
                      </Badge>
                    </>
                  )}
                </div>
                <AlertDialogTitle className="text-2xl">
                  {instruction?.title || '指令详情'}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  查看指令内容、提交信息和最终批改结果。
                </AlertDialogDescription>
              </div>
              {canReview && instruction && (
                <Button onClick={() => openPanel(true)}>
                  批改
                </Button>
              )}
            </div>
          </AlertDialogHeader>

          <div className="relative min-h-0 flex-1">
            <div className="h-full overflow-y-auto pr-1">
              {isLoading && (
              <div className="flex items-center justify-center p-10 text-muted-foreground">
                加载中...
              </div>
            )}
            {!isLoading && !error && instruction && (
              <div className="space-y-6">
                <div className="grid gap-4 rounded-lg bg-muted/40 p-4 md:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">提交人</p>
                    <p className="mt-1 text-sm font-medium">{instruction.submitterName}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">所属用户组</p>
                    <p className="mt-1 text-sm">
                      {submitterGroups.length > 0 ? submitterGroups.join('、') : '未分组'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">提交现实时间</p>
                    <p className="mt-1 text-sm">{formatInstructionRealTime(instruction.submitRealTime)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">提交会议次元时间</p>
                    <p className="mt-1 text-sm">{formatInstructionGameTime(instruction.submitGameTime)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">最后批改人</p>
                    <p className="mt-1 text-sm">{instruction.reviewedByName || '暂无'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">最后批改时间</p>
                    <p className="mt-1 text-sm">
                      {instruction.reviewedRealTime
                        ? formatInstructionRealTime(instruction.reviewedRealTime)
                        : '暂无'}
                    </p>
                  </div>
                </div>

                <Separator />

                <div>
                  <p className="text-sm font-semibold">指令内容</p>
                  <div className="mt-3 whitespace-pre-wrap rounded-lg border bg-background p-4 text-sm leading-6">
                    {instruction.content}
                  </div>
                </div>

                <div>
                  <p className="text-sm font-semibold">最终评语</p>
                  <div className="mt-3 whitespace-pre-wrap rounded-lg border bg-background p-4 text-sm leading-6">
                    {instruction.reviewComment?.trim() || '暂无评语'}
                  </div>
                </div>
              </div>
            )}
            </div>
            <AgentDock variant="modal" />
          </div>

          <AlertDialogFooter className="flex-shrink-0">
            <AlertDialogCancel>关闭</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
