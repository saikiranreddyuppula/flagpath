import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { apiFetch } from '@/lib/api';
import { toastError } from '@/lib/toast-error';
import { errorMessage } from '@/lib/error-messages';
import { useAuthStore } from '@/store/auth';

function PasswordRules({ value }) {
  const rules = [
    { ok: value.length >= 12, label: 'At least 12 characters' },
    { ok: /[A-Za-z]/.test(value) && /[0-9]/.test(value), label: 'Contains letter and digit' },
    { ok: /[^A-Za-z0-9]/.test(value), label: 'Contains a symbol (recommended)' },
    { ok: /[A-Z]/.test(value) && /[a-z]/.test(value), label: 'Mixed case (recommended)' },
  ];
  return (
    <ul className="mt-2 space-y-1 text-xs">
      {rules.map((r, i) => (
        <li key={i} className={r.ok ? 'text-primary' : 'text-muted-foreground'}>
          {r.ok ? '✓' : '○'} {r.label}
        </li>
      ))}
    </ul>
  );
}

export default function Profile() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const firstRun = params.get('firstRun') === '1';
  const user = useAuthStore((s) => s.user);
  const setAuth = useAuthStore((s) => s.setAuth);
  const setUser = useAuthStore((s) => s.setUser);
  const { theme: localTheme, setTheme: setLocalTheme } = useTheme();

  const [name, setName] = useState(user?.name || '');
  const [theme, setTheme] = useState(user?.theme || localTheme || 'system');

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pwError, setPwError] = useState(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [profileSubmitting, setProfileSubmitting] = useState(false);

  useEffect(() => {
    setName(user?.name || '');
    if (user?.theme) setTheme(user.theme);
  }, [user]);

  async function saveProfile(e) {
    e.preventDefault();
    setProfileSubmitting(true);
    try {
      const res = await apiFetch('/auth/me', { method: 'PATCH', body: { name, theme } });
      setUser(res.user);
      setLocalTheme(theme);
      toast.success('Profile saved.');
    } catch (err) {
      toastError(err, { resource: 'profile', action: 'save profile' });
    } finally {
      setProfileSubmitting(false);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    setPwError(null);
    if (next !== confirm) {
      setPwError('New password and confirm do not match.');
      return;
    }
    if (next.length < 12) {
      setPwError('Password must be at least 12 characters.');
      return;
    }
    setPwSubmitting(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: { current, new: next },
        // A 401 here means "current password was wrong" — surface it
        // inline; do NOT bounce to /login and drop the session.
        skipAuthRedirect: true,
      });
      if (user?.email) {
        const res = await apiFetch('/auth/login', {
          method: 'POST',
          body: { email: user.email, password: next },
          skipAuthRedirect: true,
        });
        setAuth(res.token, res.user);
      } else if (user) {
        setUser({ ...user, must_change_password: false });
      }
      toast.success(firstRun ? 'Password updated. Welcome to Flagstone.' : 'Password updated.');
      setCurrent('');
      setNext('');
      setConfirm('');
      if (firstRun) navigate('/', { replace: true });
    } catch (err) {
      // 401/invalid_credentials here means the *current* password is wrong;
      // the generic copy "Invalid email or password." is misleading in this
      // context, so override it. Everything else flows through the shared
      // friendly-copy table.
      if (err.status === 401) {
        setPwError('Current password is incorrect.');
      } else if (err.status === 422) {
        const copy = errorMessage(err);
        setPwError(copy.description ? `${copy.title} ${copy.description}` : copy.title);
      } else {
        const copy = errorMessage(err, { action: 'update password' });
        setPwError(copy.description ? `${copy.title} ${copy.description}` : copy.title);
      }
    } finally {
      setPwSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-muted-foreground">Update your name, theme and password.</p>
      </header>

      {firstRun && user?.must_change_password && (
        <Alert>
          <AlertDescription>
            Welcome. Pick a new password before continuing.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
          <CardDescription>{user?.email}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Theme</Label>
              <RadioGroup value={theme} onValueChange={setTheme} className="flex gap-4">
                {['light', 'dark', 'system'].map((t) => (
                  <label key={t} className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value={t} id={`theme-${t}`} />
                    <span className="capitalize">{t}</span>
                  </label>
                ))}
              </RadioGroup>
            </div>
            <Button type="submit" disabled={profileSubmitting}>
              {profileSubmitting ? 'Saving…' : 'Save profile'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>Use a strong password unique to Flagstone.</CardDescription>
        </CardHeader>
        <CardContent>
          {pwError && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{pwError}</AlertDescription>
            </Alert>
          )}
          <form onSubmit={changePassword} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="current">Current password</Label>
              <Input
                id="current"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new">New password</Label>
              <Input
                id="new"
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                required
              />
              <PasswordRules value={next} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm">Confirm new password</Label>
              <Input
                id="confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={pwSubmitting}>
              {pwSubmitting ? 'Updating…' : 'Update password'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
