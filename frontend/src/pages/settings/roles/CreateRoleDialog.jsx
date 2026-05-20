import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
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
import { Textarea } from '@/components/ui/textarea';
import { useCreateRole } from '@/lib/queries-admin';

export default function CreateRoleDialog({ open, onOpenChange }) {
  const create = useCreateRole();
  const navigate = useNavigate();

  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState(null);

  function reset() {
    setKey('');
    setName('');
    setDescription('');
    setError(null);
  }

  function handleClose(next) {
    if (!next && !create.isPending) reset();
    onOpenChange(next);
  }

  function submit(e) {
    e.preventDefault();
    setError(null);
    if (!key.trim() || !/^[a-z][a-z0-9-]{1,39}$/.test(key.trim())) {
      setError('Key must be lowercase, hyphen-only, starting with a letter.');
      return;
    }
    if (!name.trim()) {
      setError('Name is required.');
      return;
    }
    create.mutate(
      {
        key: key.trim(),
        name: name.trim(),
        description: description.trim() || undefined,
        permissions: [],
      },
      {
        onSuccess: (resp) => {
          handleClose(false);
          const newKey = resp?.role?.key || resp?.key || key.trim();
          toast.success(`Role ${newKey} created.`);
          navigate(`/settings/roles/${newKey}`);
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
          <DialogTitle>New role</DialogTitle>
          <DialogDescription>
            Create the role first, then assign permissions on the next screen.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="role-key">Key</Label>
            <Input
              id="role-key"
              autoFocus
              className="font-mono"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="release-manager"
              pattern="^[a-z][a-z0-9-]{1,39}$"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role-name">Name</Label>
            <Input
              id="role-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Release manager"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role-desc">Description (optional)</Label>
            <Textarea
              id="role-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What can this role do?"
            />
          </div>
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
