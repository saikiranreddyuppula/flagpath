import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Flag, Users, Layers, FolderKanban, Search } from 'lucide-react';

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { apiFetch } from '@/lib/api';
import { useRecentsStore } from '@/store/recents';
import { useProjectStore } from '@/store/project';

const TYPE_ICON = {
  flag: Flag,
  segment: Users,
  environment: Layers,
  project: FolderKanban,
  page: Search,
};

function ResultRow({ item, onSelect }) {
  const Icon = TYPE_ICON[item.type] || Search;
  return (
    <CommandItem
      value={`${item.type}:${item.title}:${item.subtitle || ''}:${item.href}`}
      onSelect={() => onSelect(item)}
    >
      <Icon className="mr-2 h-4 w-4 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{item.title}</span>
        {item.subtitle && (
          <span className="truncate font-mono text-xs text-muted-foreground">
            {item.subtitle}
          </span>
        )}
      </div>
      {item.badge && (
        <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          {item.badge}
        </span>
      )}
    </CommandItem>
  );
}

/**
 * Global ⌘K command palette. Searches flags, segments and environments
 * within the current project (resolved from the URL or the persisted
 * project store), navigating to the matching detail page on select.
 *
 * Empty input shows the user's last-5 visited resources.
 */
export default function CommandPalette({ open, onOpenChange }) {
  const navigate = useNavigate();
  const params = useParams();
  const storeProjectKey = useProjectStore((s) => s.currentProjectKey);
  const projectKey = params.projectKey || storeProjectKey;
  const recents = useRecentsStore((s) => s.items);
  const pushVisit = useRecentsStore((s) => s.pushVisit);

  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [results, setResults] = useState({ flags: [], segments: [], environments: [] });
  const [loading, setLoading] = useState(false);
  const reqId = useRef(0);

  // Reset query on open/close so users always start fresh.
  useEffect(() => {
    if (!open) {
      setQuery('');
      setDebounced('');
      setResults({ flags: [], segments: [], environments: [] });
    }
  }, [open]);

  // Debounce ~120ms.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 120);
    return () => clearTimeout(t);
  }, [query]);

  // Fetch results.
  useEffect(() => {
    if (!open || !projectKey) return;
    const q = debounced;

    // Empty query — clear results, recents will render via the other branch.
    if (!q) {
      setResults({ flags: [], segments: [], environments: [] });
      setLoading(false);
      return;
    }

    const myReq = ++reqId.current;
    setLoading(true);
    const qs = new URLSearchParams({ search: q, limit: '8' }).toString();
    const segQs = new URLSearchParams({ search: q, limit: '5' }).toString();

    Promise.allSettled([
      apiFetch(`/projects/${projectKey}/flags?${qs}`),
      apiFetch(`/projects/${projectKey}/segments?${segQs}`),
      apiFetch(`/projects/${projectKey}/environments`),
    ]).then(([flagsR, segR, envR]) => {
      if (myReq !== reqId.current) return;

      const flags = (flagsR.status === 'fulfilled' ? flagsR.value?.items || [] : []).slice(0, 8);
      const segs = (segR.status === 'fulfilled' ? segR.value?.items || [] : [])
        .filter((s) => {
          const needle = q.toLowerCase();
          return (
            s.key?.toLowerCase().includes(needle) ||
            (s.name || '').toLowerCase().includes(needle) ||
            (s.description || '').toLowerCase().includes(needle)
          );
        })
        .slice(0, 5);
      const envs = (envR.status === 'fulfilled' ? envR.value?.items || [] : [])
        .filter((e) => {
          const needle = q.toLowerCase();
          return (
            e.key?.toLowerCase().includes(needle) ||
            (e.name || '').toLowerCase().includes(needle)
          );
        })
        .slice(0, 5);

      setResults({ flags, segments: segs, environments: envs });
      setLoading(false);
    });
  }, [open, projectKey, debounced]);

  const flagItems = useMemo(
    () =>
      results.flags.map((f) => ({
        key: `flag:${projectKey}:${f.key}`,
        type: 'flag',
        title: f.name || f.key,
        subtitle: f.key,
        badge: f.kind,
        href: `/projects/${projectKey}/flags/${f.key}`,
      })),
    [results.flags, projectKey],
  );

  const segmentItems = useMemo(
    () =>
      results.segments.map((s) => ({
        key: `segment:${projectKey}:${s.key}`,
        type: 'segment',
        title: s.name || s.key,
        subtitle: s.key,
        href: `/projects/${projectKey}/segments/${s.key}`,
      })),
    [results.segments, projectKey],
  );

  const envItems = useMemo(
    () =>
      results.environments.map((e) => ({
        key: `environment:${projectKey}:${e.key}`,
        type: 'environment',
        title: e.name || e.key,
        subtitle: e.key,
        href: `/projects/${projectKey}/environments#${e.key}`,
      })),
    [results.environments, projectKey],
  );

  const handleSelect = (item) => {
    pushVisit({
      key: item.key,
      type: item.type,
      title: item.title,
      subtitle: item.subtitle,
      href: item.href,
      projectKey,
    });
    onOpenChange(false);
    navigate(item.href);
  };

  const hasQuery = debounced.length > 0;
  const hasResults =
    flagItems.length > 0 || segmentItems.length > 0 || envItems.length > 0;

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      {/* shouldFilter=false because we run our own server-side search. */}
      <CommandInput
        placeholder="Search flags, segments, environments…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList shouldFilter={false}>
        {!hasQuery && recents.length === 0 && (
          <div className="py-10 px-4 text-center text-sm text-muted-foreground">
            <Search className="h-6 w-6 mx-auto mb-2 opacity-60" />
            Search by name, key, or description across this project.
          </div>
        )}

        {!hasQuery && recents.length > 0 && (
          <CommandGroup heading="Recent">
            {recents.map((r) => (
              <ResultRow key={r.key} item={r} onSelect={handleSelect} />
            ))}
          </CommandGroup>
        )}

        {hasQuery && !loading && !hasResults && (
          <CommandEmpty>
            <div className="py-2">
              <div>No results for &quot;{debounced}&quot;.</div>
              <div className="text-xs text-muted-foreground mt-1">
                Search by name, key, or description across this project.
              </div>
            </div>
          </CommandEmpty>
        )}

        {hasQuery && loading && !hasResults && (
          <div className="py-6 text-center text-sm text-muted-foreground">Searching…</div>
        )}

        {hasQuery && flagItems.length > 0 && (
          <CommandGroup heading="Flags">
            {flagItems.map((item) => (
              <ResultRow key={item.key} item={item} onSelect={handleSelect} />
            ))}
          </CommandGroup>
        )}

        {hasQuery && segmentItems.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Segments">
              {segmentItems.map((item) => (
                <ResultRow key={item.key} item={item} onSelect={handleSelect} />
              ))}
            </CommandGroup>
          </>
        )}

        {hasQuery && envItems.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Environments">
              {envItems.map((item) => (
                <ResultRow key={item.key} item={item} onSelect={handleSelect} />
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
