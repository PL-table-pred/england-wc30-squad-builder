# England WC '30 Squad Builder

An interactive website for predicting England's 26-man squad for the 2030 FIFA World Cup. Pick players, choose a formation, assign your starting XI, name a captain, and share your prediction via link.

## Features

- Curated pool of 70+ England players and prospects
- Full 26-man squad builder with 3-goalkeeper rule
- Formation presets: 4-3-3, 4-2-3-1, 3-4-3, 4-4-2
- Visual pitch for starting XI assignment
- Auto-save to browser localStorage
- Shareable prediction links
- **Download PNG** — export your squad as an image for Twitter/X
- **Community leaderboard** — post your squad; ranked by accuracy vs an admin reference squad (Supabase)

## Leaderboard scoring

Each submitted prediction is scored against a single **reference squad** (set by admin):

| Match | Points |
|-------|--------|
| Player in your starting XI and reference starting XI | 10 each |
| Player on your bench and reference bench | 5 each |
| Correct captain | 30 |

Max score: **215** (11 starters + 15 bench + captain).

## Environment (Supabase)

This app uses the dedicated Supabase project **TimeCapsule England'30** (`nzypoiurjqvpohqmbide`).

Copy `.env.example` to `.env`:

```
VITE_SUPABASE_URL=https://nzypoiurjqvpohqmbide.supabase.co
VITE_SUPABASE_ANON_KEY=<from Dashboard → Settings → API>
```

Dashboard: https://supabase.com/dashboard/project/nzypoiurjqvpohqmbide

Full schema docs: [`supabase/README.md`](supabase/README.md)

On Vercel, set the same two variables in project settings, then redeploy.

### Admin panel

1. Register at `/register`, then promote yourself in SQL:
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'your@email.com';
   ```
2. Open `/admin` (dashboard, reference squad, bots, users, settings).
3. Build a complete squad on the homepage, then publish it under **Reference squad**.

To rotate the secret:
```sql
UPDATE app_settings SET value = 'your-new-uuid-here' WHERE key = 'admin_secret';
```

## Development

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

## Build

```bash
npm run build
npm run preview
```

The static output is in the `dist/` folder.

## Regression checks

Run `npm test` and `npm run build` with Node 24. The build type-checks both the app and the Vercel preview handlers. GitHub Actions also runs mobile checks on pull requests and pushes to main.

To repeat the browser checks, start `npm run preview -- --port 5187 --strictPort` after building. In a separate terminal with a Python virtual environment active, run

```bash
python -m pip install playwright==1.62.0
python -m playwright install chromium webkit
python tests/mobile.py
```

The tests cover 320px and 390px mobile layouts. Chromium simulates touch dragging. WebKit exercises the tap-based bench action. Both check keyboard focus, undo, custom players, draft recovery, reduced motion and PNG downloads.

The production social image handler uses Satori and Resvg on the Node.js runtime
to return a 1200 × 630 PNG with a bundled, OFL-licensed Geist font. The Node tests render
these images locally and check their dimensions and content type. The Vite
preview server only serves the browser app.

For the mocked account and site settings checks, run `VITE_SUPABASE_URL=https://test.invalid VITE_SUPABASE_ANON_KEY=test-only npm run dev -- --port 5194 --strictPort` in a POSIX shell and `python tests/admin_session.py` in another terminal. These tests use simulated responses and do not need a Supabase account.

Before a release, check Safari on an iPhone and Chrome on an Android phone. Drag a starter toward the screen edge until the bench scrolls into view, release over the bench, then undo. Open the picker with the on-screen keyboard, add a substitute and confirm the XI stays intact. Save a PNG and inspect the pitch and bench for missing or clipped names.

## Deploy

### Vercel (recommended)

**Live site:** [lionxi.co](https://lionxi.co)

**GitHub:** [github.com/PL-table-pred/england-wc30-squad-builder](https://github.com/PL-table-pred/england-wc30-squad-builder)

1. Push this repo to GitHub
2. Import the project at [vercel.com](https://vercel.com) — or run `npx vercel deploy --prod` from the project root
3. Add environment variables in Vercel project settings:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Vercel auto-detects Vite via [`vercel.json`](vercel.json)

### Netlify

1. Run `npm run build`
2. Deploy the `dist/` folder via drag-and-drop at [netlify.com](https://netlify.com)

Or connect your repo with build command `npm run build` and publish directory `dist`.

## Tech Stack

- Vite + React + TypeScript
- Tailwind CSS v4

## License

MIT — fan project, not affiliated with The FA or FIFA.

## Launch accounts and safeguards

Building and sharing are available without an account. Device drafts auto-save
locally; **Save to account** explicitly saves one private cloud draft, and
**My squads** lists that draft plus the signed-in user's public predictions.
Loading an account draft asks before replacing the device draft. Posting requires
a signed-in account and allows five distinct squads per rolling 24 hours;
reposting the same prediction is idempotent. Shared identical predictions have
one public leaderboard row. This is a per-account quota, not protection against
someone creating many accounts.

Apply the new prediction catalogue, `launch_accounts`, and `launch_metrics`
migrations in order before releasing the frontend. The public support setting
is `contact@lionxi.co`. Historical player IDs remain readable, while Broja and
Wan-Bissaka are excluded from new England picks, public rankings and stats.
Source records: [UEFA Albania](https://www.uefa.com/european-qualifiers/teams/players/250113109--armando-broja/statistics/qualifying/)
and [West Ham international biography](https://www.whufc.com/en/teams/mens-team/aaron-wan-bissaka?tab=bio).

Admin **Launch health** shows seven days of aggregate event/error counts,
bounded to 10,000 per event/day. No user identifiers, URLs, squad payloads, or
error text are recorded in these counters. Anonymous counts can be spoofed, so
use them as approximate health signals rather than unique visitor analytics.
Vercel runtime logs remain the source for server error details.

After release, verify signup confirmation and password recovery in a real inbox,
including the destination URL. Never mark email delivery as passing solely from
the success message in the app. Check a full squad link and PNG on an actual
iPhone and Android phone in addition to the automated Chromium/WebKit tests.

## Keeping prediction rules in sync

Edit the player catalogue in `src/data/players.ts` and formation slots in
`src/utils/squadRules.ts`. Preserve existing IDs so saved links and historical
predictions still resolve. Run `npm run catalog:sync` after changing a player
ID, normalized name, position, subposition, pool tier or formation slot. Commit the generated migration
alongside the source changes. The generator leaves existing migrations intact.
The production build checks for drift and fails if a migration is missing.

Run `npm test` to exercise the generated rules in local PostgreSQL and
`npm run build` to check the application. Apply pending migrations in timestamp
order through the project's Supabase release process. The initial prediction
catalogue must be installed before the validation trigger. Building the app
does not apply migrations.

## Generated examples

The admin bot page generates an automatic mix of balanced, youth-focused and
experienced squads. Age in 2030 influences selection; profiles are illustrative
fan opinions. The generator requires sensible formation roles, adds reserve
cover, and stops with a clear message when enabled players cannot provide the
requested variety. A preview writes nothing. Inspect its squads, regenerate if
needed, then publish the exact displayed batch.

Apply `20261221023919_prediction_catalog.sql`, followed by
`20261221024000_bot_previews.sql`, before deploying this workflow. Publishing
validates the current enabled pool and stores an admin-only receipt. Retrying
the same preview returns that receipt, including partial failures; changing the
payload requires a new batch identity. Old receipts do not recreate entries
that were later deleted. Admin cleanup only removes generated entries with no
real account ownership. Automated origin remains stored internally. Public Most
picked aggregates all eligible leaderboard squads, including personas, without
a public inclusion toggle or origin breakdown. Authenticated account ownership
and human submission metrics remain separate; the statistics API still supports
human-only queries for internal use.

## Leaderboard browsing

`/leaderboard` browses eligible real submissions and persona squads together,
with a formation filter and 20 results per page. `/examples` redirects
permanently to `/leaderboard`, preserving query filters. Entries appear newest
first, with creation time and ID providing stable ordering. Public points,
rank numbers and benchmark comparisons are hidden. Filters run before cursor
pagination. Legacy style query parameters are ignored by public browsing. Selection
styles remain internal generation metadata and are available in admin previews.
The first page fixes an upper publication bound so new entries do not shift an
ongoing browse session. Formation is derived from the validated squad. Style
records the generation profile and stays unchanged after an admin edits a squad.
Country is a fictional persona attribute. The local SVG flags come from
flag-icons 7.9.0 under the included MIT license.

Apply `20261221030853_example_library.sql` followed by
`20261221035007_leaderboard_browsing.sql` and `20261221192313_recent_squads.sql`
before deploying this page. Apply `20261221204419_public_squad_fields.sql` for the
visitor-facing `get_public_squads` and `get_public_pick_stats` responses. Public
squads expose `display_name`, `country_code` and `selection_style`; public statistics
expose a combined `totalSubmissions`. Stored origin fields and legacy/admin APIs
remain compatible. Public browsing uses `get_public_squads`, with existing
table permissions and RLS. Its cursor uses creation time and ID, independently
of the benchmark. The existing scored API and administrator benchmark remain
available for future scoring. Publishing keeps
its admin check and immutable receipts. When a matching example becomes a real
submission, its generated name, style, country and formation metadata are cleared.

The reviewed 150-example release is in `supabase/seeds/lionxi-examples-v1/`:
50 per style, 135 UK personas, 5 Bulgarian personas, and one each from 10 other
countries. Run `node scripts/example-library.mjs` to verify it. Each of the three
50-entry chunks has a permanent batch UUID in `manifest.json`; resume by replaying
the exact payload and UUID through `publish_qa_bot_batch`, never by regenerating
an uncertain chunk. `--write` is only for preparing a new, unpublished manifest
and refuses to overwrite an existing one. The script does not contact production.

The additional 23 personas are saved in `supabase/seeds/lionxi-personas-v2/`:
21 UK, 1 Bulgarian, 1 Irish; 8 balanced, 8 youth-focused, 7 experienced. Run
`node scripts/leaderboard-personas.mjs` to verify all 173 names and rosters are
distinct across both releases. Publish this one immutable batch with its saved
UUID and exact payload; the existing 150 are preserved. Total personas: 156 UK,
6 Bulgarian, 11 others; 58 balanced, 58 youth-focused, 57 experienced. Personas
are prediction rows, not authentication accounts, and have no public origin badge.
