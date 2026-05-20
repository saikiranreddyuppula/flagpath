import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Archive, AlertTriangle, Inbox, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ErrorMessage } from '@/components/ErrorMessage';
import { apiFetch } from '@/lib/api';
import { useArchiveFlag } from '@/lib/queries';

dayjs.extend(relativeTime);

function relativeOrNever(s) {
  if (!s) return 'never';
  const d = dayjs(s);
  if (!d.isValid()) return 'never';
  return d.fromNow();
}

export default function StaleFlags() {
  const { projectKey } = useParams();
  const archive = useArchiveFlag(projectKey);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['governance', 'stale-flags', projectKey],
    queryFn: () => apiFetch(`/projects/${projectKey}/stale-flags`),
    enabled: Boolean(projectKey),
  });

  const items = useMemo(() => data?.items || [], [data]);

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            Stale flags
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Flags that have not been evaluated or modified in the configured threshold window.
            Detected hourly by the governance task.
          </p>
        </div>
      </header>

      {isError && <ErrorMessage error={error} ctx={{ resource: 'stale flags' }} />}

      <Card className="p-0 overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-center">
            <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
            <h2 className="text-lg font-medium">No stale flags</h2>
            <p className="text-sm text-muted-foreground">
              Every active flag has been evaluated or modified recently.
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Flag</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Last evaluated</TableHead>
                <TableHead>Stale since</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((flag) => (
                <TableRow key={flag.id}>
                  <TableCell>
                    <div className="flex flex-col">
                      <Link
                        to={`/projects/${projectKey}/flags/${flag.key}`}
                        className="font-medium hover:underline inline-flex items-center gap-1"
                      >
                        {flag.name}
                        <ExternalLink className="h-3 w-3 text-muted-foreground" />
                      </Link>
                      <code className="font-mono text-xs text-muted-foreground">{flag.key}</code>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {flag.kind}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {relativeOrNever(flag.last_evaluated_at)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {flag.stale_since || '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={archive.isPending}
                      onClick={() =>
                        archive.mutate(
                          { flagId: flag.id, archived: true },
                          {
                            onSuccess: () => {
                              toast.success(`${flag.key} archived.`);
                              refetch();
                            },
                            onError: (err) => {
                              toast.error(err?.message || 'Could not archive flag.');
                            },
                          },
                        )
                      }
                    >
                      <Archive className="h-3.5 w-3.5 mr-1" />
                      Archive
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
