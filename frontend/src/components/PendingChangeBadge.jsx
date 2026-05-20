import { Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export default function PendingChangeBadge({ count = 1, className, onClick }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1 cursor-pointer hover:bg-muted',
        className,
      )}
      onClick={onClick}
    >
      <Clock className="h-3 w-3" />
      {count > 1 ? `${count} pending` : 'Pending'}
    </Badge>
  );
}
