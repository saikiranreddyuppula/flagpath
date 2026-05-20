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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useCreateUser } from '@/lib/queries-admin';

function generatePassword(len = 16) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let pw = '';
  const arr = new Uint32Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  }
  for (let i = 0; i < len; i++) {
    pw += alphabet[arr[i] % alphabet.length];
  }
  return pw;
}

export default function InviteUserDialog({ open, onOpenChange, onCreated }) {
  const create = useCreateUser();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('member');
  const [error, setError] = useState(null);

  function reset() {
    setEmail('');
    setName('');
    setRole('member');
    setError(null);
  }

  function handleClose(next) {
    if (!next && !create.isPending) reset();
    onOpenChange(next);
  }

  function submit(e) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid email.');
      return;
    }
    const initialPassword = generatePassword(16);
    create.mutate(
      {
        email: email.trim(),
        name: name.trim() || null,
        role,
        initial_password: initialPassword,
        sendInvite: false,
      },
      {
        onSuccess: () => {
          handleClose(false);
          if (onCreated) onCreated(initialPassword, email.trim());
          toast.success(`Invited ${email}.`);
        },
        onError: (err) => {
          setError(err.message || 'Invite failed');
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Invite user</DialogTitle>
          <DialogDescription>
            We&apos;ll generate a one-time password to share. The user must change it on first login.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              autoFocus
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jen@acme.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="invite-name">Name (optional)</Label>
            <Input
              id="invite-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jen Lee"
            />
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <RadioGroup value={role} onValueChange={setRole} className="space-y-1">
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="admin" />
                Admin — full access
              </label>
              <label className="flex items-center gap-2 text-sm">
                <RadioGroupItem value="member" />
                Member — manages flags but not users
              </label>
            </RadioGroup>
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
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Invite'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
