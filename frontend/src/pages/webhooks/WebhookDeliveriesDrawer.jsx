import { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Inbox } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useWebhookDeliveries } from '@/lib/queries-admin';
import { formatDate } from '@/lib/utils';

function statusVariant(code) {
  if (!code) return 'outline';
  if (code >= 200 && code < 300) return 'default';
  if (code >= 400) return 'destructive';
  return 'secondary';
}

function DeliveryRow({ delivery }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full text-left px-3 py-2 hover:bg-muted/50 rounded-md flex items-start gap-2"
      >
        <span className="mt-0.5 text-muted-foreground">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </span>
        <div className="flex-1 min-w-0 text-sm">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge variant={statusVariant(delivery.status_code)} className="font-mono text-[10px]">
              {delivery.status_code ?? '—'}
            </Badge>
            <code className="font-mono text-xs">{delivery.event}</code>
            {delivery.attempt > 1 && (
              <Badge variant="secondary" className="text-[10px]">
                attempt {delivery.attempt}
              </Badge>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {formatDate(delivery.created_at)}
            </span>
          </div>
          {open && (
            <pre className="mt-2 rounded-md border bg-muted p-2 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap">
              {delivery.response_body || '(no body)'}
            </pre>
          )}
        </div>
      </button>
    </li>
  );
}

export default function WebhookDeliveriesDrawer({ webhook, onClose }) {
  const { data, isLoading, isError, error } = useWebhookDeliveries(webhook?.id);
  const deliveries = (data?.items ?? []).slice(0, 50);

  return (
    <Sheet open={!!webhook} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Recent deliveries</SheetTitle>
          <SheetDescription>
            <code className="font-mono text-xs">{webhook?.url}</code>
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4">
          {isLoading && (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}
          {isError && (
            <Card className="p-4 border-destructive/50 text-destructive">
              {error?.message || 'Failed to load deliveries.'}
            </Card>
          )}
          {!isLoading && !isError && deliveries.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Inbox className="h-8 w-8 text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">No deliveries yet.</p>
            </div>
          )}
          {!isLoading && deliveries.length > 0 && (
            <ul className="space-y-1">
              {deliveries.map((d) => (
                <DeliveryRow key={d.id} delivery={d} />
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
