import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const useProjectStore = create(
  persist(
    (set) => ({
      currentProjectKey: null,
      setProject: (key) => set({ currentProjectKey: key }),
    }),
    { name: 'flagstone-project' },
  ),
);
