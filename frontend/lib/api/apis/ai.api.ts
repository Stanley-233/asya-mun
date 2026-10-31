import type {
  AiConnectionTestResponse,
  AiInstructionDraftRequest,
  AiInstructionDraftResponse,
  AiSettingsResponse,
  AiSettingsUpdateRequest,
} from '../ai/types'
import { apiRequester } from '../client'

export async function getAiSettings() {
  return apiRequester.requestProtected<AiSettingsResponse>({
    path: '/api/ai/settings',
    method: 'GET',
  })
}

export async function updateAiSettings(data: AiSettingsUpdateRequest) {
  return apiRequester.requestProtected<AiSettingsResponse>({
    path: '/api/ai/settings',
    method: 'PUT',
    body: data,
  })
}

export async function deleteAiSettings() {
  return apiRequester.requestProtected<void>({
    path: '/api/ai/settings',
    method: 'DELETE',
  })
}

export async function testAiSettings() {
  return apiRequester.requestProtected<AiConnectionTestResponse>({
    path: '/api/ai/settings/test',
    method: 'POST',
  })
}

export async function createAiInstructionDraft(
  uuid: string,
  data: AiInstructionDraftRequest,
) {
  return apiRequester.requestProtected<AiInstructionDraftResponse>({
    path: `/api/ai/instructions/${uuid}/draft`,
    method: 'POST',
    body: data,
  })
}
