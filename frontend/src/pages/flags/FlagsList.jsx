import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { toast } from 'sonner';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {
  Plus,
  Search,
  Inbox,
  MoreHorizontal,
  Archive,
  Copy,
  ExternalLink,
} from 'lucide-react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ErrorMessage } from '@/components/ErrorMessage';

import {
  useFlags,
  useEnvironments,
  useToggleFlag,
  useArchiveFlag,
} from '@/lib/queries';
import { toastError } from '@/lib/toast-error';
import CreateFlagDialog from './CreateFlagDialog';
import { cn } from '@/lib/utils';

dayjs.extend(relativeTime);

const KIND_OPTIONS = [
  { value: 'all', label: 'All types' },
  { value: 'bool', label: 'Boolean' },
  { value: 'string', label: 'String' },
  { value: 'number', label: 'Number' },
  { value: 'json', label: 'JSON' },
];

function EnvSwitches({ flag, environments, toggle }) {
  return (
    <div className="flex items-center gap-3">
      {(environments || []).map((env) => {
        const stateForEnv = flag.states?.[env.key];
        const enabled = Boolean(stateForEnv?.enabled);
        return (
          <TooltipProvider key={env.id}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full inline-block"
                    style={{ background: env.color || '#94a3b8' }}
                  />
                  <Switch
                    checked={enabled}
                    onCheckedChange={(checked) =>
                      toggle.mutate(
                        {
                          flagId: flag.id,
                          environmentId: env.id,
                          enabled: checked,
                        },
                        {
                          onSuccess: () => {
                            toast.success(
                              `${flag.key} turned ${checked ? 'on' : 'off'} in ${env.key}.`,
                            );
                          },
                          onError: (e) => toastError(e, { resource: 'flag', action: 'toggle this flag' }),
                        },
                      )
                    }
                  />
                </div>
              </TooltipTrigger>
              <TooltipContent>
                <span className="font-mono">{env.key}</span>: {enabled ? 'on' : 'off'}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        );
      })}
    </div>
  );
}

export default function FlagsList() {
  const { projectKey } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);

  const search = searchParams.get('q') || '';
  const kind = searchParams.get('type') || 'all';
  const tagFilter = searchParams.get('tag') || '';
  const archived = searchParams.get('archived') === 'true';

  const setParam = (k, v) => {
    const next = new URLSearchParams(searchParams);
    if (!v || v === 'all') next.delete(k);
    else next.set(k, v);
    setSearchParams(next, { replace: true });
  };

  const { data: flagsData, isLoading, error } = useFlags(projectKey, { archived });
  const { data: envData } = useEnvironments(projectKey);
  const toggle = useToggleFlag(projectKey);
  const archiveFlag = useArchiveFlag(projectKey);

  const allTags = useMemo(() => {
    const set = new Set();
    (flagsData?.items || []).forEach((f) => (f.tags || []).forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [flagsData]);

  const flags = useMemo(() => {
    const items = flagsData?.items || [];
    return items.filter((f) => {
      if (kind !== 'all' && f.kind !== kind) return false;
      if (search && !`${f.key} ${f.name}`.toLowerCase().includes(search.toLowerCase())) {
        return false;
      }
      if (tagFilter && !(f.tags || []).includes(tagFilter)) return false;
      return true;
    });
  }, [flagsData, kind, search, tagFilter]);

  const environments = useMemo(() => envData?.items || [], [envData]);

  const columns = useMemo(
    () => [
      {
        id: 'name',
        header: 'Name',
        cell: ({ row }) => {
          const f = row.original;
          return (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex flex-col gap-0.5 max-w-xs">
                    <span className="font-medium truncate">{f.name}</span>
                    <span className="text-xs text-muted-foreground font-mono truncate">
                      {f.key}
                    </span>
                  </div>
                </TooltipTrigger>
                {f.description && (
                  <TooltipContent className="max-w-sm">{f.description}</TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          );
        },
      },
      {
        id: 'kind',
        header: 'Type',
        cell: ({ row }) => (
          <Badge variant="outline" className="font-mono">
            {row.original.kind}
          </Badge>
        ),
      },
      {
        id: 'tags',
        header: 'Tags',
        cell: ({ row }) => {
          const tags = row.original.tags || [];
          const visible = tags.slice(0, 3);
          const overflow = tags.length - visible.length;
          return (
            <div className="flex gap-1 flex-wrap">
              {visible.map((t) => (
                <Badge key={t} variant="secondary" className="text-xs">
                  {t}
                </Badge>
              ))}
              {overflow > 0 && (
                <Badge variant="outline" className="text-xs">
                  +{overflow}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: 'envs',
        header: 'Environments',
        cell: ({ row }) => (
          <EnvSwitches
            flag={row.original}
            environments={environments}
            toggle={toggle}
          />
        ),
      },
      {
        id: 'updated',
        header: 'Last updated',
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {row.original.updated_at ? dayjs(row.original.updated_at).fromNow() : '—'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const f = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Row actions"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/projects/${projectKey}/flags/${f.key}`);
                  }}
                >
                  <ExternalLink className="h-4 w-4 mr-2" /> Open
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    navigator.clipboard.writeText(f.key).then(() => toast.success('Copied.'));
                  }}
                >
                  <Copy className="h-4 w-4 mr-2" /> Copy key
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    archiveFlag.mutate(
                      { flagId: f.id, archived: !f.archived },
                      {
                        onSuccess: () =>
                          toast.success(
                            `${f.key} ${f.archived ? 'unarchived' : 'archived'}.`,
                          ),
                      },
                    );
                  }}
                >
                  <Archive className="h-4 w-4 mr-2" />
                  {f.archived ? 'Unarchive' : 'Archive'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [environments, toggle, archiveFlag, navigate, projectKey],
  );

  const table = useReactTable({
    data: flags,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const empty = !isLoading && (flagsData?.items || []).length === 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between sticky top-0 bg-background py-4 z-10">
        <div>
          <h1 className="text-2xl font-semibold">Flags</h1>
          <p className="text-sm text-muted-foreground font-mono">{projectKey}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 mr-1" /> New flag
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="Search flags…"
            className="pl-8"
          />
        </div>
        <Select value={kind} onValueChange={(v) => setParam('type', v)}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {KIND_OPTIONS.map((k) => (
              <SelectItem key={k.value} value={k.value}>
                {k.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={tagFilter || 'all'} onValueChange={(v) => setParam('tag', v)}>
          <SelectTrigger className="w-36">
            <SelectValue placeholder="All tags" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tags</SelectItem>
            {allTags.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={archived}
            onCheckedChange={(v) => setParam('archived', v ? 'true' : '')}
          />
          Show archived
        </label>
        {(search || kind !== 'all' || tagFilter || archived) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSearchParams({}, { replace: true })}
          >
            Clear
          </Button>
        )}
      </div>

      {error && <ErrorMessage error={error} ctx={{ resource: 'flag' }} />}

      {empty ? (
        <Card className="p-10 flex flex-col items-center text-center bg-blue-50/50 dark:bg-blue-950/20 border-blue-100 dark:border-blue-900">
          <Inbox className="h-12 w-12 text-muted-foreground mb-4" />
          <h2 className="text-lg font-semibold">No flags yet</h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            Flags let you ship features behind a switch. Create your first flag to get started.
          </p>
          <Button className="mt-4" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> New flag
          </Button>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((hg) => (
                <TableRow key={hg.id}>
                  {hg.headers.map((h) => (
                    <TableHead key={h.id}>
                      {flexRender(h.column.columnDef.header, h.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {isLoading
                ? Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={`s-${i}`}>
                      {columns.map((_, j) => (
                        <TableCell key={j}>
                          <Skeleton className="h-5 w-full" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : table.getRowModel().rows.map((row) => (
                    <TableRow
                      key={row.id}
                      className={cn(
                        'cursor-pointer h-12',
                        row.original.archived && 'text-muted-foreground',
                      )}
                      onClick={() =>
                        navigate(`/projects/${projectKey}/flags/${row.original.key}`)
                      }
                    >
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id} onClick={(e) => e.stopPropagation()}>
                          {cell.column.id === 'name' ? (
                            <Link
                              to={`/projects/${projectKey}/flags/${row.original.key}`}
                              className="block"
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </Link>
                          ) : (
                            flexRender(cell.column.columnDef.cell, cell.getContext())
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
              {!isLoading && table.getRowModel().rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={columns.length} className="text-center py-8">
                    <p className="text-sm text-muted-foreground">
                      No flags match these filters.{' '}
                      <button
                        className="text-primary underline"
                        onClick={() => setSearchParams({}, { replace: true })}
                      >
                        Clear filters
                      </button>
                    </p>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      <CreateFlagDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectKey={projectKey}
      />
    </div>
  );
}
