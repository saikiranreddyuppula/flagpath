import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import {
  Flag,
  Users,
  History,
  Settings,
  KeyRound,
  Layers,
  FolderKanban,
  ChevronsUpDown,
  Plus,
  Clock,
  ShieldCheck,
  Activity,
  FlaskConical,
  Network,
  AlertTriangle,
} from 'lucide-react';
import { usePendingChanges } from '@/lib/queries-admin';
import { useAuthStore } from '@/store/auth';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiFetch } from '@/lib/api';
import { useProjectStore } from '@/store/project';
import UserMenu from './UserMenu';
import { toast } from 'sonner';

function NavItem({ to, icon: Icon, label, count }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
          'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          isActive &&
            'bg-sidebar-accent text-sidebar-primary font-medium before:absolute before:inset-y-1 before:left-0 before:w-[2px] before:rounded-full before:bg-sidebar-primary',
        )
      }
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className="truncate flex-1">{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span className="ml-auto inline-flex items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground text-[10px] font-semibold min-w-5 h-5 px-1.5">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </NavLink>
  );
}

function CreateProjectDialog({ open, onOpenChange, onCreated }) {
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const proj = await apiFetch('/projects', { method: 'POST', body: { key, name, description } });
      toast.success(`Project ${key} created.`);
      onCreated?.(proj);
      onOpenChange(false);
      setKey('');
      setName('');
      setDescription('');
    } catch (err) {
      toast.error(err.message || 'Could not create project.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="proj-name">Name</Label>
            <Input id="proj-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proj-key">Key</Label>
            <Input
              id="proj-key"
              className="font-mono"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="checkout"
              required
              pattern="^[a-z][a-z0-9-]{1,39}$"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proj-desc">Description</Label>
            <Input id="proj-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Sidebar() {
  const { projectKey } = useParams();
  const navigate = useNavigate();
  const setProject = useProjectStore((s) => s.setProject);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const projectsQ = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch('/projects'),
    staleTime: 60_000,
  });
  const projects = projectsQ.data?.items || [];
  const current = projects.find((p) => p.key === projectKey) || projects[0];

  const pendingQ = usePendingChanges({ status: 'pending', limit: 100 });
  const pendingCount = pendingQ.data?.items?.length || 0;

  const meUser = useAuthStore((s) => s.user);
  const perms = Array.isArray(meUser?.permissions) ? meUser.permissions : [];
  const has = (p) => perms.includes(p) || perms.includes('*:*');
  // Legacy fallback: bootstrap admins on a pre-RBAC token may not yet have
  // a `permissions` array stamped on their JWT. Treat `role: 'admin'` as a
  // pass-through grant until they re-login.
  const isLegacyAdmin = !perms.length && meUser?.role === 'admin';
  const canSeeSettings =
    isLegacyAdmin || has('user:read') || has('role:read') || has('*:read');

  useEffect(() => {
    if (projectKey) setProject(projectKey);
  }, [projectKey, setProject]);

  const effectiveKey = projectKey || current?.key;

  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col self-start border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-sidebar-border px-4">
        <Flag className="h-5 w-5 text-sidebar-primary" />
        <span className="text-base font-semibold">Flagstone</span>
      </div>

      <div className="shrink-0 px-3 pt-3">
        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" className="w-full justify-between" role="combobox">
              <span className="flex min-w-0 items-center gap-2">
                <FolderKanban className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{current?.name || 'Select project'}</span>
              </span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0">
            <Command>
              <CommandInput placeholder="Search projects…" />
              <CommandList>
                <CommandEmpty>No projects found.</CommandEmpty>
                {current && (
                  <>
                    <CommandGroup heading="Current">
                      <CommandItem
                        value={`__overview_${current.key}`}
                        onSelect={() => {
                          setPickerOpen(false);
                          navigate(`/projects/${current.key}`);
                        }}
                      >
                        <FolderKanban className="mr-2 h-4 w-4" />
                        <span className="truncate">View overview</span>
                      </CommandItem>
                    </CommandGroup>
                    <CommandSeparator />
                  </>
                )}
                <CommandGroup heading="Projects">
                  {projects.map((p) => (
                    <CommandItem
                      key={p.id}
                      value={p.key}
                      onSelect={() => {
                        setPickerOpen(false);
                        navigate(`/projects/${p.key}`);
                      }}
                    >
                      <FolderKanban className="mr-2 h-4 w-4" />
                      <span className="truncate">{p.name}</span>
                      <span className="ml-2 font-mono text-xs text-muted-foreground">{p.key}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem
                    onSelect={() => {
                      setPickerOpen(false);
                      setCreateOpen(true);
                    }}
                  >
                    <Plus className="mr-2 h-4 w-4" /> New project
                  </CommandItem>
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <nav className="mt-4 flex flex-col gap-4 px-3 pb-4">
          <div className="flex flex-col gap-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
              Project
            </p>
            {effectiveKey && (
              <NavItem
                to={`/projects/${effectiveKey}`}
                icon={FolderKanban}
                label="Overview"
              />
            )}
            <NavItem to={`/projects/${effectiveKey || ''}/flags`} icon={Flag} label="Flags" />
            <NavItem to={`/projects/${effectiveKey || ''}/segments`} icon={Users} label="Segments" />
            <NavItem to={`/projects/${effectiveKey || ''}/analytics`} icon={Activity} label="Analytics" />
            <NavItem to={`/projects/${effectiveKey || ''}/experiments`} icon={FlaskConical} label="Experiments" />
            <NavItem to={`/projects/${effectiveKey || ''}/api-keys`} icon={KeyRound} label="API keys" />
            <NavItem to={`/projects/${effectiveKey || ''}/environments`} icon={Layers} label="Environments" />
          </div>

          {effectiveKey && (
            <div className="flex flex-col gap-1">
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                Governance
              </p>
              <NavItem
                to={`/projects/${effectiveKey}/governance/stale-flags`}
                icon={AlertTriangle}
                label="Stale flags"
              />
              <NavItem
                to={`/projects/${effectiveKey}/governance/dependency-graph`}
                icon={Network}
                label="Dependency graph"
              />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
              Organization
            </p>
            <NavItem
              to="/pending-changes"
              icon={Clock}
              label="Pending changes"
              count={pendingCount}
            />
            <NavItem to="/audit" icon={History} label="Audit" />
            {canSeeSettings && (
              <NavItem to="/settings" icon={Settings} label="Settings" />
            )}
          </div>
        </nav>
      </ScrollArea>

      <Separator className="bg-sidebar-border" />
      <div className="shrink-0 p-2">
        <UserMenu />
      </div>

      <CreateProjectDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(p) => {
          projectsQ.refetch();
          navigate(`/projects/${p.key}/flags`);
        }}
      />
    </aside>
  );
}
