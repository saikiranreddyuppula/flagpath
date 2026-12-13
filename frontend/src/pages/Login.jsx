import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flag, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { apiFetch } from '@/lib/api';
import { useAuthStore } from '@/store/auth';

export default function Login() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [email, setEmail] = useState('admin@flagpath.local');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: { email, password },
        // 401 on /login means "bad credentials" — render inline rather than
        // bouncing to /login (we're already there).
        skipAuthRedirect: true,
      });
      setAuth(res.token, res.user);
      if (res.user?.must_change_password) {
        navigate('/profile?firstRun=1', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } catch (err) {
      if (err.status === 401) {
        setError('Invalid email or password.');
      } else if (err.status === 429) {
        const retry = err.details?.retry_after_seconds;
        setError(retry
          ? `Too many attempts. Try again in ${retry}s.`
          : 'Too many attempts. Try again later.');
      } else {
        setError(err.message || 'Sign-in failed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-secondary p-6">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex items-center gap-2">
            <Flag className="h-6 w-6 text-primary" />
            <span className="text-lg font-semibold tracking-tight">Flagpath</span>
          </div>
          <CardTitle>Sign in to Flagpath</CardTitle>
          <CardDescription>Use your dashboard credentials.</CardDescription>
        </CardHeader>
        <CardContent>
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </Button>
          </form>
          <div className="mt-6 rounded-md bg-muted p-3 text-xs text-muted-foreground">
            <strong className="font-medium text-foreground">First time?</strong> Sign in as{' '}
            <code className="font-mono">admin@flagpath.local</code>. Docker saves the initial password in{' '}
            <code className="font-mono">/data/bootstrap-password</code>. Local development prints it in the server logs.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
