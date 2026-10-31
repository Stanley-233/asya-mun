'use client'

import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, KeyRound, Loader2, Server, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  aiKeys,
  useDeleteAiSettings,
  useGetAiSettings,
  useTestAiSettings,
  useUpdateAiSettings,
} from '@/lib/api/hooks/ai'
import type { AiSettingsResponse } from '@/lib/api/ai/types'

interface AiSettingsFormProps {
  compact?: boolean
  onSaved?: (settings: AiSettingsResponse) => void
}

type Feedback = { tone: 'success' | 'error' | 'info'; text: string } | null

export function AiSettingsForm({ compact = false, onSaved }: AiSettingsFormProps) {
  const queryClient = useQueryClient()
  const { data: settings, isLoading } = useGetAiSettings()
  const { mutateAsync: updateSettings, isPending: isSaving } = useUpdateAiSettings()
  const { mutateAsync: testSettings, isPending: isTesting } = useTestAiSettings()
  const { mutateAsync: deleteSettings, isPending: isDeleting } = useDeleteAiSettings()

  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [removeArmed, setRemoveArmed] = useState(false)
  const hydratedKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!settings) return
    const key = `${settings.updatedAt ?? 'none'}:${settings.configured}:${settings.baseUrl}:${settings.model}`
    if (hydratedKeyRef.current === key) return
    hydratedKeyRef.current = key
    setBaseUrl(settings.baseUrl)
    setModel(settings.model)
    setApiKey('')
  }, [settings])

  const configured = !!settings?.configured
  const busy = isSaving || isTesting || isDeleting

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setFeedback(null)

    const nextBaseUrl = baseUrl.trim()
    const nextModel = model.trim()
    const nextApiKey = apiKey.trim()

    if (!nextBaseUrl) {
      setFeedback({ tone: 'error', text: '请填写 API 地址' })
      return
    }

    if (!nextModel) {
      setFeedback({ tone: 'error', text: '请填写模型名称' })
      return
    }

    if (!configured && !nextApiKey) {
      setFeedback({ tone: 'error', text: '首次绑定需要填写 API Key' })
      return
    }

    try {
      const result = await updateSettings({
        baseUrl: nextBaseUrl,
        model: nextModel,
        apiKey: nextApiKey || undefined,
      })
      queryClient.setQueryData(aiKeys.settings(), result)
      setApiKey('')
      setRemoveArmed(false)
      setFeedback({ tone: 'success', text: '配置已保存' })
      onSaved?.(result)
    } catch (error) {
      setFeedback({ tone: 'error', text: getErrorMessage(error, '保存失败，请稍后重试') })
    }
  }

  const handleTest = async () => {
    setFeedback(null)
    if (!configured) {
      setFeedback({ tone: 'info', text: '请先保存配置，再测试连接' })
      return
    }

    try {
      const result = await testSettings()
      setFeedback({
        tone: result.ok ? 'success' : 'error',
        text: result.ok
          ? `连接成功${result.latencyMs ? `（${result.latencyMs} ms）` : ''}`
          : result.message || '连接失败',
      })
    } catch (error) {
      setFeedback({ tone: 'error', text: getErrorMessage(error, '测试连接失败') })
    }
  }

  const handleDelete = async () => {
    if (!removeArmed) {
      setRemoveArmed(true)
      setFeedback({ tone: 'info', text: '再次点击“确认解除”以删除已保存的 Key' })
      return
    }

    setFeedback(null)
    try {
      await deleteSettings()
      hydratedKeyRef.current = null
      setApiKey('')
      setRemoveArmed(false)
      await queryClient.invalidateQueries({ queryKey: aiKeys.settings() })
      setFeedback({ tone: 'success', text: '已解除 AI 绑定' })
    } catch (error) {
      setFeedback({ tone: 'error', text: getErrorMessage(error, '解除绑定失败') })
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-3">
      <div className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        <Sparkles className="mr-1.5 inline size-3.5 text-primary" />
        支持任意 OpenAI 协议兼容服务；填写服务地址、模型和 API Key 即可。
      </div>

      <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
        <Label htmlFor="ai-base-url" className="flex items-center gap-1.5 text-xs">
          <Server className="size-3.5 text-muted-foreground" />
          API 地址
        </Label>
        <Input
          id="ai-base-url"
          value={baseUrl}
          onChange={event => setBaseUrl(event.target.value)}
          placeholder="https://api.openai.com/v1"
          autoComplete="off"
          spellCheck={false}
          className={compact ? 'h-8 text-xs' : undefined}
          disabled={busy}
        />
      </div>

      <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
        <Label htmlFor="ai-api-key" className="flex items-center gap-1.5 text-xs">
          <KeyRound className="size-3.5 text-muted-foreground" />
          API Key
        </Label>
        <Input
          id="ai-api-key"
          type="password"
          value={apiKey}
          onChange={event => setApiKey(event.target.value)}
          placeholder={configured
            ? `已保存 ${settings?.maskedApiKey || ''}，留空保持不变`
            : 'sk-...'}
          autoComplete="new-password"
          spellCheck={false}
          className={compact ? 'h-8 text-xs' : undefined}
          disabled={busy}
        />
        <p className="text-[0.68rem] leading-5 text-muted-foreground">
          Key 只保存在服务端并加密存储，不会回传到浏览器。
        </p>
      </div>

      <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
        <Label htmlFor="ai-model" className="text-xs">模型</Label>
        <Input
          id="ai-model"
          value={model}
          onChange={event => setModel(event.target.value)}
          placeholder="gpt-4.1-mini"
          autoComplete="off"
          spellCheck={false}
          className={compact ? 'h-8 text-xs' : undefined}
          disabled={busy}
        />
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-2.5 py-2 text-xs ${
            feedback.tone === 'success'
              ? 'border-green-200 bg-green-50 text-green-800'
              : feedback.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-border bg-muted/40 text-muted-foreground'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
          {isSaving ? '保存中...' : '保存配置'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleTest}
          disabled={busy || !configured}
        >
          {isTesting && <Loader2 className="size-3.5 animate-spin" />}
          {isTesting ? '测试中...' : '测试连接'}
        </Button>
        {configured && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={removeArmed ? 'text-destructive' : 'text-muted-foreground'}
            onClick={handleDelete}
            disabled={busy}
          >
            <Trash2 className="size-3.5" />
            {isDeleting ? '解除中...' : removeArmed ? '确认解除' : '解除绑定'}
          </Button>
        )}
      </div>

      {isLoading && (
        <p className="text-xs text-muted-foreground">正在读取当前配置...</p>
      )}
    </form>
  )
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }

  return fallback
}
