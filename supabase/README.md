# Supabase — England WC '30 Squad Builder

## Project

| | |
|--|--|
| **Name** | TimeCapsule England'30 |
| **Project ref** | `nzypoiurjqvpohqmbide` |
| **Dashboard** | https://supabase.com/dashboard/project/nzypoiurjqvpohqmbide |
| **API URL** | `https://nzypoiurjqvpohqmbide.supabase.co` |

This is the **dedicated** database for the squad builder. It is separate from the older `mzjeodhsflhqtrhoeoxs` project (shared with pl-table-predict).

## Apply schema

For a fresh dedicated Supabase project, apply **all** SQL files in `migrations/` in timestamp order. The first file is `20260530170000_england30_complete_schema.sql`. The older scripts in `legacy/` belong to a different shared project and are kept for reference only.

For an existing project, check its applied migration history and run only pending migrations. If the project lists the older shared-project versions, reconcile the baseline first. Never replay the bootstrap over existing tables.

### Prediction identity upgrade

Back up the database before applying `20261213000000_prediction_identity.sql`. Apply the prediction catalogue and validation migrations first. The upgrade scans existing submissions under a table lock, so schedule it outside peak traffic.

The upgrade retains the earliest human entry for each equivalent prediction, or the earliest bot when there are only bots. It combines view counts and saves each displaced row in `prediction_duplicate_archive` with its retained ID. The archive is inaccessible to public clients. Invalid legacy drafts remain unkeyed. Share links keep their original format.

Run `npm test` to replay the schema in isolated PostgreSQL with stubbed Supabase Auth objects and verify migration behavior.

### Leaderboard ranking

Apply `20261213010000_rank_predictions.sql` after the identity upgrade and before releasing the updated client. It backfills the XI, bench and captain identities for valid predictions. The leaderboard requests 15 results from `get_leaderboard` and receives the matching reference squad in the same response. The database scores all eligible rows against the current reference and caps results at 100. Administrative submission lists still use paginated reads.

### Community statistics

Apply `20261213020000_community_picks.sql` after the ranking migration and before releasing the updated statistics page. It backfills formation and custom player labels on validated rows. The `get_pick_stats` function counts human and generated submissions separately and returns the players needed by the displayed rankings (at most 85 distinct players). The public filter includes generated squads by default. Turning it off excludes them from both the counts and the percentages.

If a future catalogue change remaps player identities, refresh the prediction keys and scoring data together in that migration. Scoring weights must match `src/utils/squadScore.ts`.

## Core tables

### `profiles`
User accounts (extends `auth.users`).

| Column | Purpose |
|--------|---------|
| `id` | UUID, FK → `auth.users` |
| `email` | Login email |
| `display_name` | Shown in UI |
| `role` | `user` or `admin` |
| `audience_type` | `fan` or `journalist` |
| `publication` | Website/magazine (journalists only) |
| `created_at` | Signup time |

### `squad_predictions`
Community leaderboard entries.

| Column | Purpose |
|--------|---------|
| `squad_param` | Base64-encoded squad JSON |
| `prediction_key` | Unique SHA-256 digest of formation, sorted roster, slot assignments and captain. Custom players match by normalized name or catalogue identity. |
| `view_count` | Share link views |
| `is_bot` | QA bot row |
| `bot_name` | Display name for bots |

### `reference_squad`
Single-row answer key for scoring (id always `1`).

### `app_settings`
Key/value config (`admin_secret`, `submissions_locked`).

## Functions (RPC)

| Function | Who can call | Purpose |
|----------|--------------|---------|
| `get_pick_stats` | anon, authenticated | Pick counts and formation totals with optional generated squads |
| `get_leaderboard` | anon, authenticated | Ranked predictions and reference squad |
| `submit_squad_prediction` | anon, authenticated | Post to leaderboard |
| `increment_squad_views` | anon, authenticated | Track share views |
| `set_reference_squad` | admin or secret | Publish answer key |
| `get_contest_settings` | everyone | Read lock state |
| `set_contest_settings` | admin | Lock/unlock submissions |
| `seed_qa_bot_squads` | admin or secret | Create test bots |
| `delete_all_qa_bots` | admin or secret | Remove all bots |
| `delete_qa_bot` | admin or secret | Remove one bot |
| `admin_list_profiles` | admin | User list |
| `admin_set_user_role` | admin | Promote/demote admin |
| `admin_delete_prediction` | admin | Remove submission |
| `is_admin` | authenticated | Role check |

Trigger `on_auth_user_created` on `auth.users` → creates/updates `profiles` with fan/journalist metadata.

Profile write hardening (`20261213030000_profile_write_permissions.sql`) limits
browser updates to `display_name`, `audience_type`, and `publication`, subject to
RLS. Profile creation and identity fields are managed by the auth trigger; role
changes use `admin_set_user_role` or trusted SQL. Apply this new migration through
the Supabase release process; deploying the frontend does not apply it. Before
rollout, inspect existing admin roles against the expected administrator list:
this migration blocks future self-promotion but does not revoke existing roles.

## Remote status (TimeCapsule England'30)

Applied on project `nzypoiurjqvpohqmbide`:

- Tables: `profiles`, `squad_predictions`, `reference_squad`, `app_settings` (RLS on)
- Auth trigger: `on_auth_user_created` → `handle_new_user()`
- RPCs: leaderboard, reference squad, bots, admin secret check, contest settings
- Migrations: `england30_*`, `check_admin_secret`, `function_grants_hardening_v2`, `england30_bootstrap_settings`

**Auth URL config** (Site URL + redirects) lives in `supabase/config.toml`. Push it once you have a Supabase access token:

```powershell
$env:SUPABASE_ACCESS_TOKEN = '<from Dashboard → Account → Access Tokens>'
.\scripts\push-supabase-auth-config.ps1
# or: npx supabase login && npx supabase config push --project-ref nzypoiurjqvpohqmbide
```

**Auth email templates** (confirm signup + reset password) live in `supabase/templates/`. Branded to match LionXI (England red / navy):

```powershell
$env:SUPABASE_ACCESS_TOKEN = '<from Dashboard → Account → Access Tokens>'
.\scripts\push-auth-email-templates.ps1
```

Or paste the HTML into **Authentication → Email Templates** in the [dashboard](https://supabase.com/dashboard/project/nzypoiurjqvpohqmbide/auth/templates).

Until auth URLs are pushed, confirmation emails may still default to whatever Site URL is set in the dashboard. The app always sends `emailRedirectTo` to production `/auth/callback`.

## App environment

Local `.env` and Vercel:

```
VITE_SUPABASE_URL=https://nzypoiurjqvpohqmbide.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key from Dashboard → Settings → API>
VITE_APP_URL=https://lionxi.co
```

## Admin (no account / SQL promote)

1. Open `https://lionxi.co/?admin=1`
2. Admin secret (SQL Editor): `SELECT value FROM public.app_settings WHERE key = 'admin_secret';`
3. Unlock reference squad + QA bots for the session. Full panel: `/admin` with the same secret.
