import { useMutation, useQuery } from '@tanstack/react-query'
import {
  createAiInstructionDraft,
  deleteAiSettings,
  getAiSettings,
  testAiSettings,
  updateAiSettings,
} from '../apis/ai.api'
import type {
  AiConnectionTestResponse,
  AiInstructionDraftRequest,
  AiInstructionDraftResponse,
  AiSettingsResponse,
  AiSettingsUpdateRequest,
} from '../ai/types'
import type { MutationHookOptions, QueryHookOptions } from './shared'

export const aiKeys = {
  settings: () => ['/api/ai/settings'] as const,
}

export const getAiSettingsQueryKey = aiKeys.settings

export function useGetAiSettings<TData = AiSettingsResponse, TError = unknown>(
  options?: QueryHookOptions<AiSettingsResponse, TData, TError>,
) {
  return useQuery({
    queryKey: aiKeys.settings(),
    queryFn: getAiSettings,
    ...options?.query,
  })
}

export function useUpdateAiSettings<TError = unknown, TContext = unknown>(
  options?: MutationHookOptions<AiSettingsResponse, AiSettingsUpdateRequest, TError, TContext>,
) {
  return useMutation({
    mutationFn: updateAiSettings,
    ...options?.mutation,
  })
}

export function useDeleteAiSettings<TError = unknown, TContext = unknown>(
  options?: MutationHookOptions<void, void, TError, TContext>,
) {
  return useMutation({
    mutationFn: deleteAiSettings,
    ...options?.mutation,
  })
}

export function useTestAiSettings<TError = unknown, TContext = unknown>(
  options?: MutationHookOptions<AiConnectionTestResponse, void, TError, TContext>,
) {
  return useMutation({
    mutationFn: testAiSettings,
    ...options?.mutation,
  })
}

export function useCreateAiInstructionDraft<TError = unknown, TContext = unknown>(
  options?: MutationHookOptions<
    AiInstructionDraftResponse,
    { uuid: string; data: AiInstructionDraftRequest },
    TError,
    TContext
  >,
) {
  return useMutation({
    mutationFn: ({ uuid, data }) => createAiInstructionDraft(uuid, data),
    ...options?.mutation,
  })
}
