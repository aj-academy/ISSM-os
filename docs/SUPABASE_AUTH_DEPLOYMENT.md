# Supabase Auth deployment

Authentication is shared across Academics, Admissions, and Placements. There is no module-specific Auth project.

## Application routes

| Route | Purpose |
|---|---|
| `/academics/login` | Academic module login |
| `/admissions/login` | Admissions module login |
| `/placements/login` | Placements module login |
| `/forgot-password` | Shared recovery entry |
| `/reset-password` | Shared password update |
| `/auth/callback` | Code exchange + safe relative redirect |

Module selection is not authorization. After password sign-in the server checks `user_module_access`.

## Redirect safety

- `next` / path parameters must be **relative** (`/…`) and must not start with `//`
- Auth callback builds the absolute URL from **`request.nextUrl.origin`**
- Password-reset `redirectTo` uses `resolveAppUrl()` + `/auth/callback?next=/reset-password?module=…`

## Manual Supabase Dashboard checklist

Open **Authentication → URL Configuration** for the project used by Vercel Production and set:

### Site URL

```text
https://<PRODUCTION_HOST>
```

Replace `<PRODUCTION_HOST>` with the exact Vercel production hostname (or custom domain).  
Do **not** leave Site URL as `http://localhost:3000` for the production project.

### Redirect URLs (allow list)

Add every URL that Auth may return to:

```text
https://<PRODUCTION_HOST>/auth/callback
https://<PRODUCTION_HOST>/reset-password
https://<PRODUCTION_HOST>/reset-password/**
http://localhost:3000/auth/callback
http://localhost:3000/reset-password
http://localhost:3000/reset-password/**
```

Localhost entries are for developer machines sharing the same Supabase project. Remove them only when a dedicated production Supabase project is cut over.

### Email templates (if customized)

Confirm reset links point at `/auth/callback` or `/reset-password` on the production host, not a hardcoded preview URL.

## Expected runtime behavior

| Flow | Expected |
|---|---|
| Login (active + module grant) | Module dashboard / Academic role home |
| Login (missing module grant) | `/modules/denied?module=…` |
| Login (inactive / suspended) | Safe denial; session cleared |
| Logout | Clears session; lands on `/` |
| Forgot password | Generic success message (no account enumeration) |
| Reset password | Requires recovery session; updates password |

## Open redirects

Denied by construction: only same-origin absolute URLs built from a sanitized relative path are used.
