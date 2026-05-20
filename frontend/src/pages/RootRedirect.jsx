import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useProjectStore } from '@/store/project';

export default function RootRedirect() {
  const navigate = useNavigate();
  const lastKey = useProjectStore((s) => s.currentProjectKey);
  const projectsQ = useQuery({ queryKey: ['projects'], queryFn: () => apiFetch('/projects') });

  useEffect(() => {
    if (!projectsQ.data) return;
    const items = projectsQ.data.items || [];
    if (items.length === 0) {
      navigate('/projects/new', { replace: true });
      return;
    }
    const fallback = items.find((p) => p.key === lastKey)?.key || items[0].key;
    navigate(`/projects/${fallback}/flags`, { replace: true });
  }, [projectsQ.data, lastKey, navigate]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="w-full max-w-md space-y-2">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  );
}
