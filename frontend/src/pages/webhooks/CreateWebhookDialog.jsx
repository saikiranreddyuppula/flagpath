import { useState, useEffect } from 'react';
import { Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  useCreateWebhook,
  useUpdateWebhook,
  WEBHOOK_EVENTS,
} from '@/lib/queries-admin';
import RevealKeyOnce from '../api-keys/RevealKeyOnce';

function generateSecret(len = 32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const arr = new Uint32Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  }
  let s = '';
  for (let i = 0; i < len; i++) s += alphabet[arr[i] % alphabet.length];
  return s;
}

function isInsecureUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:') {
      return !(u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    }
    return false;
  } catch {
    return false;
  }
}

export default function CreateWebhookDialog({
  open,
  onOpenChange,
  projectKey,
  existing,
}) {
  const create = useCreateWebhook(projectKey);
  const update = useUpdateWebhook(projectKey);

  const [url, setUrl] = useState('');
  const [events, setEvents] = useState([]);
  const [secret, setSecret] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState(null);
  const [revealSecret, setRevealSecret] = useState(null);

  useEffect(() => {
    if (open) {
      if (existing) {
        setUrl(existing.url || '');
        setEvents(existing.events || []);
        setSecret('');
        setEnabled(!!existing.enabled);
      } else {
        setUrl('');
        setEvents([]);
        setSecret('');
        setEnabled(true);
      }
      setError(null);
    }
  }, [open, existing]);

  function reset() {
    setUrl('');
    setEvents([]);
    setSecret('');
    setEnabled(true);
    setError(null);
  }

  function handleClose(next) {
    if (!next && !create.isPending && !update.isPending) reset();
    onOpenChange(next);
  }

  function toggleEvent(evt) {
    setEvents((prev) =>
      prev.includes(evt) ? prev.filter((e) => e !== evt) : [...prev, evt],
    );
  }

  function submit(e) {
    e.preventDefault();
    setError(null);
    try {
      // eslint-disable-next-line no-new
      new URL(url);
    } catch {
      setError('URL must be a valid http(s) URL.');
      return;
    }
    if (events.length === 0) {
      setError('Pick at least one event.');
      return;
    }

    const finalSecret = existing
      ? (secret || undefined) // only update secret if user typed one
      : (secret || generateSecret(32));

    if (existing) {
      update.mutate(
        {
          id: existing.id,
          url,
          events,
          enabled,
          ...(finalSecret ? { secret: finalSecret } : {}),
        },
        {
          onSuccess: () => {
            handleClose(false);
            if (finalSecret) {
              setRevealSecret(finalSecret);
            } else {
              toast.success('Webhook updated.');
            }
          },
          onError: (err) => setError(err.message || 'Update failed'),
        },
      );
    } else {
      create.mutate(
        {
          url,
          events,
          enabled,
          secret: finalSecret,
          project_key: projectKey || null,
        },
        {
          onSuccess: () => {
            handleClose(false);
            setRevealSecret(finalSecret);
          },
          onError: (err) => setError(err.message || 'Create failed'),
        },
      );
    }
  }

  const isPending = create.isPending || update.isPending;
  const insecure = url && isInsecureUrl(url);

  return (
    <>
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{existing ? 'Edit webhook' : 'New webhook'}</DialogTitle>
            <DialogDescription>
              We&apos;ll POST events to this URL with an HMAC signature header.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="webhook-url">URL</Label>
              <Input
                id="webhook-url"
                autoFocus
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://hooks.example.com/flagstone"
                className="font-mono text-xs"
              />
              {insecure && (
                <p className="text-xs text-amber-600 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Plain http URLs send events unencrypted. Use https in production.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>Events</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {WEBHOOK_EVENTS.map((evt) => (
                  <label
                    key={evt}
                    className="flex items-center gap-2 text-xs rounded-md border px-2 py-1.5 cursor-pointer hover:bg-muted"
                  >
                    <input
                      type="checkbox"
                      checked={events.includes(evt)}
                      onChange={() => toggleEvent(evt)}
                    />
                    <code className="font-mono">{evt}</code>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="webhook-secret">
                Signing secret <span className="text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="webhook-secret"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={existing ? 'Leave blank to keep existing' : 'Auto-generated if blank'}
                className="font-mono text-xs"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="webhook-enabled">Enabled</Label>
              <Switch id="webhook-enabled" checked={enabled} onCheckedChange={setEnabled} />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleClose(false)}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : existing ? 'Save' : 'Create'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <RevealKeyOnce
        open={!!revealSecret}
        secret={revealSecret}
        title="Webhook secret — copy it now"
        description="Use this to verify the X-Flagstone-Signature header on incoming deliveries."
        dismissLabel="I've saved it"
        onClose={() => setRevealSecret(null)}
      />
    </>
  );
}
