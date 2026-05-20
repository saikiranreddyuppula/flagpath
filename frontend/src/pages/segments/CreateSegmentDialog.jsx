import { useState } from 'react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useCreateSegment } from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export default function CreateSegmentDialog({ open, onOpenChange, projectKey }) {
  const navigate = useNavigate();
  const create = useCreateSegment(projectKey);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState('');

  const reset = () => {
    setName('');
    setKey('');
    setKeyTouched(false);
    setDescription('');
  };

  const handleName = (n) => {
    setName(n);
    if (!keyTouched) setKey(slugify(n));
  };

  const submit = async () => {
    if (!name.trim() || !key.trim()) return;
    try {
      const seg = await create.mutateAsync({
        key: key.trim(),
        name: name.trim(),
        description: description.trim(),
        conditions: [],
      });
      toast.success(`Segment ${seg.key} created.`);
      onOpenChange(false);
      reset();
      navigate(`/projects/${projectKey}/segments/${seg.key}`);
    } catch (e) {
      toastError(e, { resource: 'segment', action: 'create this segment' });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New segment</DialogTitle>
          <DialogDescription>
            Segments are reusable groups of users you can target from any flag.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="seg-name">Name</Label>
            <Input
              id="seg-name"
              value={name}
              onChange={(e) => handleName(e.target.value)}
              placeholder="Enterprise customers"
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="seg-key">Key</Label>
            <Input
              id="seg-key"
              className="font-mono"
              value={key}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(slugify(e.target.value));
              }}
              placeholder="enterprise"
            />
            <p className="text-xs text-muted-foreground">Lowercase, dashes only. Permanent.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="seg-desc">Description</Label>
            <Textarea
              id="seg-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this segment include?"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={create.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim() || !key.trim() || create.isPending}>
            {create.isPending ? 'Creating…' : 'Create segment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
