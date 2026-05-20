import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { useCreateApiKey } from '@/lib/queries-admin';
import { toastError } from '@/lib/toast-error';
import { errorMessage } from '@/lib/error-messages';
import ScopePicker, { defaultScopesForKind } from './ScopePicker';

const SDK_SCOPES = ['read', 'evaluate', 'events'];
const SDK_SCOPE_HELP = {
  read: 'Allow fetching ruleset config via /sdk/v1/config.',
  evaluate: 'Allow server-side flag evaluation via /sdk/v1/evaluate.',
  events: 'Allow event submission via /sdk/v1/events.',
};

export default function CreateApiKeyDialog({
  open,
  onOpenChange,
  projectKey,
  environments,
  onCreated,
}) {
  const create = useCreateApiKey(projectKey);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('server');
  const [environmentId, setEnvironmentId] = useState('');
  const [scopes, setScopes] = useState(defaultScopesForKind('server'));
  const [tab, setTab] = useState('identity');
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open && environments?.length && !environmentId) {
      setEnvironmentId(environments[0].id);
    }
  }, [open, environments, environmentId]);

  // Whenever the kind changes, snap the scopes back to the kind's default.
  // (Admin can still edit afterwards.)
  useEffect(() => {
    setScopes(defaultScopesForKind(kind));
  }, [kind]);

  function reset() {
    setName('');
    setKind('server');
    setEnvironmentId(environments?.[0]?.id || '');
    setScopes(defaultScopesForKind('server'));
    setTab('identity');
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
      setTab('identity');
      return;
    }
    if (!environmentId) {
      setError('Pick an environment.');
      setTab('identity');
      return;
    }
    create.mutate(
      {
        name: name.trim(),
        kind,
        environment_id: environmentId,
        scopes,
      },
      {
        onSuccess: (resp) => {
          handleClose(false);
          if (resp?.key && onCreated) onCreated(resp.key, name.trim());
        },
        onError: (err) => {
          const copy = errorMessage(err, { resource: 'API key', action: 'create this API key' });
          setError(copy.description ? `${copy.title} ${copy.description}` : copy.title);
          toastError(err, { resource: 'API key', action: 'create this API key' });
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>New API key</DialogTitle>
          <DialogDescription>
            Plaintext is shown only once after creation. Copy it before closing the next dialog.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="identity">Identity</TabsTrigger>
              <TabsTrigger value="access">
                Access
                {scopes.length > 0 && (
                  <span className="ml-2 inline-flex items-center justify-center rounded-full bg-primary/10 text-primary text-[10px] font-semibold min-w-5 h-5 px-1.5">
                    {scopes.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="identity" className="space-y-4 pt-3">
              <div className="space-y-2">
                <Label htmlFor="key-name">Name</Label>
                <Input
                  id="key-name"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="web-prod"
                />
              </div>
              <div className="space-y-2">
                <Label>Kind</Label>
                <RadioGroup value={kind} onValueChange={setKind} className="space-y-1">
                  <label className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value="server" />
                    Server-side eval (sk)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value="client" />
                    Client SDK (ck)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value="sdk" />
                    Generic SDK
                  </label>
                </RadioGroup>
              </div>
              <div className="space-y-2">
                <Label htmlFor="env-select">Environment</Label>
                <Select value={environmentId} onValueChange={setEnvironmentId}>
                  <SelectTrigger id="env-select">
                    <SelectValue placeholder="Select an environment" />
                  </SelectTrigger>
                  <SelectContent>
                    {(environments ?? []).map((env) => (
                      <SelectItem key={env.id} value={env.id}>
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: env.color || '#94a3b8' }}
                          />
                          {env.name}{' '}
                          <code className="font-mono text-xs text-muted-foreground">{env.key}</code>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </TabsContent>
            <TabsContent value="access" className="space-y-3 pt-3">
              <div className="rounded-md border p-3 space-y-2">
                <p className="text-xs font-medium text-foreground">SDK endpoint scopes</p>
                <p className="text-xs text-muted-foreground">
                  Restrict which SDK endpoints this key can hit. Leave all unchecked to
                  allow every SDK endpoint (back-compat default).
                </p>
                <div className="flex flex-col gap-1.5 pt-1">
                  {SDK_SCOPES.map((s) => {
                    const checked = scopes.includes(s);
                    return (
                      <label key={s} className="flex items-start gap-2 text-sm">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(c) => {
                            if (c === true) setScopes([...new Set([...scopes, s])].sort());
                            else setScopes(scopes.filter((x) => x !== s));
                          }}
                          aria-label={s}
                        />
                        <span className="flex-1">
                          <code className="font-mono text-xs">{s}</code>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {SDK_SCOPE_HELP[s]}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <ScopePicker value={scopes} onChange={setScopes} kind={kind} />
            </TabsContent>
          </Tabs>
          {error && <p className="text-sm text-destructive">{error}</p>}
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
