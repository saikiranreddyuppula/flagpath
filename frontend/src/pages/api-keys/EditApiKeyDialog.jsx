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
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { useUpdateApiKey } from '@/lib/queries-admin';
import { toastError } from '@/lib/toast-error';
import { errorMessage } from '@/lib/error-messages';
import ScopePicker from './ScopePicker';

/**
 * Edit an existing API key's name + scopes. Kind and environment are
 * immutable — rotate or recreate the key if those need to change. The Tabs
 * mirror CreateApiKeyDialog so the muscle memory carries over.
 */
export default function EditApiKeyDialog({ open, onOpenChange, projectKey, apiKey }) {
  const update = useUpdateApiKey(projectKey);
  const [name, setName] = useState(apiKey?.name || '');
  const [scopes, setScopes] = useState(apiKey?.scopes || []);
  const [tab, setTab] = useState('identity');
  const [error, setError] = useState(null);

  // Reset form whenever a different key is opened.
  useEffect(() => {
    if (open && apiKey) {
      setName(apiKey.name || '');
      setScopes(apiKey.scopes || []);
      setTab('identity');
      setError(null);
    }
  }, [open, apiKey]);

  function handleClose(next) {
    if (!update.isPending) onOpenChange(next);
  }

  function submit(e) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Name is required.');
      setTab('identity');
      return;
    }
    update.mutate(
      { id: apiKey.id, name: name.trim(), scopes },
      {
        onSuccess: () => handleClose(false),
        onError: (err) => {
          const copy = errorMessage(err, { resource: 'API key', action: 'update this API key' });
          setError(copy.description ? `${copy.title} ${copy.description}` : copy.title);
          toastError(err, { resource: 'API key', action: 'update this API key' });
        },
      },
    );
  }

  if (!apiKey) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit API key</DialogTitle>
          <DialogDescription>
            Rename the key or change which API surface it can reach. Kind and environment can't
            be changed — rotate or recreate to switch those.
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
                <Label htmlFor="edit-key-name">Name</Label>
                <Input
                  id="edit-key-name"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm text-muted-foreground">
                <div>
                  <Label className="text-xs">Kind</Label>
                  <div className="mt-1">
                    <Badge variant="outline">{apiKey.kind}</Badge>
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Prefix</Label>
                  <div className="mt-1 font-mono text-xs">{apiKey.prefix}…</div>
                </div>
              </div>
            </TabsContent>
            <TabsContent value="access" className="space-y-3 pt-3">
              <ScopePicker value={scopes} onChange={setScopes} kind={apiKey.kind} />
            </TabsContent>
          </Tabs>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleClose(false)}
              disabled={update.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
