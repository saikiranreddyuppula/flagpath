import { toast } from 'sonner';
import { errorMessage } from './error-messages';

/**
 * Show an error toast in the friendly-copy format. Drop-in replacement for
 * `toast.error(err.message)` — call sites should prefer this so users never
 * see raw snake_case codes.
 *
 *   try {
 *     await mutate.mutateAsync(...);
 *   } catch (err) {
 *     toastError(err, { resource: 'flag' });
 *   }
 *
 * `ctx` is forwarded to `errorMessage(err, ctx)`; see that function for the
 * supported keys (`resource`, `action`).
 */
export function toastError(err, ctx) {
  const copy = errorMessage(err, ctx);
  const opts = {};
  if (copy.description) opts.description = copy.description;
  if (copy.severity === 'warning') {
    return toast.warning(copy.title, opts);
  }
  return toast.error(copy.title, opts);
}

export default toastError;
