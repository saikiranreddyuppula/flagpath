/**
 * Friendly copy for every backend `error.code` we know about.
 *
 * Backend keeps machine-readable codes (see `docs/API.md` §0.4 and
 * `docs/RBAC_SPEC.md` "Error vocabulary"); the frontend translates them into
 * user-facing strings here. Anything we don't recognise falls back to
 * `_default` — never surface a raw snake_case code to the user.
 *
 * Shape: `{ title, description?, severity: 'error' | 'warning' }`.
 *
 * Each entry's `title` is the headline (one short sentence) and `description`
 * (optional) is the secondary line shown under it in toasts and inline alerts.
 *
 * If you discover a new backend code that lands here without a mapping,
 * grep for the code in the backend (e.g. `ApiError::conflict("...")`) and add
 * an entry below — _do not_ change the backend.
 */
export const ERROR_COPY = {
  // -- Authentication / authorization ---------------------------------------
  invalid_credentials: {
    title: 'Invalid email or password.',
    severity: 'error',
  },
  must_change_password: {
    title: 'Please change your password to continue.',
    description: 'You can update it from your profile page.',
    severity: 'warning',
  },
  password_change_required: {
    // Backend variant — see `docs/API.md` §0.4.
    title: 'Please change your password to continue.',
    description: 'You can update it from your profile page.',
    severity: 'warning',
  },
  unauthenticated: {
    title: 'Your session expired.',
    description: 'Sign in again to keep going.',
    severity: 'error',
  },
  forbidden: {
    title: "You don't have permission to do this.",
    description: 'Ask an admin if you think this is a mistake.',
    severity: 'error',
  },
  forbidden_permission: {
    title: "You're missing a permission.",
    description: 'Ask an admin to grant it.',
    severity: 'error',
  },
  user_inactive: {
    title: 'This user account has been deactivated.',
    description: 'Ask an admin to reactivate it.',
    severity: 'error',
  },
  rate_limited: {
    title: 'Too many attempts.',
    description: 'Try again in a moment.',
    severity: 'warning',
  },
  scope_required: {
    title: 'This API key is missing a scope.',
    description: 'Update the key with the required scope and retry.',
    severity: 'error',
  },

  // -- Resources -------------------------------------------------------------
  not_found: {
    title: 'Not found.',
    description: 'It may have been deleted or moved.',
    severity: 'error',
  },
  bad_request: {
    title: "Couldn't process that request.",
    description: 'Please check the form and try again.',
    severity: 'error',
  },
  conflict: {
    title: 'Already exists.',
    description: 'Try a different key or name.',
    severity: 'error',
  },
  segment_in_use: {
    title: 'This segment is still in use.',
    description: 'Remove the references from flags first.',
    severity: 'error',
  },
  flag_archived: {
    title: 'Archived flags are read-only.',
    description: 'Restore the flag before editing.',
    severity: 'warning',
  },
  prerequisite_cycle: {
    title: 'Prerequisites would form a cycle.',
    description: 'Pick a different prerequisite chain.',
    severity: 'error',
  },
  variant_in_use: {
    title: "Can't remove a variant in use.",
    description: 'A targeting rule still references it.',
    severity: 'error',
  },
  flag_key_taken: {
    title: 'A flag with that key already exists.',
    severity: 'error',
  },
  project_key_taken: {
    title: 'A project with that key already exists.',
    severity: 'error',
  },
  email_taken: {
    title: 'A user with that email already exists.',
    severity: 'error',
  },
  last_admin: {
    title: "Can't remove the last admin.",
    description: 'Promote another user first.',
    severity: 'error',
  },
  last_environment: {
    title: "Can't delete the last environment.",
    description: 'Create another environment first.',
    severity: 'error',
  },
  self_approval: {
    title: "You can't approve your own request.",
    description: 'Ask another admin to review it.',
    severity: 'warning',
  },
  role_protected: {
    title: "Built-in roles can't be edited.",
    description: 'Duplicate the role and edit the copy.',
    severity: 'error',
  },
  role_in_use: {
    title: "Can't delete a role with members.",
    description: 'Reassign the users to a different role first.',
    severity: 'error',
  },

  // -- Validation ------------------------------------------------------------
  validation_failed: {
    title: "Couldn't save — some fields look off.",
    description: 'Check the highlighted fields and try again.',
    severity: 'error',
  },
  invalid_rules: {
    title: "Couldn't save these targeting rules.",
    description: 'Check the rule editor for details.',
    severity: 'error',
  },
  min_variants: {
    title: 'A flag needs at least two variants.',
    severity: 'error',
  },

  // -- Generic ---------------------------------------------------------------
  internal: {
    title: 'Something went wrong on our end.',
    description: "We've logged it; please try again.",
    severity: 'error',
  },

  _default: {
    title: 'Something went wrong — please try again.',
    severity: 'error',
  },
};

function capitalize(s) {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Translate an `ApiFetchError` (or any `{code, status, details}` shape) into
 * UI copy. `ctx` carries optional per-call-site overrides:
 *
 *   - `resource`: a noun like "flag" / "segment" — used to specialise the
 *     `not_found` title (e.g. "Flag not found.").
 *   - `action`:   a verb-phrase like "save changes" — used as a fallback
 *     description on generic errors.
 *
 * Always returns an object — never `null`.
 */
export function errorMessage(err, ctx = {}) {
  if (!err) return ERROR_COPY._default;
  const code = err.code || codeFromStatus(err.status) || '_default';
  const base = ERROR_COPY[code] || ERROR_COPY._default;
  const entry = { ...base };

  // --- Per-code dynamic refinements --------------------------------------
  if (code === 'not_found' && ctx.resource) {
    entry.title = `${capitalize(ctx.resource)} not found.`;
  }

  if (code === 'rate_limited') {
    const seconds = err.details?.retry_after_seconds;
    if (seconds) entry.description = `Try again in ${seconds}s.`;
  }

  if (code === 'forbidden_permission') {
    const required = err.details?.required;
    if (required) {
      entry.description = `You're missing the permission \`${required}\`. Ask an admin to grant it.`;
      entry.title = "You don't have permission to do this.";
    }
  }

  if (code === 'scope_required') {
    const required = err.details?.required;
    if (required) {
      entry.description = `This API key is missing the scope \`${required}\`.`;
    }
  }

  if (code === 'segment_in_use') {
    const flags = err.details?.flags;
    if (Array.isArray(flags) && flags.length > 0) {
      entry.description = `Referenced by ${flags.length} flag${flags.length === 1 ? '' : 's'}. Remove those references first.`;
    }
  }

  if (code === 'prerequisite_cycle') {
    const path = err.details?.path;
    if (Array.isArray(path) && path.length > 0) {
      entry.description = `Cycle: ${path.join(' -> ')}.`;
    }
  }

  if (code === 'invalid_rules' || code === 'validation_failed') {
    // If the server sent us field-level reasons we surface them as a short
    // bulleted hint. (Form-level libraries should still pull `err.details` and
    // attach per-field errors — this is just the toast/inline summary.)
    const details = err.details;
    if (Array.isArray(details) && details.length > 0) {
      const reasons = details
        .map((d) => d?.reason)
        .filter(Boolean)
        .slice(0, 3);
      if (reasons.length > 0) {
        entry.description = reasons.join(' • ');
      }
    } else if (details?.fields && typeof details.fields === 'object') {
      const fieldNames = Object.keys(details.fields).slice(0, 3);
      if (fieldNames.length > 0) {
        entry.description = `Check: ${fieldNames.join(', ')}.`;
      }
    }
  }

  if (!entry.description && ctx.action && code === '_default') {
    entry.description = `Could not ${ctx.action}.`;
  }

  return entry;
}

function codeFromStatus(status) {
  if (!status) return null;
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 422) return 'validation_failed';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'internal';
  return null;
}
