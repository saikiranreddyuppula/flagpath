import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const MAX_ITEMS = 5;

/**
 * Tracks the user's most-recently-visited resources for the command palette
 * "empty input" state. Items are deduped by `key` (e.g. `flag:checkout-flow`)
 * and capped at 5 entries (oldest evicted).
 *
 * Each entry shape:
 *   { key, type, title, subtitle?, href, projectKey?, visitedAt }
 *
 * `key`   — unique id (`<type>:<projectKey>:<resourceKey>`).
 * `type`  — 'flag' | 'segment' | 'environment' | 'project' | 'page'.
 * `href`  — full path to navigate to on selection.
 */
export const useRecentsStore = create(
  persist(
    (set, get) => ({
      items: [],
      pushVisit: (entry) => {
        if (!entry || !entry.key || !entry.href) return;
        const next = [
          { ...entry, visitedAt: Date.now() },
          ...get().items.filter((i) => i.key !== entry.key),
        ].slice(0, MAX_ITEMS);
        set({ items: next });
      },
      clear: () => set({ items: [] }),
    }),
    {
      name: 'flagstone-recents',
      partialize: (s) => ({ items: s.items }),
    },
  ),
);
