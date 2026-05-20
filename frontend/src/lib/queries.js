import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api';

const KEYS = {
  flags: (projectKey) => ['flags', projectKey],
  flag: (flagId) => ['flag', flagId],
  segments: (projectKey) => ['segments', projectKey],
  segment: (segmentId) => ['segment', segmentId],
  environments: (projectKey) => ['environments', projectKey],
  flagHistory: (flagId) => ['flag-history', flagId],
  pendingChanges: (envId) => ['pending-changes', envId],
};

export function useFlags(projectKey, params = {}) {
  const search = new URLSearchParams();
  if (params.archived) search.set('archived', 'true');
  if (params.search) search.set('search', params.search);
  return useQuery({
    queryKey: [...KEYS.flags(projectKey), params],
    queryFn: () => apiFetch(`/projects/${projectKey}/flags?${search.toString()}`),
    enabled: Boolean(projectKey),
  });
}

export function useFlag(flagId) {
  return useQuery({
    queryKey: KEYS.flag(flagId),
    queryFn: () => apiFetch(`/flags/${flagId}`),
    enabled: Boolean(flagId),
  });
}

export function useSegments(projectKey) {
  return useQuery({
    queryKey: KEYS.segments(projectKey),
    queryFn: () => apiFetch(`/projects/${projectKey}/segments`),
    enabled: Boolean(projectKey),
  });
}

export function useSegment(segmentId) {
  return useQuery({
    queryKey: KEYS.segment(segmentId),
    queryFn: () => apiFetch(`/segments/${segmentId}`),
    enabled: Boolean(segmentId),
  });
}

export function useEnvironments(projectKey) {
  return useQuery({
    queryKey: KEYS.environments(projectKey),
    queryFn: () => apiFetch(`/projects/${projectKey}/environments`),
    enabled: Boolean(projectKey),
  });
}

export function useFlagHistory(flagId, params = {}) {
  const search = new URLSearchParams({
    resource_type: 'flag',
    resource_id: flagId || '',
    ...(params.cursor ? { cursor: params.cursor } : {}),
    ...(params.limit ? { limit: String(params.limit) } : {}),
  });
  return useQuery({
    queryKey: [...KEYS.flagHistory(flagId), params],
    queryFn: () => apiFetch(`/audit?${search.toString()}`),
    enabled: Boolean(flagId),
  });
}

export function usePendingChanges(environmentId) {
  return useQuery({
    queryKey: KEYS.pendingChanges(environmentId),
    queryFn: () => {
      const s = new URLSearchParams({ status: 'pending' });
      if (environmentId) s.set('environment_id', environmentId);
      return apiFetch(`/pending-changes?${s.toString()}`);
    },
    enabled: Boolean(environmentId),
  });
}

export function useToggleFlag(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ flagId, environmentId, enabled, changeReason }) =>
      apiFetch(`/flags/${flagId}/toggle`, {
        method: 'POST',
        body: {
          environment_id: environmentId,
          enabled,
          ...(changeReason ? { change_reason: changeReason } : {}),
        },
      }),
    onMutate: async ({ flagId, environmentId, enabled }) => {
      await qc.cancelQueries({ queryKey: KEYS.flag(flagId) });
      const previous = qc.getQueryData(KEYS.flag(flagId));
      if (previous?.states) {
        const states = { ...previous.states };
        const envKey = Object.keys(states).find(
          (k) => states[k]?.environment_id === environmentId,
        );
        if (envKey) {
          states[envKey] = { ...states[envKey], enabled };
          qc.setQueryData(KEYS.flag(flagId), { ...previous, states });
        }
      }
      return { previous };
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(KEYS.flag(vars.flagId), ctx.previous);
    },
    onSettled: (_data, _err, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.flag(vars.flagId) });
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.flags(projectKey) });
    },
  });
}

export function usePatchTargeting(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ flagId, environmentId, defaultVariantOverride, rules, changeReason }) =>
      apiFetch(`/flags/${flagId}/targeting`, {
        method: 'PATCH',
        body: {
          environment_id: environmentId,
          default_variant_override: defaultVariantOverride,
          rules,
          ...(changeReason ? { change_reason: changeReason } : {}),
        },
      }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.flag(vars.flagId) });
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.flags(projectKey) });
    },
  });
}

export function useCreateFlag(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch(`/projects/${projectKey}/flags`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.flags(projectKey) });
    },
  });
}

export function useUpdateFlag(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ flagId, ...body }) =>
      apiFetch(`/flags/${flagId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.flag(vars.flagId) });
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.flags(projectKey) });
    },
  });
}

export function useArchiveFlag(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ flagId, archived }) =>
      apiFetch(`/flags/${flagId}`, {
        method: 'PATCH',
        body: { archived },
      }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.flag(vars.flagId) });
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.flags(projectKey) });
    },
  });
}

export function useDeleteFlag(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ flagId }) =>
      apiFetch(`/flags/${flagId}`, { method: 'DELETE' }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.flags(projectKey) });
    },
  });
}

export function useCreateSegment(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch(`/projects/${projectKey}/segments`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.segments(projectKey) });
    },
  });
}

export function usePatchSegment(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ segmentId, ...body }) =>
      apiFetch(`/segments/${segmentId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: KEYS.segment(vars.segmentId) });
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.segments(projectKey) });
    },
  });
}

export function useDeleteSegment(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ segmentId }) =>
      apiFetch(`/segments/${segmentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.segments(projectKey) });
    },
  });
}

export function useScheduleRollout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch('/scheduled-rollouts', {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['scheduled-rollouts'] });
    },
  });
}

export function useApprovePendingChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) =>
      apiFetch(`/pending-changes/${id}/approve`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pending-changes'] }),
  });
}

export function useRejectPendingChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }) =>
      apiFetch(`/pending-changes/${id}/reject`, {
        method: 'POST',
        body: { reason },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pending-changes'] }),
  });
}

// ===== experimentation =====

const EXP_KEYS = {
  groups: (projectKey) => ['experiment-groups', projectKey],
  group: (id) => ['experiment-group', id],
  flagStats: (flagId, envId, event, range) => [
    'flag-stats',
    flagId,
    envId,
    event,
    range,
  ],
};

export function useExperimentGroups(projectKey) {
  return useQuery({
    queryKey: EXP_KEYS.groups(projectKey),
    queryFn: () => apiFetch(`/projects/${projectKey}/experiment-groups`),
    enabled: Boolean(projectKey),
  });
}

export function useExperimentGroup(id) {
  return useQuery({
    queryKey: EXP_KEYS.group(id),
    queryFn: () => apiFetch(`/experiment-groups/${id}`),
    enabled: Boolean(id),
  });
}

export function useCreateExperimentGroup(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch(`/projects/${projectKey}/experiment-groups`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: EXP_KEYS.groups(projectKey) });
    },
  });
}

export function usePatchExperimentGroup(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) =>
      apiFetch(`/experiment-groups/${id}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: EXP_KEYS.group(vars.id) });
      if (projectKey) qc.invalidateQueries({ queryKey: EXP_KEYS.groups(projectKey) });
    },
  });
}

export function useDeleteExperimentGroup(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) =>
      apiFetch(`/experiment-groups/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: EXP_KEYS.groups(projectKey) });
    },
  });
}

export function useBindExperimentFlag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ groupId, ...body }) =>
      apiFetch(`/experiment-groups/${groupId}/flags`, {
        method: 'POST',
        body,
      }),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: EXP_KEYS.group(vars.groupId) });
    },
  });
}

export function useUnbindExperimentFlag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ groupId, flagId }) =>
      apiFetch(`/experiment-groups/${groupId}/flags/${flagId}`, { method: 'DELETE' }),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: EXP_KEYS.group(vars.groupId) });
    },
  });
}

export function useFlagStats(flagId, envId, conversionEvent, range = '7d') {
  const search = new URLSearchParams({
    env_id: envId || '',
    conversion_event: conversionEvent || '',
    range,
  });
  return useQuery({
    queryKey: EXP_KEYS.flagStats(flagId, envId, conversionEvent, range),
    queryFn: () => apiFetch(`/flags/${flagId}/stats?${search.toString()}`),
    enabled: Boolean(flagId && envId && conversionEvent),
  });
}

export function useCreateAutoGraduate() {
  return useMutation({
    mutationFn: ({ flagId, ...body }) =>
      apiFetch(`/flags/${flagId}/rollouts/auto-graduate`, {
        method: 'POST',
        body,
      }),
  });
}
