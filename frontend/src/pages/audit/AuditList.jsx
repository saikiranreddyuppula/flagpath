import { useState, useMemo } from 'react';
import { History, Filter, ChevronDown, ChevronRight, Inbox, Loader2, X, Diff } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/dist/style.css';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import AuditDiffViewer from '@/components/AuditDiffViewer';
import { useAuditLog } from '@/lib/queries-admin';
import { ErrorMessage } from '@/components/ErrorMessage';
import { formatRelative, formatDate } from '@/lib/utils';

const RESOURCE_TYPES = [
  { value: 'all', label: 'All resources' },
  { value: 'flag', label: 'Flag' },
  { value: 'segment', label: 'Segment' },
  { value: 'environment', label: 'Environment' },
  { value: 'project', label: 'Project' },
  { value: 'api_key', label: 'API key' },
  { value: 'user', label: 'User' },
  { value: 'webhook', label: 'Webhook' },
];

function actionVerb(action) {
  // Convert e.g. "flag.toggle" -> "toggled"
  if (!action) return 'changed';
  const last = action.split('.').pop();
  const map = {
    toggle: 'toggled',
    targeting: 'updated targeting on',
    created: 'created',
    updated: 'updated',
    deleted: 'deleted',
    rotated: 'rotated',
    invited: 'invited',
    role_changed: 'changed role of',
    requested: 'requested change to',
    approved: 'approved',
    rejected: 'rejected',
    fired: 'fired',
    cancelled: 'cancelled',
    login: 'logged in',
    logout: 'logged out',
    password_changed: 'changed password',
  };
  return map[last] || last.replace(/_/g, ' ');
}

function actionVariant(action) {
  if (!action) return 'outline';
  if (action.endsWith('.created')) return 'default';
  if (action.endsWith('.deleted')) return 'destructive';
  if (action.endsWith('.toggle') || action.endsWith('.toggled')) return 'secondary';
  return 'outline';
}

function initialsFor(email) {
  if (!email) return '??';
  const at = email.indexOf('@');
  const name = at > 0 ? email.slice(0, at) : email;
  const parts = name.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function diffLines(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const before = payload.before ?? null;
  const after = payload.after ?? null;
  if (before === null && after === null) {
    return JSON.stringify(payload, null, 2);
  }
  return null;
}

function AuditEntry({ entry, onDiffOpen }) {
  const [open, setOpen] = useState(false);
  const before = entry.payload?.before;
  const after = entry.payload?.after;
  const hasDiff = before !== undefined || after !== undefined;
  return (
    <li className="border-b last:border-b-0">
      <div className="flex items-start gap-3 py-3 px-2 -mx-2 rounded-md hover:bg-muted/40">
        <button
          type="button"
          onClick={() => {
            if (hasDiff) {
              onDiffOpen?.(entry);
            } else {
              setOpen((o) => !o);
            }
          }}
          className="flex-1 flex items-start gap-3 text-left min-w-0"
        >
          <Avatar className="h-7 w-7 shrink-0">
            <AvatarFallback className="text-xs">{initialsFor(entry.actor_email)}</AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{entry.actor_email || 'system'}</span>
              <Badge variant={actionVariant(entry.action)} className="font-mono text-[10px]">
                {actionVerb(entry.action)}
              </Badge>
              {entry.resource_type && (
                <code className="font-mono text-xs text-muted-foreground">
                  {entry.resource_type}/{entry.resource_id?.slice(0, 8) || '?'}
                </code>
              )}
              <span className="text-xs text-muted-foreground ml-auto">
                {formatRelative(entry.created_at)}
              </span>
            </div>
          </div>
        </button>
        {hasDiff ? (
          <Diff className="h-4 w-4 mt-1 text-muted-foreground shrink-0" />
        ) : open ? (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="shrink-0"
            aria-label="Collapse"
          >
            <ChevronDown className="h-4 w-4 mt-1 text-muted-foreground" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0"
            aria-label="Expand"
          >
            <ChevronRight className="h-4 w-4 mt-1 text-muted-foreground" />
          </button>
        )}
      </div>
      {open && !hasDiff && (
        <div className="px-2 pb-3 text-xs">
          <div className="text-muted-foreground mb-2">
            {formatDate(entry.created_at)}
          </div>
          <pre className="rounded-md border bg-muted p-2 font-mono text-[11px] overflow-x-auto">
            {diffLines(entry.payload) || JSON.stringify(entry.payload || {}, null, 2)}
          </pre>
        </div>
      )}
    </li>
  );
}

export default function AuditList() {
  const [resourceType, setResourceType] = useState('all');
  const [actorFilter, setActorFilter] = useState('');
  const [range, setRange] = useState({ from: undefined, to: undefined });
  const [diffEntry, setDiffEntry] = useState(null);

  const filters = useMemo(
    () => ({
      ...(resourceType !== 'all' ? { resource_type: resourceType } : {}),
      ...(actorFilter ? { actor_user_id: actorFilter } : {}),
      ...(range.from ? { from: new Date(range.from).toISOString() } : {}),
      ...(range.to ? { to: new Date(range.to).toISOString() } : {}),
      limit: 50,
    }),
    [resourceType, actorFilter, range],
  );

  const { data, fetchNextPage, hasNextPage, isFetching, isFetchingNextPage, isLoading, isError, error } =
    useAuditLog(filters);

  const items = useMemo(
    () => (data?.pages ?? []).flatMap((p) => p?.items ?? []),
    [data],
  );

  function clearFilters() {
    setResourceType('all');
    setActorFilter('');
    setRange({ from: undefined, to: undefined });
  }

  const rangeLabel = range.from && range.to
    ? `${formatDate(range.from)} – ${formatDate(range.to)}`
    : range.from
      ? `From ${formatDate(range.from)}`
      : 'Date range';

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <History className="h-5 w-5" />
          Audit log
        </h1>
      </header>

      <Card className="p-3 flex flex-wrap items-center gap-2">
        <Filter className="h-4 w-4 text-muted-foreground ml-1" />
        <Select value={resourceType} onValueChange={setResourceType}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RESOURCE_TYPES.map((rt) => (
              <SelectItem key={rt.value} value={rt.value}>
                {rt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">
              {rangeLabel}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-2">
            <DayPicker
              mode="range"
              selected={range}
              onSelect={(r) => setRange(r || { from: undefined, to: undefined })}
              numberOfMonths={2}
            />
          </PopoverContent>
        </Popover>
        <Input
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          placeholder="Actor user id (ULID)"
          className="w-72 font-mono text-xs"
        />
        {(resourceType !== 'all' || actorFilter || range.from) && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X className="h-4 w-4" />
            Clear
          </Button>
        )}
      </Card>

      {isError && <ErrorMessage error={error} ctx={{ resource: 'audit log' }} />}

      {!isError && (
        <Card className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-muted" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="p-12 flex flex-col items-center justify-center text-center">
              <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
              <h2 className="text-lg font-medium">No activity yet</h2>
              <p className="text-sm text-muted-foreground">
                Changes you and your team make will show up here.
              </p>
            </div>
          ) : (
            <ul className="px-4">
              {items.map((entry) => (
                <AuditEntry key={entry.id} entry={entry} onDiffOpen={setDiffEntry} />
              ))}
            </ul>
          )}
          {items.length > 0 && hasNextPage && (
            <div className="p-3 border-t flex justify-center">
              <Button
                variant="outline"
                size="sm"
                disabled={isFetching || isFetchingNextPage}
                onClick={() => fetchNextPage()}
              >
                {isFetchingNextPage ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Load more'}
              </Button>
            </div>
          )}
        </Card>
      )}

      <Sheet open={Boolean(diffEntry)} onOpenChange={(o) => !o && setDiffEntry(null)}>
        <SheetContent side="right" className="w-[90vw] sm:max-w-2xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <Diff className="h-4 w-4" /> Change diff
            </SheetTitle>
            <SheetDescription>
              {diffEntry?.actor_email || 'system'} ·{' '}
              <span className="font-mono">{diffEntry?.action}</span>
              {diffEntry?.resource_type && (
                <>
                  {' · '}
                  <span className="font-mono">
                    {diffEntry.resource_type}/{diffEntry.resource_id?.slice(0, 8)}
                  </span>
                </>
              )}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 text-xs text-muted-foreground">
            {diffEntry && formatDate(diffEntry.created_at)}
          </div>
          <div className="mt-4">
            {diffEntry && (
              <AuditDiffViewer
                before={diffEntry.payload?.before ?? null}
                after={diffEntry.payload?.after ?? null}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
