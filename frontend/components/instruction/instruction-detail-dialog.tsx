'use client'

import { useMemo, useState } from 'react'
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
import type { AiInstructionStatus } from '@/lib/api/ai/types'
import { parseApiPayload } from '@/lib/api/response-utils'
import { useGetInstruction } from '@/lib/api/hooks/instruction'
import type { InstructionResponse, UserGroupResponse } from '@/lib/api/generated'
import {
  formatInstructionGameTime,
  formatInstructionRealTime,
  getInstructionSubmitterGroupNames,
  INSTRUCTION_STATUS_CLASSNAMES,
  INSTRUCTION_STATUS_LABELS,
  INSTRUCTION_STATUS_VARIANTS,
  INSTRUCTION_TYPE_LABELS,
} from './instruction-utils'
import { InstructionReviewDialog } from './instruction-review-dialog'

interface InstructionDetailDialogProps {
  instructionUuid: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  canReview: boolean
  onReviewed?: () => void
  groups?: UserGroupResponse[]
}

export function InstructionDetailDialog({
  instructionUuid,
  open,
  onOpenChange,
  canReview,
  onReviewed,
  groups = [],
}: InstructionDetailDialogProps) {
  const { open: agentOpen } = useAgent()
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const { data, isLoading, error, refetch } = useGetInstruction(instructionUuid || '', {
    query: {
      enabled: !!instructionUuid && open,
    },
  })

  const instruction = parseApiPayload<InstructionResponse>(data)

  const submitterGroups = useMemo(() => {
    if (!instruction) return []
    return getInstructionSubmitterGroupNames(instruction, groups)
  }, [instruction, groups])

  const handleReviewed = () => {
    refetch()
    onReviewed?.()
  }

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
          reviewComment: instruction.reviewComment ?? '',
          canApply: false,
          priority: 1,
        }
      : null
  ), [open, instruction])
  useAgentReviewContext(agentContext)

  return (
    <>
      <AlertDialog
        open={open}
        onOpenChange={nextOpen => {
          if (!nextOpen) {
            setReviewDialogOpen(false)
          }
          onOpenChange(nextOpen)
        }}
      >
        <AlertDialogContent className="!fixed !inset-0 !top-0 !left-0 !grid !h-[100dvh] !w-screen !max-w-none !translate-x-0 !translate-y-0 !place-items-center !gap-0 !overflow-visible !rounded-none !bg-transparent !p-0 !shadow-none !ring-0">
          <div className={`relative flex h-[min(760px,calc(100dvh-2rem))] min-h-0 w-[95vw] max-w-4xl flex-col overflow-hidden rounded-xl border bg-background shadow-lg transition-[margin,max-width] duration-200 ${agentOpen ? 'lg:mr-[400px] lg:max-w-[calc(100vw-432px)]' : ''}`}>
          <AlertDialogHeader className="items-start border-b px-6 py-4 text-left">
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
                <Button onClick={() => setReviewDialogOpen(true)}>
                  批改
                </Button>
              )}
            </div>
          </AlertDialogHeader>

          <div className="relative min-h-0 flex-1">
            <div className="h-full overflow-y-auto px-6 py-4">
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
          </div>

          <div className="flex shrink-0 items-center justify-end border-t bg-muted/30 px-6 py-3">
            <AlertDialogCancel>关闭</AlertDialogCancel>
          </div>
          </div>

          <AgentDock variant="modal" />
        </AlertDialogContent>
      </AlertDialog>

      <InstructionReviewDialog
        key={`${instruction?.uuid || 'empty'}-${instruction?.reviewedRealTime || 'none'}-${reviewDialogOpen ? 'open' : 'closed'}`}
        instruction={instruction || null}
        open={reviewDialogOpen}
        onOpenChange={setReviewDialogOpen}
        onSuccess={handleReviewed}
      />
    </>
  )
}
