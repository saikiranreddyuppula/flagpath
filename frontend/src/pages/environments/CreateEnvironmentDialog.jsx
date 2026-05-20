import { useState } from 'react';
import { Loader2 } from 'lucide-react';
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
import { useCreateEnvironment } from '@/lib/queries-admin';

const KEY_RE = /^[a-z][a-z0-9-]{1,39}$/;
const SWATCHES = [
  '#3b82f6', '#0ea5e9', '#06b6d4', '#14b8a6',
  '#22c55e', '#f59e0b', '#ef4444', '#ec4899',
  '#a855f7', '#6366f1', '#94a3b8', '#475569',
];

function slugify(s) {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export default function CreateEnvironmentDialog({ open, onOpenChange, projectKey }) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [color, setColor] = useState('#3b82f6');
  const [requireApproval, setRequireApproval] = useState(false);
  const [error, setError] = useState(null);
  const create = useCreateEnvironment(projectKey);

  function reset() {
    setName('');
    setKey('');
    setKeyEdited(false);
    setColor('#3b82f6');
    setRequireApproval(false);
    setError(null);
  }

  function handleClose(next) {
    if (!next && !create.isPending) reset();
    onOpenChange(next);
  }

  function submit(e) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Name is required.');
      return;
    }
    if (!KEY_RE.test(key)) {
      setError('Key must be lowercase, start with a letter, and contain only a-z, 0-9, -.');
      return;
    }
    create.mutate(
      { name: name.trim(), key, color, require_approval: requireApproval },
      {
        onSuccess: () => {
          toast.success(`Environment ${key} created.`);
          handleClose(false);
        },
        onError: (err) => {
          setError(err.message || 'Create failed');
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New environment</DialogTitle>
          <DialogDescription>Environments scope flag rules and API keys.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="env-name">Name</Label>
            <Input
              id="env-name"
              value={name}
              autoFocus
              onChange={(e) => {
                const v = e.target.value;
                setName(v);
                if (!keyEdited) setKey(slugify(v));
              }}
              placeholder="Production EU"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="env-key">Key</Label>
            <Input
              id="env-key"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setKeyEdited(true);
              }}
              placeholder="production-eu"
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-2">
            <Label>Color</Label>
            <div className="grid grid-cols-12 gap-1.5">
              {SWATCHES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setColor(s)}
                  className={
                    'h-6 w-6 rounded-md border ' +
                    (color === s ? 'ring-2 ring-ring ring-offset-2' : 'border-input')
                  }
                  style={{ background: s }}
                  aria-label={s}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="font-mono text-xs w-32"
                aria-label="Custom color hex"
              />
              <span
                className="h-6 w-6 rounded-md border border-input"
                style={{ background: color }}
              />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="env-approval">Require approval for changes</Label>
            <Switch
              id="env-approval"
              checked={requireApproval}
              onCheckedChange={setRequireApproval}
            />
          </div>
          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleClose(false)}
              disabled={create.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
