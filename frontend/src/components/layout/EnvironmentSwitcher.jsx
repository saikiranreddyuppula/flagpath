import { useQuery } from '@tanstack/react-query';
import { useState, useMemo, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { apiFetch } from '@/lib/api';

export default function EnvironmentSwitcher() {
  const { projectKey } = useParams();
  const [selected, setSelected] = useState(() => localStorage.getItem('flagstone-env') || 'prod');

  const projectsQ = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch('/projects'),
    staleTime: 60_000,
  });

  const project = useMemo(
    () => projectsQ.data?.items?.find((p) => p.key === projectKey),
    [projectsQ.data, projectKey],
  );

  const envsQ = useQuery({
    queryKey: ['environments', project?.id],
    queryFn: () => apiFetch(`/projects/${project.id}/environments`),
    enabled: !!project?.id,
    staleTime: 60_000,
  });

  const envs = envsQ.data?.items || [];

  useEffect(() => {
    if (envs.length && !envs.find((e) => e.key === selected)) {
      setSelected(envs[0].key);
    }
  }, [envs, selected]);

  function handleChange(v) {
    setSelected(v);
    localStorage.setItem('flagstone-env', v);
  }

  if (!projectKey) return null;

  const current = envs.find((e) => e.key === selected) || envs[0];

  return (
    <Select value={selected} onValueChange={handleChange}>
      <SelectTrigger className="w-44 rounded-full">
        <SelectValue placeholder="Environment">
          <span className="flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: current?.color || 'hsl(var(--muted))' }}
            />
            <span className="truncate">{current?.name || current?.key || 'Environment'}</span>
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {envs.map((e) => (
          <SelectItem key={e.id} value={e.key}>
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: e.color }} />
              <span>{e.name}</span>
              <span className="ml-2 font-mono text-xs text-muted-foreground">{e.key}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
