# AGENTS.md

Operating manual for AI coding agents in this repository. Humans start with
[README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

Read this file top to bottom before your first change. The rules here override defaults.

## 1. Ground rules

- **Repository language: English only** — code, comments, identifiers, branches, commits, PRs, and
  docs. Localized documentation may use its declared language; code examples and identifiers stay
  in English.
- **Conversation language follows the user.** Reply in the language the user is using unless they
  ask otherwise.
- **Be concise.** Low verbosity everywhere: commit subjects, PR bodies, code comments, and your
  replies. Say what changed and why it matters; drop preamble, restatement, and summaries of work
  the diff already shows.
- **Never sign your work as an agent.** No `claude/`, `codex/`, `ai/`, `bot/` branch prefixes; no
  model or tool names in branch names, commit subjects or bodies, PR titles or descriptions; no
  `Co-Authored-By` bot trailers and no "generated with" footers. The repository history must read as
  the team's work. This applies to every artifact you create.
- **One feature per branch and per PR.** If the working tree mixes concerns, split it first.
- **Stay in scope.** Fix what was asked. Note adjacent problems in the PR body instead of bundling
  them.
- **Never weaken a gate** to make it pass — not the TypeScript config, not Biome rules, not a test
  assertion, not a CI step.

## 2. What this is

Boelabs AI Gateway — a backend-only, provider-agnostic AI gateway. Public endpoints are OpenAI-shaped
(`/v1/chat/completions`, `/v1/responses`, `/v1/images/*`, `/v1/embeddings`,
`/v1/audio/transcriptions`, `/v1/realtime` for voice conversations and transcription, `/v1/videos`,
`/v1/rerank`) plus an
Anthropic-compatible `/v1/messages` and three decisions contracts: OpenAI's `/v1/decisions`, Gemini's
`/v1beta/decisions` and TypeSafe's `/v1/systemone`.
Every request is translated through one canonical core and routed to a provider adapter.

`GET /v1/models` and `GET /v1/models/{model}` are deliberately **unauthenticated**, like other
providers' public catalogs; `GET /v1/models/{model}/deployments` requires auth, because
per-deployment weights, limits, and live metrics are operator detail. None of the three ever expose
deployment labels, credentials, database ids, or upstream model ids.
See [Model discovery](docs/(api)/(inference-api)/models-discovery.mdx).

Monorepo — Turborepo on Bun workspaces:

- `apps/api` — the service, **runs on Bun**. Package `@boelabs/ai-gateway-api`.
- `apps/dashboard` — operator dashboard (Next.js App Router + Base UI with coss UI styling),
  **runs on Bun**. Package `@boelabs/dashboard`. Optional at deployment (`DASH_ENABLED`). Its own
  component kit lives at `src/components/ui`. See [its README](apps/dashboard/README.md).

The gateway and the dashboard are **two independent products**, not one deployment: two images, two
domains, two processes. One variable joins them — `GATEWAY_URL` on the dashboard — because the
browser never talks to the gateway: the dashboard's server does, and relays the three calls that
must be the browser's own request (sign-in, sign-out, the playground's stream) through its own
routes. See `apps/dashboard/src/shared/api/relay.ts`.

Keep it that way. Adding a browser-to-gateway call means CORS on the gateway, a cross-site cookie
policy that has to agree with it, and a gateway that must be public — three things this repository
does not currently have.
- `docs/` — the documentation, MDX in English and Spanish. No site of its own: the gateway serves it
  as `GET /docs/export.json` and boelabs.com renders it (see [Documentation](#documentation)).
- `packages/tsconfig` — shared strict TypeScript config (`@boelabs/tsconfig`).
- `packages/ai-sdk-provider` — the AI SDK provider for the gateway, **published to npm** as
  `@boelabs/ai-sdk-provider` (the only public package). It speaks the gateway's public wire, so a
  change to a public contract (request fields, response or stream shape) is checked against it, and
  its tests and [its page](docs/(docs)/(get-started)/ai-sdk.mdx) are updated in the same change.
  It is released apart from the images: a `@boelabs/ai-sdk-provider@<version>` tag on main runs
  [`publish-ai-sdk-provider.yml`](.github/workflows/publish-ai-sdk-provider.yml).
- `docker/` — every Compose file and the stack's `.env.example`, with [its own README](docker/README.md).

## 3. Commands

From the repo root:

| Task | Command |
|---|---|
| Install | `bun install` |
| Dev (all) | `bun run dev` |
| Lint + format check (the gate) | `bun run check` |
| Auto-fix formatting + import order | `bun run format` |
| Typecheck | `bun run typecheck` |
| Unit tests | `bun run test` |

Dashboard-only: `bun run --filter @boelabs/dashboard <script>` — `dev`, `build`, `start`,
`typecheck`, `test`, `api:types`.

Gateway-only: `bun run --filter @boelabs/ai-gateway-api <script>` — `dev`, `start`, `db:generate`,
`db:migrate`, `db:studio`, `test:integration`, `test:all`, `catalog:validate`, `catalog:guard`,
`catalog:sync[:verify]`, `catalog:sync:vercel[:write|:verify]`,
`catalog:sync:openrouter[:write|:verify]`, `encryption:rotate`, `openapi:generate`.

**Before finishing any change**: `bun run check`, `bun run typecheck`, `bun run test`. If you
touched the database, router, rate limiting, or admin endpoints, also `test:integration` (needs a
real Postgres + Redis).

A single test file needs the test env — plain `bun test <file>` fails with "Invalid environment
variables". From `apps/api`:

```bash
bun test --preload ./tests/support/unitSetup.ts src/router/strategies.test.ts
```

## 4. Conventions

- **Runtime is Bun**, not Node. `node:*` imports and `process`/`Buffer` are fine (Bun implements
  them), but the app is never executed with the `node` binary. The api uses Bun's own APIs where
  they replace a dependency (see §10); types come from `bun-types`.
- **Biome is the single source of truth** for formatting and lint (tabs, double quotes). Don't
  hand-format; run `bun run format`. `organizeImports` is intentionally **off** — import order is
  owned by `scripts/sort-imports.ts` (folded into `bun run format`), sorting by length, descending.
  Biome also formats **JSON**, including every `catalog.json`; if you edit those by hand or by
  script, run `bun run check` before finishing (CI runs it with `--error-on-warnings`, and
  serializer output like multi-line short arrays fails the gate even when the data is correct).
- **The rule set comes from [Ultracite](https://www.ultracite.ai)**, a pinned preset for Biome —
  configuration only, no second tool and no extra CLI. [`biome.jsonc`](biome.jsonc) extends
  `ultracite/biome/{core,react,next}` and then states, with a reason on each line, the handful of
  rules this repository turns off and the ones that are still `"info"`. Read those comments before
  changing them: every `off` was measured against the tree, and an `"info"` rule is a backlog with a
  count next to it, not a rule nobody wanted. Driving one to zero and promoting it to `"error"` is a
  welcome pull request; adding a new `off` to make your own change pass is the gate-weakening §1
  forbids. Upgrade the preset in a pull request of its own — a minor bump changes which rules apply.
- **`apps/api/openapi.yaml` is generated, never hand-edited.** It comes from the Zod schemas in
  `src/openapi/` via `openapi:generate`, and a unit test fails when the committed file drifts. If
  you touch `src/openapi/components.ts`/`document.ts` — or any Zod schema they re-export —
  regenerate and commit the YAML in the same change.
- **Types are strict** (`packages/tsconfig/base.json`: `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, …). Fix the types; do not relax the config.
- **Tests are colocated** as `*.test.ts` and must not hit the network —
  `tests/support/noRealFetch.ts` blocks real `fetch`; stub upstreams with `withStubbedFetch()`.

### Dashboard UI

- **coss UI is the component and design reference.** Reuse the local kit first. Before adding a
  missing component, consult [coss UI's official components and examples](https://coss.com/ui/docs)
  and adapt its source into the kit. Custom components must compose existing primitives and follow
  coss UI's design and interaction patterns, using the dashboard's shared tokens and sizes.
- **The dashboard looks and behaves like Billete's.** Follow
  [the dashboard design guidelines](apps/dashboard/DESIGN.md), which mirror Billete's
  (`billete/apps/dashboard/DESIGN.md`): same tokens, primitives, shell (268px sidebar, no header,
  search beside the logo, operator at the foot) and page anatomy. Before adding a screen, study the
  existing ones and Billete's equivalent; a screen that would look out of place in Billete is wrong.
- **Check parity against Billete running, not against memory or the docs.** Before calling a screen
  done, open Billete's equivalent at the same viewport and theme (desktop and phone, light and dark)
  and compare them side by side: control sizes, paddings, gaps, radii, icon choices, label case,
  header and toolbar layout, empty and loading states. When the two disagree, port Billete's
  component or classes rather than approximating them.
- **Every clickable or editable element is at least 36px tall** on every screen size (buttons,
  inputs, selects, menu and option rows, tabs, toggles); prominent ones are 40–44px. The primitives
  encode it; never shrink a control below 36px. Page and toolbar controls use the default size.
- **Less text.** One short description per panel, labels without repeated units, human labels for
  enum values, no help that explains internals. Numbers never sit empty or go negative: ceilings
  use `LimitField`, where 0 means unlimited. Fields the system can derive are filled in for the
  operator (the public model follows the upstream model until renamed).
- Tokens are blue for input and orange for output in every chart and theme (`--chart-input`,
  `--chart-output`). Date ranges use `RangeFilter` (presets + calendar), never a select of periods.
- Scrolling inside the page (wide tables, payloads, chart data) uses coss's `ScrollArea`, never
  the native scrollbar. Prefer coss particles for blocks; efferd, blocks.so and 7ovr inspire which
  blocks to build, never their visual design.
- **Dialogs only for short forms (six fields or fewer), confirmations and show-once secrets.**
  Longer editors are pages (`/models/new`, `/models/[deployment]`, `/keys/new`): Breadcrumbs →
  PageHeader → one `Panel` per group of fields → `FormActions`. Records are inspected on their own
  pages with real URLs (`/logs/[id]`), never in a modal or side sheet; table rows that have a page
  link to it (`DataTable rowHref`).
- Creation selects for providers, models and roles start with a placeholder and require an explicit
  choice. Do not select the first available item. Editing preserves the stored selection; filters
  and optional settings may use meaningful defaults such as "All" or "Never".
- Put required credentials directly in the form flow. Avoid decorative fieldsets and copy about
  encryption, validation or adapter internals. Keep help that changes a decision, such as leaving
  a credential blank to preserve it. Explain permissions next to the role selector, not in a page banner.
- On a form page, required panels come first and optional groups follow in their own panels. A
  required field's label ends in an asterisk, drawn from the control's `required`; optional fields
  carry no mark. Settings most people never touch go in one closed *Advanced options* section at the
  end (`CollapsedPanel`), which says how many are set and opens by itself when one has an error.
  Required fields never go inside it, and a form has at most one.
- Choose charts by the question: areas for activity over time, lines for latency, bars for interval
  volumes or category comparisons, and stacked meters (one bar split by share) for the parts of one total. Never
  stack overlapping subsets (cache writes, reasoning) or mix units on one axis. Missing measurements
  stay missing, never zero; show units, UTC intervals, exact values and readable legends.
- Compare time series from a shared zero baseline: each curve's height must match its own tooltip
  value, not a cumulative sum. Verify the rendered scale with strongly unequal series.
- Use the shared chart components and distinct chart color tokens in both themes. Neutral surface
  colors are not a chart palette. Support keyboard access, narrow screens and reduced motion.
- Chart layouts respond to their container width, not just the viewport. Verify narrow cards in a
  wide window; labels, exact values and percentages must stay visible without horizontal overflow.
- Donut segments form a continuous whole: no decorative gaps. Colored legend entries must have a
  visible segment; omit zero categories from a nonzero distribution and keep missing values explicit.
- Skeletons mirror the current component's count, breakpoints, padding, control heights and shape.
  Update them with layout changes. Audit keeps its server pagination and visible result count,
  including one-page results and empty pages with an offset that can be navigated back from.

### Documentation

The docs live in `docs/` (English `name.mdx`, Spanish `name.es.mdx`, navigation in `meta.json` and
`meta.es.json`; a `(group)` folder never appears in a path). This repository publishes no docs site:
the gateway serves `GET /docs/export.json` (unauthenticated, cacheable, ETag) and boelabs.com renders
it at `boelabs.com/docs/ai-gateway`. Contract v1, shared by every Boelabs product — change it only
together with boelabs.com:

```json
{
  "schema": 1, "product": "ai-gateway", "generatedAt": "<ISO>", "apiVersion": null,
  "defaultLocale": "en", "locales": ["en", "es"],
  "openapi": "<raw URL of apps/api/openapi.yaml on main>",
  "assetsBase": "<raw URL of docs/ on main>",
  "meta": [{ "dir": "(docs)/(get-started)", "locale": "en", "data": {} }],
  "pages": [{ "path": "quickstart", "locale": "es", "file": "(docs)/(get-started)/quickstart.es.mdx",
              "frontmatter": { "title": "…", "description": "…" }, "mdx": "<body, no frontmatter>" }]
}
```

`path` is the public slug (route groups dropped, `index` is `""`); `dir` keeps the real folder. One
entry per page and language; `draft: true` pages are left out; the MDX is the file as written.
Builder: `apps/api/src/docs/export.ts`.

**A new or edited page uses only components boelabs.com supports:** `<Callout type? title?>`,
`<Tabs items>` with `<Tab value>`, `<Steps>` with `<Step>`, `<Cards>` with `<Card title href>`, and
fenced code blocks that name a language (`text` when nothing else fits). No `import`/`export` in
MDX. Internal links are `/docs/<path>` in both languages (boelabs.com localizes them) and must reach
an existing page and heading. Anything else needs boelabs.com support first. The tests in
`apps/api/src/docs/` enforce all of it, plus translation pairs and `meta.json` coverage.

## 5. Architecture — keep the layering intact

```
contracts/  → public request/response shapes (OpenAI, Anthropic)
core/       → provider-agnostic canonical hub (the "unified" format)
adapters/   → upstream provider protocols (one dir per provider, each with its catalog.json)
endpoints/  → HTTP handlers (+ endpoints/runtime/ for shared per-request plumbing)
```

Adapters translate **to/from** the canonical format and must **never leak provider-specific fields
into `core`**. The canonical vocabulary is fixed — see the
[glossary](docs/(api)/(reference)/glossary.mdx).

Chat request path: endpoint → canonical request → `router/` picks a deployment (strategy, cooldowns,
fallbacks; per-deployment latency/throughput state in `router/state.ts`) → `gateway/` executes
against the adapter. Model metadata (capabilities, limits, reasoning spec, pricing) resolves from
`catalog/` + `profiles/`; per-parameter support is enforced by
`endpoints/runtime/parameterPolicy.ts` according to the operator's `unsupportedParameterStrategy`
(`drop`/`error`/`allow`).

## 6. Database & migrations (Drizzle)

`apps/api/src/db/schema.ts` is the source of truth. Change it, then:

```bash
bun run --filter @boelabs/ai-gateway-api db:generate   # drizzle-kit, emits a migration
bun run --filter @boelabs/ai-gateway-api db:migrate    # applies pending
```

- Migrations are **forward-only** — never edit an applied migration; add a new one.
- **Every migration must also work against the previous release.** A deployment overlaps the two:
  the migration job runs while the old gateway is still serving, and a rolling update keeps both
  versions live for a while. So a rename or a drop is three changes, not one — add the new column
  and write to both, then ship the code that reads it, then drop the old one in a later migration.
  A migration that breaks N−1 is an outage, not a schema change. See
  [Rollouts](docs/(docs)/(operate)/rollouts.mdx).
- Historical migrations contain hand-tuned DDL and stay immutable even after a later migration
  removes the structure; snapshots describe the schema at each point in time.
- `pgEnum`s must be **`export const`** or drizzle-kit won't emit their `CREATE TYPE`.
- **An index on a large table** (`gateway_operations`, `upstream_attempts`, `payload_samples`, …) is
  not declared in `schema.ts`: add one file to `src/db/migrations-concurrent/` holding a single
  `CREATE INDEX CONCURRENTLY IF NOT EXISTS`. The runner builds those after the regular migrations,
  outside a transaction, and rebuilds one left INVALID by an interrupted build.
- `src/db/migrations/**` is excluded from Biome (drizzle owns its formatting).

## 7. Adding a provider or model

A new provider touches **four** files: the adapter `index.ts`, its `catalog.json`,
`PROVIDER_REGISTRATIONS` in `src/adapters/index.ts`, and the list in `scripts/validate-catalog.ts`
(forget the last and CI never validates the new catalog). Step by step:
[model catalog → Adding catalog entries](docs/(docs)/(providers)/model-catalog.mdx#adding-catalog-entries).

Catalog entries are **deliberately minimal**: only `operations` and `pricing` (what the runtime
consumes) plus `deprecated`, `notes`, and `needsHumanReview`. The loader rejects unknown fields — do
not add descriptive metadata (names, lifecycle dates, modality lists, provenance); it was removed on
purpose.

**Catalog sync.** `apps/api/src/catalog/sync/` (CLI: `catalog:sync[:verify]`) is a
**report-only** tool — it never writes to any `catalog.json`. It cross-references Vercel AI Gateway
and OpenRouter (plus models.dev for enrichment) and writes
`apps/api/.source/catalog-sync/REPORT.md` + `report.json` (gitignored): drafted entries for new
models, stale pricing/context/limit essentials, models no longer listed upstream, and numeric
conflicts between sources. The aggregators never list Azure deployment ids, so it also compares
Microsoft's own model list with both Azure catalogs (`src/catalog/sync/azureListing.ts`); an id
AI Gateway cannot serve is listed in `AZURE_LISTING_UNSERVED` with its reason. The report is a worksheet, not a source: every value applied to a
catalog is verified against the provider's own docs. `--mode verify` exits non-zero when the report
is non-empty.

**The catalog agent.** A scheduled cloud agent applies the sync twice a day (10:00 and 22:00
America/Caracas): it researches new models and deprecations on the providers' own pages, edits the
catalogs, opens a `chore/catalog-sync-*` pull request and squash-merges it when CI is green. Its
procedure and limits are in [the catalog agent runbook](apps/api/src/catalog/sync/RUNBOOK.md),
which also applies to anyone syncing catalogs by hand. Its merge gate is `catalog:guard`: only
`catalog.json` files may change, no model may disappear from a hand-maintained catalog, no
deprecation may be undone (all three block). A price that moves by 1.5x or more, or disappears, leaves
the pull request open for a human. So does any id on Microsoft's Azure list that is neither in a
catalog nor in `AZURE_LISTING_UNSERVED`, an unreadable list, and any edit to that unserved list (the
one non-catalog change a sync may make).

Reasoning specs are a special case: no source expresses *how* a model controls reasoning
(`ReasoningSpec.kind`/`levels`/`budgets`), so drafts built from models.dev carry
`needsHumanReview: [...]`, and `scripts/validate-catalog.ts` **fails the build** while any entry has
a non-empty marker. Verify against the provider's docs and clear it before merging.

Vercel's adapter catalog is the deliberate exception: `scripts/vercel-catalog-sync.ts`
deterministically generates `src/adapters/vercel/catalog.json` from Vercel's public `/v1/models`.
Use `catalog:sync:vercel` for a candidate, `:write` to update the snapshot, `:verify` for drift.

## 8. Git workflow

### Before you start — every task

Do this before reading code for a change, not after writing it:

1. **Look at the checkout.** `git status` and `git branch --show-current`. Uncommitted work you did
   not make belongs to someone: never discard, stash or overwrite it; ask.
2. **Sync with `main`.** `git fetch origin`, then:
   - on `main`: `git pull --ff-only origin main`;
   - on a feature branch that continues the task: merge `origin/main` into it (`git merge
     origin/main`) and resolve conflicts before going on;
   - otherwise switch to `main`, pull, and branch from there.
3. **Check what is in flight.** `gh pr list --state open`. Do not duplicate or collide with an open
   pull request; if yours would touch the same files, say so before starting. The catalog agent
   (§7) rewrites `apps/api/src/adapters/*/catalog.json` twice a day, so pull again right before
   editing a catalog, and expect to merge `main` again before yours lands.
4. **One task, one branch,** in the main checkout. No git worktrees.

### Branches

Branch off up-to-date `main`, named for the change — never for the tool that made it:

```
feat/responses-image-detail      good
fix/cooldown-reset-on-success    good
docs/routing-fallbacks           good
codex/…  claude/…  ai/…          forbidden
```

### Commits

Imperative mood, one line, no trailing period, no scope theater. Conventional Commit prefixes are
welcome but not required. A body is only for context the subject can't carry (why, trade-offs,
follow-ups) — keep it to a few lines. No agent attribution of any kind (see §1).

```
Default Responses image detail to auto
Fix cooldown reset on success
```

### Pull requests

- **Always use the template, for every pull request you open or update.** The body is built from
  [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md): keep its sections (Summary,
  Linked issue, Type, Checklist, Notes for reviewers), their headings and their order. Write the body
  to a file and pass it with `gh pr create --body-file <file>` (or `gh pr edit <n> --body-file <file>`).
  Never use `--body` with a free-form text.
- **Linked issue.** Write `Closes #<n>` for the issue the change implements. Only a maintainer may write
  `N/A` instead, with a reason. A contributor's pull request needs an issue labeled `accepted`
  (see [CONTRIBUTING.md](CONTRIBUTING.md#how-contributions-work)).
- Tick exactly one type. Tick only checklist boxes that are actually true; delete lines that do not
  apply rather than leaving them ambiguous.
- The **PR policy** check must pass. If it fails, fix the body and push no workaround — do not
  remove the check, rename a section, or merge around it.
- Keep the body short. Two to five sentences of summary is the target.
- Keep unrelated formatter churn out of the diff: `bun run format` may reorder imports in untouched
  files (pre-existing drift) — restore those from the base branch.

### Releases

A release is a `v<semver>` tag on a commit of `main` whose CI passed, and it is **the only thing
that deploys production**. It publishes both images — gateway and dashboard — at **the same
version**, even when only one of them changed. That is deliberate: the dashboard's API client is
generated from the gateway's `openapi.yaml`, so independent version numbers would create a
compatibility matrix somebody has to maintain, and republishing an unchanged image costs nothing.

Merges accumulate on `main` until someone tags it. [`release.yml`](.github/workflows/release.yml)
verifies the tag and builds the images; a stable tag then runs
[`deploy-production.yml`](.github/workflows/deploy-production.yml), which moves the `production`
registry tag that every Coolify resource runs, deploys, and moves it back if the deployment fails. A
prerelease tag (`v1.2.3-rc.1`) publishes images only. After a successful deploy, `release.yml` asks
boelabs.com to refetch the docs (`DOCS_REVALIDATE_SECRET`; best effort, never fails the release).
Rolling back is running *Deploy production* with an earlier version. See
[Rollouts](docs/(docs)/(operate)/rollouts.mdx#releasing-and-deploying-from-ci).

CI publishes `sha-<commit>` and `main` for commits of `main` only — the registry is public, and a
feature branch has no business leaving a package behind. Every other branch still builds the images,
so a broken Dockerfile fails on the pull request. `latest` and the semver tags belong to
`release.yml` alone, and `production` to `deploy-production.yml`.

Agents never create a tag or a release unless a person asks for that specific release.

### Merging — the hard rule

Merging to `main` does not deploy, but `main` is what the next release ships. **Never merge to `main`
while CI is not green.** Two rulesets protect `main`; their source is in
[`.github/rulesets/`](.github/rulesets/):

- **Protect main** — nobody can bypass it: pull request required, squash only, linear history,
  review threads resolved, the three CI jobs in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
  green (*Lint, typecheck & unit tests*, *Integration tests*, *Build container images*), and *PR
  policy* green ([`.github/workflows/pr-policy.yml`](.github/workflows/pr-policy.yml)).
- **Require review on main** — one approval from a code owner. Maintainers (organization owners,
  repository admins, the maintain role) bypass it.

**A maintainer's pull request needs no approval and no permission to merge.** When you work under a
maintainer's account, merge the pull request you opened for their task as soon as it is green. Do not
ask first:

```bash
gh pr checks <number> --watch                                 # wait for all checks
gh pr view <number> --json mergeable,reviewDecision           # MERGEABLE; REVIEW_REQUIRED is fine
gh pr merge <number> --squash --admin                         # --admin skips the approval only
```

`--admin` skips only the approval rule. GitHub still refuses the merge while a required check is red
or pending or a review thread is open, because *Protect main* has no bypass. Two limits:

- **A contributor's pull request** (opened from outside the maintainer team) is never merged with
  `--admin` and never approved by an agent. It waits for a maintainer's review.
- **Auto-merge is not used.** Merge explicitly once the checks are green.

If a check fails, fix the branch and push — do not re-run to get a lucky pass, do not merge around
it, do not ask for the protection to be lifted.

### After a merge — clean up, always

Immediately after a squash-merge, return to a clean local state:

```bash
git checkout main
git pull --ff-only origin main
git remote prune origin
git branch --merged main | grep -vE '^\*|^\s*main$' | xargs -r git branch -d
```

Squash-merged branches don't register as merged, so also delete the branch you just landed
(`git branch -D <branch>`) and any other local branch whose PR is closed or merged — verify with
`gh pr list --state merged --limit 20` before deleting anything you didn't open. Never delete
`main`, and never force-delete a branch with unpushed work.

## 9. Live environments

Hosts, credentials, and runbooks for the environments we operate are **not in this repository**.
They live in `AGENTS.local.md`, which is gitignored — read it before touching a live environment,
and never quote or paste its contents into a commit, PR, issue, or any other shared artifact.

Regardless of environment: secrets are **used, never displayed**. Load them into a command's
environment or send them as headers; do not read, print, echo, log, or summarize a value. `.env*`
files stay out of git except the committed `.env.example` templates.

## 10. Things that will bite you

- **The api runs on Bun by design; the dashboard does not depend on it.** The api serves with
  `Bun.serve` (http/bunServer.ts), stores objects with `Bun.S3Client` and hashes with
  `Bun.password`, each chosen over an npm dependency after measuring (Bun.serve: about 2x HTTP
  throughput, +40% SSE and ~25 MB less RSS than `@hono/node-server` + `ws`). Reach for a `Bun.*`
  API in the api when it replaces a dependency or a measurable cost; keep everything else on web and
  Node APIs so the code stays portable. The dashboard is a Next.js app: application code there uses
  web and Node APIs only, and `Bun.*` belongs in its tests and dev scripts.
- **Neither app may carry configuration into its image.** No build arguments for hostnames, no
  `NEXT_PUBLIC_*`, and nothing read from `process.env` at module scope — a value captured when a
  module is first evaluated can be captured during a Next prerender and baked into the build. Read
  it per request instead (`apps/dashboard/src/shared/config/server.ts`). One image, promoted between
  environments; a hostname change is a restart, not a rebuild.
- **The dashboard's client/server boundary is load-bearing.** `src/shared/api/client.ts` reads the
  visitor's cookies through `next/headers`, so importing it from a `"use client"` module is a build
  error. Each feature is therefore split three ways, and a change that crosses the boundary in the
  wrong direction fails the build rather than misbehaving quietly:

  | File | Runs | May be imported by |
  |---|---|---|
  | `features/<f>/common.ts` | either | anything — types and pure helpers only |
  | `features/<f>/api.ts` | server | Server Components and `actions.ts` |
  | `features/<f>/actions.ts` | server (`"use server"`) | anything, including Client Components |

  Two consequences worth knowing before you hit them. A Server Component **cannot read a runtime
  value out of a `"use client"` module** — it gets a client reference, not the value — which is why
  table headers and tone helpers live in `common.ts`. And a Server Action must **return** its
  failure rather than throw it (`shared/lib/action.ts`), because a production build replaces a
  thrown error's message with a generic one and the gateway's message is the whole point.

- **Nothing session-scoped is cached.** `cacheComponents` is on, so every page renders a static
  shell and streams its data into it. The only `'use cache'` in the app is the public model catalog
  (`features/playground/catalog.ts`), which is unauthenticated. Anything reading `cookies()` — which
  is every gateway call — must sit behind a `<Suspense>` boundary, and anything reading the clock
  before it needs `await connection()` first or `next build` will refuse to prerender the shell.
  Read the URL on the server (each page has a zod schema) and pass the result down as props;
  `useSearchParams()` in a control pulls it out of the shell on every cold load.

- **The dashboard's generated files.** `src/shared/api/schema.d.ts` is generated from
  `apps/api/openapi.yaml` (`bun run --filter @boelabs/dashboard api:types`) — regenerate it in
  the same change that alters the admin API. `.next/types` is written by `next typegen`, which the
  dashboard's `typecheck` script runs first; `apps/dashboard/AGENTS.md` is rewritten by `next dev`
  and points at version-matched docs in `node_modules/next/dist/docs`. Read those before reaching
  for a Next API — this is not the Next.js most training data describes.

- **UI components live in `apps/dashboard/src/components/ui`** and use Base UI primitives. They are
  the app's own kit, not a package: import them as `#/components/ui/<component>`. They must not
  import dashboard features.

- **Bun's TLS rejects self-signed Postgres/Redis certificates** (e.g. databases exposed on a raw
  Coolify/Dokploy port). Use a private network without TLS, or a public-CA certificate.
  See [Troubleshooting](docs/(docs)/(operate)/troubleshooting.mdx).
- **Background jobs run in-process**, not via cron: operation retention/reconciliation,
  `response_states` GC, extension reloads, and video polling/asset GC.
- **Integration tests** (`tests/integration/*.integration.test.ts`) need a real Postgres + Redis and
  run **one process per file** via `scripts/run-integration.ts` — they assume per-file isolation, and
  a shared `bun test` process leaks connections between files. They skip cleanly without the infra.
- **CI's lint gate is exactly `bun run check` from the repo root** — whole repo, same flags. A
  path-scoped `biome check <paths>` on the files you edited misses the ones your change regenerated
  or serialized, and those are what fail in CI.
