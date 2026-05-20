import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Match a permission string of the form `<resource>:<action>` against a list
 * of granted permissions. `*` is a wildcard on either side, e.g. `*:*`,
 * `flag:*`, or `*:read`.
 */
export function permissionMatches(granted, resource, action) {
  if (!granted || !Array.isArray(granted)) return false;
  for (const p of granted) {
    if (typeof p !== 'string') continue;
    const [r, a] = p.split(':');
    if (!r || !a) continue;
    if ((r === '*' || r === resource) && (a === '*' || a === action)) return true;
  }
  return false;
}

export const useAuthStore = create(
  persist(
    (set, get) => ({
      token: null,
      // user shape extended for RBAC:
      //   { id, email, role (legacy), name, theme,
      //     roles: [{id,key,name}], permissions: [string] }
      user: null,
      setAuth: (token, user) => set({ token, user: normalizeUser(user) }),
      setUser: (user) => set({ user: normalizeUser(user) }),
      clearAuth: () => set({ token: null, user: null }),
      isAuthenticated: () => !!get().token,
      hasPermission: (resource, action) => {
        const u = get().user;
        if (!u) return false;
        return permissionMatches(u.permissions, resource, action);
      },
    }),
    {
      name: 'flagstone-auth',
      partialize: (s) => ({ token: s.token, user: s.user }),
    },
  ),
);

function normalizeUser(u) {
  if (!u) return u;
  return {
    ...u,
    roles: Array.isArray(u.roles) ? u.roles : [],
    permissions: Array.isArray(u.permissions) ? u.permissions : [],
  };
}

/**
 * Hook-friendly permission check. Re-renders the consuming component when the
 * user's permissions change.
 *
 *   const canCreateFlag = usePermission('flag', 'create');
 */
export function usePermission(resource, action) {
  return useAuthStore((s) =>
    permissionMatches(s.user?.permissions, resource, action),
  );
}
