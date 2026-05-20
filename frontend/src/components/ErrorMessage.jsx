import { AlertCircle, AlertTriangle, RotateCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/error-messages';
import { cn } from '@/lib/utils';

/**
 * Inline error block. Pairs the friendly copy from `errorMessage(err)` with
 * an optional "Try again" action.
 *
 * Props:
 *   - `error`:    the thrown `ApiFetchError` (or anything `errorMessage` can
 *                 unpack). When falsy, the component renders nothing.
 *   - `ctx`:      forwarded to `errorMessage` — usually `{ resource: 'flag' }`
 *                 for context-aware "X not found" copy.
 *   - `onRetry`:  optional callback for the retry button.
 *   - `compact`:  drop the title and render a tighter one-liner — useful in
 *                 dense table headers and dialog footers.
 *   - `className`: extra Tailwind classes for the outer Alert.
 */
export function ErrorMessage({ error, ctx, onRetry, compact = false, className }) {
  if (!error) return null;

  const copy = errorMessage(error, ctx);
  const isWarning = copy.severity === 'warning';
  const Icon = isWarning ? AlertTriangle : AlertCircle;

  if (compact) {
    return (
      <Alert
        variant={isWarning ? 'default' : 'destructive'}
        className={cn('flex items-center gap-3 py-2', className)}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <AlertDescription className="flex-1 text-sm">
          <span className="font-medium">{copy.title}</span>
          {copy.description ? (
            <span className="text-muted-foreground"> {copy.description}</span>
          ) : null}
        </AlertDescription>
        {onRetry && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRetry}
            className="shrink-0"
          >
            <RotateCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        )}
      </Alert>
    );
  }

  return (
    <Alert
      variant={isWarning ? 'default' : 'destructive'}
      className={cn('relative', className)}
    >
      <Icon className="h-4 w-4" />
      <AlertTitle>{copy.title}</AlertTitle>
      {copy.description && <AlertDescription>{copy.description}</AlertDescription>}
      {onRetry && (
        <div className="mt-3">
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            <RotateCw className="h-3.5 w-3.5" />
            Try again
          </Button>
        </div>
      )}
    </Alert>
  );
}

export default ErrorMessage;
