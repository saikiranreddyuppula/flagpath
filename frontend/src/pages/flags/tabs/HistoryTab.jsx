import { useState } from 'react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

import { useFlagHistory } from '@/lib/queries';

dayjs.extend(relativeTime);

function initials(email) {
  if (!email) return '??';
  return email
    .split('@')[0]
    .split(/[._-]/)
    .map((p) => p[0]?.toUpperCase())
    .filter(Boolean)
    .slice(0, 2)
    .join('');
}

const ACTION_VARIANT = {
  'flag.created': 'default',
  'flag.updated': 'secondary',
  'flag.toggle': 'outline',
  'flag.targeting': 'outline',
  'flag.deleted': 'destructive',
};

export default function HistoryTab({ flag }) {
  const [cursor, setCursor] = useState(null);
  const { data, isLoading, error } = useFlagHistory(flag.id, { cursor, limit: 25 });

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Couldn&apos;t load history. {error.message}</AlertDescription>
      </Alert>
    );
  }

  if (isLoading) {
    return (
      <Card className="p-4 space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </Card>
    );
  }

  const items = data?.items || [];

  if (!items.length) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-muted-foreground">No history yet. Edits to this flag will appear here.</p>
      </Card>
    );
  }

  return (
    <Card className="p-2">
      <Accordion type="multiple" className="w-full">
        {items.map((entry) => (
          <AccordionItem key={entry.id} value={entry.id}>
            <AccordionTrigger className="px-3 hover:no-underline">
              <div className="flex items-center gap-3 w-full text-left">
                <Avatar className="h-7 w-7">
                  <AvatarFallback className="text-xs">
                    {initials(entry.actor_email)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="text-sm">
                    <span className="font-medium">{entry.actor_email || 'system'}</span>
                    <Badge
                      variant={ACTION_VARIANT[entry.action] || 'secondary'}
                      className="ml-2 font-mono text-[10px]"
                    >
                      {entry.action}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {entry.created_at ? dayjs(entry.created_at).fromNow() : ''}
                    {entry.payload?.change_reason && (
                      <span className="ml-2 italic">— {entry.payload.change_reason}</span>
                    )}
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3">
              <pre className="font-mono text-xs bg-muted rounded p-2 overflow-auto max-h-72">
                {JSON.stringify(entry.payload || {}, null, 2)}
              </pre>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      {data?.next_cursor && (
        <div className="flex justify-center py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCursor(data.next_cursor)}
            disabled={isLoading}
          >
            Load more
          </Button>
        </div>
      )}
    </Card>
  );
}
