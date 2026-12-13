# LionXI security review

Reviewed GitHub main at `93f5189` on 2026-12-13. Source review covered all
application migrations, auth/session handling, admin gates, public RPCs,
share decoding, edge previews/OG rendering, and blog rendering. Production
database grants and policies were not inspected and no live attacks were made.

| Severity | Location (file:line) | Finding |
|---|---|---|
| Critical | supabase/migrations/20260530170000_england30_complete_schema.sql:122 | Self-update RLS permits an authenticated user to set their own role to admin. Locally reproduced with all migrations and normal Supabase table grants. Fixed locally by the new profile write permissions migration. |
| Medium | supabase/migrations/20261213000000_prediction_identity.sql:106 | Public submission RPC accepts unlimited distinct predictions without authenticated ownership or quotas. Varying a valid squad can manufacture submissions counted as human. Add server-enforced abuse controls and prevent direct RPC bypass if an intermediary is introduced. Remains open. |
| Low | supabase/migrations/20260725054345_account_exists_for_email.sql:19 | Public email-existence lookup exposes account registration. This is a documented UX choice, but permits enumeration independent of login attempts. Consider generic authentication errors and removing the public lookup. Remains open. |

## Patch and validation

- `20261213030000_profile_write_permissions.sql` removes browser INSERT and
  unrestricted UPDATE grants, including explicit column grants, and allows
  updates only to display name, audience type and publication under existing RLS.
- Signup relies on the existing auth trigger instead of a client profile upsert.
- A local PostgreSQL regression failed on the original role write, then passed
  with the fix. It also checks identity protection, allowed profile edits,
  cross-user write rejection and legitimate admin promotion/demotion.
- `npm test`: 35 tests pass. `npm run build`: passes. `git diff --check`: passes.
- The catalogue build check now normalizes CRLF/LF before comparison, fixing a
  false stale-catalogue failure on Windows without creating catalogue migrations.
- Browser automation checks were not run for this patch.

## Dependency follow-up

`npm audit --json` reported 10 affected dependency packages: 6 high and 4 moderate.
Reported packages: `vite`, `react-router`, `react-router-dom`, `postcss`,
`nanoid`, `browserslist`, `source-map-js`, `baseline-browser-mapping`,
`satori`, and `@vercel/og`. These are package-level findings, not proof each
advisory is exploitable in this app; several affect build tools or unused SSR
features. Dependency upgrades were not included in the privilege fix.

## Rollout

Apply the new migration through the Supabase release process, then deploy the
frontend changes. Neither has been applied by this review. Inspect current
admin profiles against the expected administrator list: blocking future writes
does not undo any role changes made previously. Do not remove roles blindly.
