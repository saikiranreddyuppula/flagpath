import { useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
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
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useRoles, useAssignRole } from '@/lib/queries-admin';

export default function AssignRoleDialog({ open, onOpenChange, user, currentRoleIds = [] }) {
  const rolesQ = useRoles();
  const assign = useAssignRole();
  const [roleId, setRoleId] = useState('');
  const [error, setError] = useState(null);

  const allRoles = rolesQ.data?.items ?? [];
  const assignable = allRoles.filter((r) => !currentRoleIds.includes(r.id));

  useEffect(() => {
    if (open) {
      setRoleId('');
      setError(null);
    }
  }, [open, user?.id]);

  function submit(e) {
    e.preventDefault();
    setError(null);
    if (!roleId) {
      setError('Pick a role.');
      return;
    }
    if (!user?.id) return;
    assign.mutate(
      { userId: user.id, roleId },
      {
        onSuccess: () => {
          const role = allRoles.find((r) => r.id === roleId);
          toast.success(`Assigned ${role?.key || 'role'} to ${user.email}.`);
          onOpenChange(false);
        },
        onError: (err) => setError(err.message || 'Assign failed'),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Assign a role</DialogTitle>
          <DialogDescription>
            Add a role to {user?.email || 'this user'}. They will gain its permissions
            immediately.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="role-select">Role</Label>
            <Select value={roleId} onValueChange={setRoleId}>
              <SelectTrigger id="role-select">
                <SelectValue placeholder={assignable.length ? 'Pick a role' : 'No assignable roles'} />
              </SelectTrigger>
              <SelectContent>
                {assignable.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4" />
                      <span>{r.name}</span>
                      <code className="font-mono text-xs text-muted-foreground">
                        {r.key}
                      </code>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={assign.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={assign.isPending || !assignable.length}>
              {assign.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Assign'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
