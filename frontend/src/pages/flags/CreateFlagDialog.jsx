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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import TagInput from '@/components/TagInput';
import { useCreateFlag } from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

const KIND_DEFAULTS = {
  bool: { variants: { on: true, off: false }, default_variant: 'off' },
  string: { variants: { control: '', treatment: '' }, default_variant: 'control' },
  number: { variants: { a: 0, b: 1 }, default_variant: 'a' },
  json: { variants: { a: {}, b: {} }, default_variant: 'a' },
};

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export default function CreateFlagDialog({ open, onOpenChange, projectKey }) {
  const navigate = useNavigate();
  const create = useCreateFlag(projectKey);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [kind, setKind] = useState('bool');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState([]);
  const [clientVisible, setClientVisible] = useState(true);

  const reset = () => {
    setName('');
    setKey('');
    setKeyTouched(false);
    setKind('bool');
    setDescription('');
    setTags([]);
    setClientVisible(true);
  };

  const setNameAndKey = (n) => {
    setName(n);
    if (!keyTouched) setKey(slugify(n));
  };

  const submit = async () => {
    if (!name.trim() || !key.trim()) return;
    const defaults = KIND_DEFAULTS[kind];
    try {
      const flag = await create.mutateAsync({
        key: key.trim(),
        name: name.trim(),
        description: description.trim(),
        kind,
        variants: defaults.variants,
        default_variant: defaults.default_variant,
        client_visible: clientVisible,
        tags,
        prerequisites: [],
      });
      toast.success(`Flag ${flag.key} created.`);
      onOpenChange(false);
      reset();
      navigate(`/projects/${projectKey}/flags/${flag.key}`);
    } catch (e) {
      toastError(e, { resource: 'flag', action: 'create this flag' });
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New flag</DialogTitle>
          <DialogDescription>
            Flags let you ship features behind a switch. You can edit targeting after creation.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="flag-name">Name</Label>
            <Input
              id="flag-name"
              value={name}
              onChange={(e) => setNameAndKey(e.target.value)}
              placeholder="New checkout flow"
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="flag-key">Key</Label>
            <Input
              id="flag-key"
              value={key}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(slugify(e.target.value));
              }}
              placeholder="new-checkout"
              className="font-mono"
            />
            <p className="text-xs text-muted-foreground">
              Lowercase, dashes only. This is permanent.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="flag-kind">Type</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger id="flag-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bool">Boolean</SelectItem>
                  <SelectItem value="string">String</SelectItem>
                  <SelectItem value="number">Number</SelectItem>
                  <SelectItem value="json">JSON</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="flag-client-visible">Client visible</Label>
              <Select
                value={clientVisible ? 'yes' : 'no'}
                onValueChange={(v) => setClientVisible(v === 'yes')}
              >
                <SelectTrigger id="flag-client-visible">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">Yes — exposed to client SDKs</SelectItem>
                  <SelectItem value="no">No — server-only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="flag-desc">Description</Label>
            <Textarea
              id="flag-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this flag do?"
            />
          </div>
          <div className="space-y-2">
            <Label>Tags</Label>
            <TagInput value={tags} onChange={setTags} placeholder="Add tag and press Enter…" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={create.isPending}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={!name.trim() || !key.trim() || create.isPending}
          >
            {create.isPending ? 'Creating…' : 'Create flag'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
