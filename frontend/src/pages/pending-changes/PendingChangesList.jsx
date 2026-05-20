import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Inbox,
  Check,
  X,
  Loader2,
  FolderKanban,
  Filter,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

import { useAuthStore } from '@/store/auth';
import {
  usePendingChanges,
  useApprovePendingChange,
} from '@/lib/queries-admin';
import { toastError } from '@/lib/toast-error';
import { ErrorMessage } from '@/components/ErrorMessage';
import { formatRelative, formatDate } from '@/lib/utils';
import RejectModal from './RejectModal';
import DiffDrawer from './DiffDrawer';

const STATUS_TABS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

function statusVariant(status) {
  switch (status) {
    case 'approved':
      return 'default';
    case 'rejected':
      return 'destructive';
    case 'pending':
    default:
      return 'secondary';
  }
}

function flagDisplay(change) {
  return change.flag_key || change.flag_id || '—';
}

function flagLink(change, projectsByKey) {
  if (!change.flag_key) return null;
  const projectKey = change.project_key || projectFromId(change.project_id, projectsByKey);
  if (!projectKey) return null;
  return `/projects/${projectKey}/flags/${change.flag_key}`;
}

function projectFromId(projectId, projectsById) {
  if (!projectId || !projectsById) return null;
  return projectsById[projectId]?.key || null;
}

export default function PendingChangesList() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'admin';
  const myUserId = user?.id;

  const [status, setStatus] = useState('pending');
  const [projectId, setProjectId] = useState('all');
  const [drawerChange, setDrawerChange] = useState(null);
  const [rejectChange, setRejectChange] = useState(null);

  const projectsQ = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch('/projects'),
    staleTime: 60_000,
  });
  const projects = projectsQ.data?.items || [];
  const projectsById = useMemo(() => {
    const m = {};
    for (const p of projects) m[p.id] = p;
    return m;
  }, [projects]);

  const filters = useMemo(
    () => ({
      status,
      ...(projectId !== 'all' ? { project_id: projectId } : {}),
      limit: 100,
    }),
    [status, projectId],
  );

  const pendingQ = usePendingChanges(filters);
  const approve = useApprovePendingChange();

  const items = pendingQ.data?.items || [];

  function canActOn(change) {
    if (change.status !== 'pending') return false;
    if (!isAdmin) return false;
    if (myUserId && change.requested_by_user_id === myUserId) return false;
    return true;
  }

  function disabledReason(change) {
    if (change.status !== 'pending') return 'Already reviewed.';
    if (!isAdmin) return 'Only admins can approve or reject.';
    if (myUserId && change.requested_by_user_id === myUserId) {
      return 'You cannot approve your own request.';
    }
    return '';
  }

  async function handleApprove(change) {
    try {
      await approve.mutateAsync({ id: change.id });
      toast.success('Approved — changes are live.');
    } catch (err) {
      toastError(err, { resource: 'pending change', action: 'approve this change' });
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Clock className="h-5 w-5 text-muted-foreground" />
          Pending changes
        </h1>
      </header>

      <Card className="p-3 flex flex-wrap items-center gap-3">
        <Tabs value={status} onValueChange={setStatus}>
          <TabsList>
            {STATUS_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-2 ml-auto">
          <Filter className="h-4 w-4 text-muted-foreground" />
          <Select value={projectId} onValueChange={setProjectId}>
            <SelectTrigger className="w-56">
              <SelectValue placeholder="All projects" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All projects</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  <span className="flex items-center gap-2">
                    <FolderKanban className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="truncate">{p.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {p.key}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {pendingQ.isError ? (
        <ErrorMessage error={pendingQ.error} ctx={{ resource: 'pending change' }} />
      ) : (
        <Card className="p-0">
          {pendingQ.isLoading ? (
            <div className="p-6 space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="p-12 flex flex-col items-center justify-center text-center">
              <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
              <h2 className="text-lg font-medium">No pending changes</h2>
              <p className="text-sm text-muted-foreground max-w-sm">
                {status === 'pending'
                  ? 'No pending changes — every flag toggle is auto-applied.'
                  : `No ${status === 'all' ? '' : status + ' '}changes to show with these filters.`}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">Flag</TableHead>
                  <TableHead>Env</TableHead>
                  <TableHead>Requested by</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right pr-4">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((change) => {
                  const linkTo = flagLink(change, projectsById);
                  const canAct = canActOn(change);
                  const reason = disabledReason(change);
                  return (
                    <TableRow
                      key={change.id}
                      className="cursor-pointer"
                      onClick={() => setDrawerChange(change)}
                    >
                      <TableCell className="px-4 py-3 align-top">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium">
                            {linkTo ? (
                              <Link
                                to={linkTo}
                                onClick={(e) => e.stopPropagation()}
                                className="hover:underline inline-flex items-center gap-1"
                              >
                                <code className="font-mono text-sm">
                                  {flagDisplay(change)}
                                </code>
                                <ExternalLink className="h-3 w-3 text-muted-foreground" />
                              </Link>
                            ) : (
                              <code className="font-mono text-sm">
                                {flagDisplay(change)}
                              </code>
                            )}
                          </span>
                          <span className="text-xs text-muted-foreground font-mono">
                            {change.action}
                          </span>
                          {change.status !== 'pending' && (
                            <Badge
                              variant={statusVariant(change.status)}
                              className="text-[10px] mt-1 w-fit"
                            >
                              {change.status}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        {change.environment_key ? (
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                            style={
                              change.environment_color
                                ? {
                                    borderColor: change.environment_color,
                                    color: change.environment_color,
                                  }
                                : undefined
                            }
                          >
                            {change.environment_key}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        <span className="text-sm truncate max-w-[180px] inline-block">
                          {change.requested_by_email ||
                            change.requested_by_user_id ||
                            '—'}
                        </span>
                      </TableCell>
                      <TableCell className="align-top max-w-[260px]">
                        <span className="text-sm text-muted-foreground line-clamp-2">
                          {change.change_reason || (
                            <span className="italic">no reason given</span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="align-top">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="text-xs">
                              {formatRelative(change.created_at)}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            {formatDate(change.created_at)}
                          </TooltipContent>
                        </Tooltip>
                      </TableCell>
                      <TableCell
                        className="text-right pr-4 align-top"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span>
                                  <Button
                                    size="sm"
                                    variant="default"
                                    disabled={!canAct || approve.isPending}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleApprove(change);
                                    }}
                                  >
                                    {approve.isPending && approve.variables?.id === change.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <>
                                        <Check className="h-4 w-4" />
                                        <span className="ml-1">Approve</span>
                                      </>
                                    )}
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              {!canAct && reason && (
                                <TooltipContent>{reason}</TooltipContent>
                              )}
                            </Tooltip>
                          </TooltipProvider>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={!canAct}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setRejectChange(change);
                                    }}
                                  >
                                    <X className="h-4 w-4" />
                                    <span className="ml-1">Reject</span>
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              {!canAct && reason && (
                                <TooltipContent>{reason}</TooltipContent>
                              )}
                            </Tooltip>
                          </TooltipProvider>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      <DiffDrawer
        change={drawerChange}
        open={!!drawerChange}
        onOpenChange={(o) => !o && setDrawerChange(null)}
      />
      <RejectModal
        change={rejectChange}
        open={!!rejectChange}
        onOpenChange={(o) => !o && setRejectChange(null)}
      />
    </div>
  );
}
