export type AiInstructionStatus = 'SUBMITTED' | 'IN_PROGRESS' | 'REJECTED' | 'FEEDBACKED'

export interface AiInstructionSummary {
  uuid: string
  title: string
  instructionType: string
  status: AiInstructionStatus
}

export interface AiSettingsResponse {
  configured: boolean
  enabled: boolean
  baseUrl: string
  model: string
  maskedApiKey?: string | null
  updatedAt?: string | null
}

export interface AiSettingsUpdateRequest {
  baseUrl?: string | null
  model?: string | null
  apiKey?: string | null
  enabled?: boolean | null
}

export interface AiConnectionTestResponse {
  ok: boolean
  message: string
  latencyMs?: number | null
}

export interface AiInstructionDraftRequest {
  extraInstruction?: string | null
  draftComment?: string | null
}

export interface AiInstructionDraftResponse {
  comment: string
  suggestedStatus?: AiInstructionStatus | null
  rationale?: string | null
}

export type AiChatRole = 'user' | 'assistant'

export interface AiChatMessage {
  role: AiChatRole
  content: string
}

export interface AiChatRequest {
  messages: AiChatMessage[]
  draftComment?: string | null
}
