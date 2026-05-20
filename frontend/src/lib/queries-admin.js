import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { apiFetch } from './api';

const KEYS = {
  environments: (projectKey) => ['admin', 'environments', projectKey],
  apiKeys: (projectKey) => ['admin', 'api-keys', projectKey],
  audit: (filters) => ['admin', 'audit', filters],
  users: () => ['admin', 'users'],
  webhooks: (projectKey) => ['admin', 'webhooks', projectKey ?? 'all'],
  webhookDeliveries: (webhookId) => ['admin', 'webhook-deliveries', webhookId],
  roles: () => ['admin', 'roles'],
  role: (id) => ['admin', 'roles', id],
  userRoles: (userId) => ['admin', 'user-roles', userId],
};

// ---------- Environments ----------

export function useEnvironments(projectKey) {
  return useQuery({
    queryKey: KEYS.environments(projectKey),
    queryFn: () => apiFetch(`/projects/${projectKey}/environments`),
    enabled: Boolean(projectKey),
  });
}

export function useCreateEnvironment(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch(`/projects/${projectKey}/environments`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.environments(projectKey) });
    },
  });
}

export function useUpdateEnvironment(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) =>
      apiFetch(`/environments/${id}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.environments(projectKey) });
    },
  });
}

export function useDeleteEnvironment(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => apiFetch(`/environments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.environments(projectKey) });
    },
  });
}

// ---------- API keys ----------

export function useApiKeys(projectKey) {
  return useQuery({
    queryKey: KEYS.apiKeys(projectKey),
    queryFn: () => apiFetch(`/projects/${projectKey}/api-keys`),
    enabled: Boolean(projectKey),
  });
}

export function useCreateApiKey(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch(`/projects/${projectKey}/api-keys`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.apiKeys(projectKey) });
    },
  });
}

export function useRotateApiKey(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => apiFetch(`/api-keys/${id}/rotate`, { method: 'POST' }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.apiKeys(projectKey) });
    },
  });
}

export function useUpdateApiKey(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) =>
      apiFetch(`/api-keys/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.apiKeys(projectKey) });
    },
  });
}

export function useDeleteApiKey(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => apiFetch(`/api-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      if (projectKey) qc.invalidateQueries({ queryKey: KEYS.apiKeys(projectKey) });
    },
  });
}

// ---------- Audit log ----------

function buildAuditQuery(filters = {}, cursor = null) {
  const search = new URLSearchParams();
  if (filters.project_id) search.set('project_id', filters.project_id);
  if (filters.environment_id) search.set('environment_id', filters.environment_id);
  if (filters.actor_user_id) search.set('actor_user_id', filters.actor_user_id);
  if (filters.action) search.set('action', filters.action);
  if (filters.resource_type) search.set('resource_type', filters.resource_type);
  if (filters.from) search.set('from', filters.from);
  if (filters.to) search.set('to', filters.to);
  if (filters.limit) search.set('limit', String(filters.limit));
  if (cursor) search.set('cursor', cursor);
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function useAuditLog(filters = {}) {
  return useInfiniteQuery({
    queryKey: KEYS.audit(filters),
    queryFn: ({ pageParam = null }) =>
      apiFetch(`/audit${buildAuditQuery(filters, pageParam)}`),
    initialPageParam: null,
    getNextPageParam: (last) => last?.next_cursor ?? null,
  });
}

// ---------- Users (admin) ----------

export function useUsers() {
  return useQuery({
    queryKey: KEYS.users(),
    queryFn: () => apiFetch('/users'),
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => apiFetch('/users', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.users() }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) =>
      apiFetch(`/users/${id}`, { method: 'PATCH', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.users() }),
  });
}

export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => apiFetch(`/users/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.users() }),
  });
}

export function useResetUserPassword() {
  // POSTs a password reset, expects { initial_password } back.
  return useMutation({
    mutationFn: ({ id }) =>
      apiFetch(`/users/${id}/reset-password`, { method: 'POST' }),
  });
}

// ---------- Roles (RBAC) ----------

export function useRoles() {
  return useQuery({
    queryKey: KEYS.roles(),
    queryFn: () => apiFetch('/roles'),
  });
}

export function useRole(id) {
  return useQuery({
    queryKey: KEYS.role(id),
    queryFn: () => apiFetch(`/roles/${id}`),
    enabled: Boolean(id),
  });
}

export function useCreateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => apiFetch('/roles', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.roles() }),
  });
}

export function useUpdateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) =>
      apiFetch(`/roles/${id}`, { method: 'PATCH', body }),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: KEYS.roles() });
      if (variables?.id) qc.invalidateQueries({ queryKey: KEYS.role(variables.id) });
    },
  });
}

export function useDeleteRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => apiFetch(`/roles/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.roles() }),
  });
}

// ---------- User-role membership ----------

export function useUserRoles(userId) {
  return useQuery({
    queryKey: KEYS.userRoles(userId),
    queryFn: () => apiFetch(`/users/${userId}/roles`),
    enabled: Boolean(userId),
  });
}

export function useAssignRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, roleId }) =>
      apiFetch(`/users/${userId}/roles`, {
        method: 'POST',
        body: { roleId },
      }),
    onSuccess: (_data, variables) => {
      if (variables?.userId)
        qc.invalidateQueries({ queryKey: KEYS.userRoles(variables.userId) });
      qc.invalidateQueries({ queryKey: KEYS.users() });
    },
  });
}

export function useUnassignRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, roleId }) =>
      apiFetch(`/users/${userId}/roles/${roleId}`, { method: 'DELETE' }),
    onSuccess: (_data, variables) => {
      if (variables?.userId)
        qc.invalidateQueries({ queryKey: KEYS.userRoles(variables.userId) });
      qc.invalidateQueries({ queryKey: KEYS.users() });
    },
  });
}

// ---------- User activation ----------

export function useDeactivateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) =>
      apiFetch(`/users/${id}/deactivate`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.users() }),
  });
}

export function useActivateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) =>
      apiFetch(`/users/${id}/activate`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.users() }),
  });
}

// ---------- RBAC vocabulary (for permission-matrix and scope picker) ----------

export const RBAC_RESOURCES = [
  'flag',
  'segment',
  'environment',
  'project',
  'webhook',
  'api_key',
  'user',
  'role',
  'audit',
  'pending_change',
  'scheduled_rollout',
];

export const RBAC_ACTIONS = ['read', 'create', 'update', 'delete'];

// `approve` is meaningful only on `pending_change` per RBAC_SPEC.md.
export const RBAC_EXTRA_ACTIONS = {
  pending_change: ['approve'],
};

// ---------- Webhooks ----------

export function useWebhooks(projectKey) {
  return useQuery({
    queryKey: KEYS.webhooks(projectKey),
    queryFn: () => apiFetch(`/projects/${projectKey}/webhooks`),
    enabled: Boolean(projectKey),
  });
}

export function useCreateWebhook(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch(`/projects/${projectKey}/webhooks`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.webhooks(projectKey) }),
  });
}

export function useUpdateWebhook(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) =>
      apiFetch(`/webhooks/${id}`, { method: 'PATCH', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.webhooks(projectKey) }),
  });
}

export function useDeleteWebhook(projectKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => apiFetch(`/webhooks/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEYS.webhooks(projectKey) }),
  });
}

export function useTestWebhook() {
  return useMutation({
    mutationFn: ({ id }) => apiFetch(`/webhooks/${id}/test`, { method: 'POST' }),
  });
}

export function useWebhookDeliveries(webhookId) {
  return useQuery({
    queryKey: KEYS.webhookDeliveries(webhookId),
    queryFn: () => apiFetch(`/webhooks/${webhookId}/deliveries`),
    enabled: Boolean(webhookId),
  });
}

// ---------- Webhook MVP event list (per DECISIONS.md) ----------

export const WEBHOOK_EVENTS = [
  'flag.toggled',
  'flag.targeting_updated',
  'flag.created',
  'flag.deleted',
  'scheduled_rollout.fired',
  'pending_change.requested',
  'pending_change.approved',
  'pending_change.rejected',
];

// ---------- Pending changes (global inbox) ----------

const PENDING_CHANGES_KEY = 'admin-pending-changes';

function buildPendingChangesQuery(filters = {}) {
  const search = new URLSearchParams();
  if (filters.status && filters.status !== 'all') {
    search.set('status', filters.status);
  }
  if (filters.environment_id) search.set('environment_id', filters.environment_id);
  if (filters.project_id) search.set('project_id', filters.project_id);
  if (filters.limit) search.set('limit', String(filters.limit));
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function usePendingChanges(filters = {}) {
  return useQuery({
    queryKey: [PENDING_CHANGES_KEY, filters],
    queryFn: () => apiFetch(`/pending-changes${buildPendingChangesQuery(filters)}`),
  });
}

export function useApprovePendingChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) =>
      apiFetch(`/pending-changes/${id}/approve`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [PENDING_CHANGES_KEY] });
      qc.invalidateQueries({ queryKey: ['pending-changes'] });
    },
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
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [PENDING_CHANGES_KEY] });
      qc.invalidateQueries({ queryKey: ['pending-changes'] });
    },
  });
}
