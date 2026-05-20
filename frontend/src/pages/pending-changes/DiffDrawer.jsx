import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { formatDate, formatRelative } from '@/lib/utils';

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

function safeStringify(value) {
  if (value === undefined || value === null) return 'null';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function DiffDrawer({ change, open, onOpenChange }) {
  const before = change?.payload?.before;
  const after = change?.payload?.after;
  const fullPayload = change?.payload;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader>
          <div className="flex items-center gap-2 flex-wrap">
            <SheetTitle>Pending change</SheetTitle>
            {change && (
              <Badge variant={statusVariant(change.status)} className="text-[10px]">
                {change.status}
              </Badge>
            )}
          </div>
          <SheetDescription>
            {change ? (
              <span className="font-mono text-xs">{change.action}</span>
            ) : (
              'Loading…'
            )}
          </SheetDescription>
        </SheetHeader>

        {change && (
          <div className="mt-4 space-y-4">
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <dt className="text-muted-foreground">Requested by</dt>
              <dd className="font-medium truncate">
                {change.requested_by_email || change.requested_by_user_id || '—'}
              </dd>
              <dt className="text-muted-foreground">Requested</dt>
              <dd>
                {change.created_at
                  ? `${formatRelative(change.created_at)} (${formatDate(change.created_at)})`
                  : '—'}
              </dd>
              {change.flag_key && (
                <>
                  <dt className="text-muted-foreground">Flag</dt>
                  <dd className="font-mono text-xs truncate">{change.flag_key}</dd>
                </>
              )}
              {change.environment_key && (
                <>
                  <dt className="text-muted-foreground">Environment</dt>
                  <dd className="font-mono text-xs truncate">{change.environment_key}</dd>
                </>
              )}
              {change.change_reason && (
                <>
                  <dt className="text-muted-foreground">Reason</dt>
                  <dd className="text-sm">{change.change_reason}</dd>
                </>
              )}
              {change.status !== 'pending' && (
                <>
                  <dt className="text-muted-foreground">Reviewed by</dt>
                  <dd className="truncate">
                    {change.reviewer_email || change.reviewer_user_id || '—'}
                  </dd>
                  <dt className="text-muted-foreground">Reviewed</dt>
                  <dd>
                    {change.reviewed_at
                      ? `${formatRelative(change.reviewed_at)} (${formatDate(change.reviewed_at)})`
                      : '—'}
                  </dd>
                </>
              )}
              {change.status === 'rejected' && change.reject_reason && (
                <>
                  <dt className="text-muted-foreground">Reject reason</dt>
                  <dd className="text-sm">{change.reject_reason}</dd>
                </>
              )}
            </dl>

            {before !== undefined || after !== undefined ? (
              <ScrollArea className="max-h-[55vh] pr-2">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs text-muted-foreground mb-1">Before</div>
                    <pre className="rounded-md border bg-muted p-3 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-words">
                      {safeStringify(before)}
                    </pre>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground mb-1">After</div>
                    <pre className="rounded-md border bg-muted p-3 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-words">
                      {safeStringify(after)}
                    </pre>
                  </div>
                </div>
              </ScrollArea>
            ) : (
              <div>
                <div className="text-xs text-muted-foreground mb-1">Payload</div>
                <ScrollArea className="max-h-[55vh] pr-2">
                  <pre className="rounded-md border bg-muted p-3 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-words">
                    {safeStringify(fullPayload)}
                  </pre>
                </ScrollArea>
              </div>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
