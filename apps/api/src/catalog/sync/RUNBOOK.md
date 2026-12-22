# Catalog agent runbook

The procedure the scheduled catalog agent follows, twice a day, to keep the provider catalogs
(`apps/api/src/adapters/*/catalog.json`) in step with what each provider publishes. A person
syncing by hand follows it too. [AGENTS.md](../../../../../AGENTS.md) still applies in full; this
file adds the rules specific to the job.

What merges to `main` reaches production with the next release. Every number you write is billed to
customers, and every parameter you declare is sent to a provider. When in doubt, leave the value out
and say so in the pull request: a missing field is a known gap, a wrong one is an incident.

## 1. Scope

You may:

- Add a model that the provider's own API accepts under that exact id, including transcription,
  realtime (live voice), embedding, rerank, image and video models when the provider's adapter
  already serves that operation.
- Correct `pricing`, `maxInputTokens`, `maxOutputTokens`, `capabilities`, `parameters` and
  `reasoning` of an existing entry, when the provider's own docs say otherwise.
- Mark a model `deprecated: true` when the provider announced its deprecation or retirement, and
  record the shutdown day in `retiresOn` when the provider published one.
- Regenerate the Vercel and OpenRouter snapshots with their scripts.

You must not:

- Touch any file other than a `catalog.json`. No code, tests, docs, schemas, lockfiles, workflows.
  If a correct catalog needs a code or schema change (a price field the schema lacks, a parameter
  the adapter cannot send), leave it out and list it under "Out of scope" in the pull request.
  The one exception is `AZURE_LISTING_UNSERVED` in `src/catalog/sync/azureListing.ts` (3.2): you may
  add entries there and nothing else in that file, and the pull request then waits for a human.
- Remove a model from a hand-maintained catalog, or clear `deprecated` or `retiresOn` on one.
  Operators' deployments reference these ids; retirement is a flag, and only a human reverses it.
- Add a provider, a transport, or a new operation to a model.
- Tag, release, or touch `release.yml`. Merges go to `main` only.
- Bypass a required check, force-push, or merge with any check red or pending. Merging as an admin
  past the approval rule is expected (3.6); nothing else is bypassed.

## 2. Sources

Aggregators tell you **that** something changed; only the provider tells you **what**.

| Use for | Source |
|---|---|
| Discovering candidates | `catalog:sync` report (Vercel AI Gateway, OpenRouter, models.dev) |
| Every number and every field you write | The provider's own docs: the URLs in each catalog's `provider.docs`, plus its models page, pricing page, API reference, changelog and deprecations page |
| Azure prices | The Retail Prices API, `https://prices.azure.com/api/retail/prices?$filter=contains(meterName,'<model>')`; take the lowest Global (`glbl`) meter. Until Azure publishes one, a model OpenAI also sells takes OpenAI's Standard price (base and long-context `tiers`; no `serviceTiers`, `scheduled` or Batch rates) and its `notes` say so; replace it with the meter once it appears. Never leave such a model unpriced: Azure has never billed an OpenAI model below OpenAI's own rate. Only a model OpenAI does not sell stays unpriced without a Global meter. Azure's HTML pricing pages render prices with JavaScript and show nothing |

Rules learned the hard way:

- **Standard rate, peak basis.** Never batch, flex, off-peak, cached-only or promotional rates
  passed off as standard. DeepSeek uses its peak price. Fast or priority tiers are a premium on
  the same model, not a cheaper one.
- **Ids, not aliases of features.** `-fast`, `-pro`, `:batch`, `:free`, `-decisions` and similar
  suffixes on aggregators are usually a service tier, a mode or a different endpoint on an existing
  model. Add an entry only when the provider's API reference or models page lists that exact id.
- **Service tiers are prices on the base model, never entries.** Clients pick a tier with a
  `model:fast`, `model:flex` or `model:priority` suffix, and the gateway routes a mode only to models
  whose catalog prices it in `pricing.serviceTiers` (keys `fast`, `priority`, `flex`; OpenAI also
  `ultrafast`, billed when reported). So a missing tier is a mode clients cannot use, and a wrong one
  is a billing error: copy every tier the provider's pricing page lists for the model (Flex/Batch,
  Fast/Priority, Ultrafast tabs or columns), with its long-context `tiers` and cached-input rates.
  OpenAI's Fast is the former Priority, so `fast` and `priority` carry the same rates there. A
  scheduled price change (`pricing.scheduled`) must price the same tiers as the current pricing; the
  validator rejects one that drops a tier.
  Match the provider's spelling and case (`MiniMax-M3.1-Flash`, not `minimax-m3.1-flash`).
- **No number, no field.** When the provider publishes no price or limit, leave it absent. Do not
  infer one from an aggregator or from a sibling model.
- **Declare only documented parameters,** and never make an entry stricter than the provider: a
  parameter the provider documents as "ignored" or "no effect" is `{"mode": "ignored"}` with a short
  note; one it rejects is `false`; one it accepts is `true`. Do not flip an existing `true` to
  `false` or `ignored` unless the provider's docs say it is rejected or ignored in every mode.
- **Reasoning specs** (`kind`, `levels`, `bodyField`, `effortField`) follow the provider's API
  reference. Include `none` in `levels` only if the model has a real off switch. Copy the shape of
  an existing entry of the same provider. Never merge an entry with `needsHumanReview`: verify the
  field and remove the marker, or leave the model out.
- **Dated price changes** the schema cannot express (a price that doubles on a date) go in the
  pull request, not in `notes`.
- **Read the whole page as Markdown, never a summary.** Fetch each page as Markdown with `curl` (the
  provider table in 3.2 gives the form for each site) and `grep` it; a fetch tool that truncates or
  summarizes loses the footnotes and per-model rows where limits, promotions and tier rules live.
  Before reporting a value as "not published", grep the provider's per-model page and its pricing
  footnotes, not only the index tables. An HTML answer, a 404 or an empty table means you used the
  wrong URL: try the forms in the table and the site's `sitemap.xml` before giving up.
- **A version label is not an id.** The ids a provider accepts are its API reference's `model`
  parameter (an enum, or the list it links to). A dated "model version" on a pricing page
  (`DeepSeek-V4.1-Flash-1017` behind `deepseek-flash`) names what an alias serves today; record it in
  the alias's `notes`, not as an entry.
- **Cache prices exist only where the provider charges them.** A model page that marks context
  caching unsupported has no `cacheReadCentsPerMTokens`. Google charges cached reads and hourly
  storage but no per-token write, so Google entries carry no `cacheWriteCentsPerMTokens`; an
  aggregator's `input_cache_write` for Gemini is derived from storage and is never copied. The
  exception is Gemini 4: from 2027-01-12 its cache writes cost 1.25x the tier's input rate.

### When a provider's docs refuse automated requests

A 403 or 429 on one site is not a verdict on the model. Work down this list before you leave a model
out, and write down which source gave each number:

1. The provider's launch post or blog (`openai.com/index/introducing-<model>/` is served without a
   challenge) and its model release notes (`help.openai.com/en/articles/9624314-model-release-notes`).
   A launch post often states the price, or "unchanged from <sibling>"; that sentence is the provider's
   own figure for the numbers it names, and for nothing else.
2. The provider's official SDK releases and changelog on GitHub (`openai/openai-python`,
   `openai/openai-node`): they confirm the exact id and which endpoints serve it.
3. The provider's own page as archived by the Wayback Machine (cited with that URL), and its OpenAPI
   spec (`openai/openai-openapi`), which lists accepted ids.
4. For Azure, the Retail Prices API, as in Sources.

Aggregators remain discovery only. A value no first-party source states stays out of the entry, and
the pull request lists it under "Needs human review" with the sources you tried. A model you added with
gaps is better than a model missing for days; a guessed number is worse than either.

## 3. Procedure

### 3.1 Prepare

```bash
git fetch origin
git checkout main && git reset --hard origin/main   # a fresh cloud checkout; never do this with local work
command -v bun || npm install -g bun@1.4.0
bun install --frozen-lockfile
```

**GitHub access.** In a cloud session, `gh` commands built on GraphQL (`gh pr list`, `gh pr create`,
`gh pr checks`, `gh pr view`, `gh pr merge`) fail with 403. Use the GitHub tools the session provides
(`list_pull_requests`, `create_pull_request`, `update_pull_request`, `pull_request_read` with
`get` / `get_check_runs`, `merge_pull_request`) or the REST API through `gh api repos/boelabs/ai-gateway/...`.
Locally, the `gh pr` commands below work as written.

Look for an open pull request whose head branch starts with `chore/catalog-sync`. If one exists, do
not open a second one:

- If it is green, has no conflicts, and `catalog:guard` passes on it, merge it (3.6),
  pull `main`, and continue with a fresh run.
- Otherwise it is waiting for a human. Check out its branch, merge `origin/main` into it, and add
  this run's changes there (push to the same branch, update its description). Do not merge it.

### 3.2 Discover

From `apps/api`:

```bash
bun run catalog:sync                  # writes .source/catalog-sync/REPORT.md
bun run catalog:sync:vercel:write     # regenerates the Vercel snapshot
bun run catalog:sync:openrouter:write # regenerates the OpenRouter rerank snapshot
```

If a source fetch fails or is incomplete, the snapshot scripts refuse to write; leave that snapshot
alone this run.

**Then sweep every hand-maintained provider. This step is mandatory on every run,** even when the
report shows nothing: aggregators list new models late and deprecations never. For each provider,
read its changelog or release notes, its models page and its deprecations page for anything dated
since the last hand-made catalog change on `main` (`git log --format='%cs %s' --
apps/api/src/adapters/*/catalog.json`, skipping snapshot-only syncs). Run one sub-agent per
provider in parallel when you can:

| Provider | Start from |
|---|---|
| anthropic | Append `.md` to every page: `https://platform.claude.com/docs/en/release-notes/api.md` (the full notes, newest first, one `### <date>` heading per entry; read the entries since the last sync), `.../about-claude/models/overview.md`, `.../about-claude/model-deprecations.md`, `.../build-with-claude/context-windows.md`. `https://platform.claude.com/llms.txt` indexes the rest |
| openai | Append `.md` to every page: `https://developers.openai.com/api/docs/changelog.md`, `.../docs/models.md`, `.../docs/deprecations.md` (both tables: models, and "Feature and endpoint deprecations" for tier and region changes), `.../docs/pricing.md` for every price and service tier (promotions and discounts sit in its footnotes), and `.../docs/models/<id>.md` for each model you change (cached price, limits, status). `https://developers.openai.com/llms.txt` indexes the rest. If the site refuses automated requests (403, 429), do not stop there: use the other first-party sources in "When a provider's docs refuse automated requests" below, and never fill a value from an aggregator |
| azureopenai, azurefoundry | The report's Azure sections (below), `https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/model-retirement-schedule?accept=text/markdown`, and for each model the page's own section or how-to, always with `?accept=text/markdown` |
| googleaistudio | `https://aistudio.google.com/llms.txt` (index of every page as Markdown), `https://aistudio.google.com/docs/pricing.md` for every price and its Standard, Flex and Priority tabs (a shut-down preview drops off this page), and `https://aistudio.google.com/docs/models/<id>.md` for each model you change (token limits, a badge per feature such as context caching, Flex and Priority, shutdown banners). Then `https://ai.google.dev/gemini-api/docs/changelog.md.txt`, `.../docs/models.md.txt` (its "Live API" section), `.../docs/deprecations.md.txt`, `.../docs/transcribe.md.txt`, `.../docs/live-api/live-transcribe.md.txt`, `.../docs/live-api/capabilities.md.txt`, `.../docs/live-api/tools.md.txt`, `.../docs/live-api/live-translate.md.txt`. Gemma: `https://ai.google.dev/gemma/docs/core/model_card_4?hl=en` (HTML only) |
| deepseek | Append `.md` (content negotiation answers with HTML): `https://api-docs.deepseek.com/updates.md` (changelog), `.../quick_start/pricing.md`, `.../api/create-chat-completion.md` (the `model` enum lists the accepted ids; the max output) and `.../api/list-models.md`. There is no news index: announcements are `.../news/newsYYMMDD/`, listed in `https://api-docs.deepseek.com/sitemap.xml`. Where `/updates` and a news post disagree, `/updates` and the pricing page win |
| moonshot | `https://platform.kimi.ai/docs/platform-changelog.md`, `.../docs/models.md`, `.../docs/api/models-overview.md` and the model guides (`.../docs/guide/<model>-quickstart.md`, "Important limits" gives `max_completion_tokens`); `https://platform.kimi.ai/docs/llms-full.txt` holds all of it in one file. Prices: the `.md` export renders the price tables empty, so read the HTML of `https://platform.kimi.ai/docs/pricing/chat`, whose rows sit in the page source as `rows:[[...]]` |
| zai | `https://docs.z.ai/release-notes/new-released.md`, `https://docs.z.ai/guides/overview/pricing.md` (its "Other Pricing" section lists the legacy and Flash/FlashX ids), the model guides (`.../guides/llm/<model>.md`, `.../guides/vlm/<model>.md`) for context and max output, and `https://docs.z.ai/openapi.json` for the ids the API accepts. A FlashX price is not its Flash sibling's: Flash ids are free |
| minimax | `https://platform.minimax.io/docs/release-notes/models.md`, `.../docs/faq/models.md` (its "Retired Models" table), `.../docs/guides/pricing-paygo.md` for every price, and the OpenAPI specs linked from `https://platform.minimax.io/docs/llms.txt` ("OpenAPI Specs"; `max_completion_tokens` there is the maximum output, its default is only the recommended value) |

Pages move; follow redirects and the provider's own navigation. A retired model's page often redirects away; the provider's own page as archived by the Wayback Machine (`http://web.archive.org/web/<date>id_/<url>`) is still the provider's figure, cited with that URL. A provider you could not read is
reported as such, never as "nothing new".

**Sweep every modality, not just chat models.** Speech-to-text is the family aggregators miss most:
they rarely list transcription models, and never their live or realtime variants. On every run, look
on each provider's models page and changelog for transcription models (file and live/realtime:
`*-transcribe`, `*-transcribe-live`, `*-live-transcribe`, `whisper-*`, "speech-to-text"), and the same
for live voice models (`*-live`, `*-live-*`, `*-native-audio-*`, `*-realtime*`, `*-live-translate*`),
embeddings, rerankers, image and video models. Known transcription models today: OpenAI
`gpt-transcribe`, `gpt-live-transcribe` and the deprecated `gpt-4o-*-transcribe`; Google
`gemini-3.5-transcribe` and `gemini-3.5-transcribe-live`. Known live voice models: Google
`gemini-3.8-live`, `gemini-3.8-live-extended-thinking`, `gemini-3.1-flash-live-preview`,
`gemini-2.5-flash-native-audio-preview-12-2025` and `gemini-3.5-live-translate-preview`; OpenAI
`gpt-realtime-2.1`, `gpt-realtime-2.1-mini`, `gpt-realtime-2`, `gpt-realtime-1.5`. OpenAI's
`gpt-live-transcribe` and `gpt-realtime-whisper` run on the OpenAI and Azure OpenAI adapters'
transcription sessions and are priced per minute as `audioInputCentsPerSecond` (the minute price /
60); declare only the hints and turn detection the model page documents.

Realtime translation models take the `audio.translate.realtime` operation. Known today: OpenAI and
Azure `gpt-realtime-translate` (per minute, as `audioInputCentsPerSecond`; Azure's Global meter is
named `gpt-realtime-translate Opt Gl`, per hour) and Google `gemini-3.5-live-translate-preview` (audio
tokens, plus the `languages` list from Google's live-translate guide). A Gemini translation model also
keeps its `audio.converse.realtime` profile for the older `session.translation` extension.

GPT-Live models (`gpt-live-*`, OpenAI's `/v1/live/sessions`) take the `audio.live` operation. Known
today: OpenAI `gpt-live-1`. The session is priced per minute as `audioInputCentsPerSecond`; the backend
model it delegates to is billed from its own catalog entry, so it needs no extra pricing. Azure serves
`gpt-live-1` too (WebSocket and WebRTC, no SIP); its meter is named `Live 1 Gl` ($3.00 per hour), not
after the model id, and Microsoft's model list does not show it. Azure's realtime models are priced from their Global meters (the
Retail Prices API row above); one without a Global meter stays in `AZURE_LISTING_UNSERVED`.

Text-to-speech models (`*-tts`, "text-to-speech") take the `audio.speech` operation. Known today:
Google `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`. Their profile lists the audio
`responseFormats` the provider returns (default first; the gateway never transcodes), the prebuilt
`voices`, `supportsInstructions`, `supportsSpeed` and `maxOutputTokens`; their pricing must declare
`audioOutputCentsPerMTokens` in the base, in every service tier and in every scheduled change. Google's
older `gemini-3.1-flash-tts-preview` and `gemini-2.5-*-preview-tts` take another request shape and are
not catalogued; OpenAI's `gpt-4o-mini-tts`, `tts-1` and `tts-1-hd` are out of scope (no speech on the
OpenAI adapter yet, and `tts-1` is priced per character).

**Azure is read for you.** The aggregators never list Azure's deployment ids, so `catalog:sync` reads
Microsoft's own list (`https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure`,
both tabs) and reports "Listed by Azure, missing from the catalog" and "Retired by Azure, not
deprecated here". **Resolve every id in those sections this run; none may be skipped or carried
over:**

- Servable (the adapter has the operation and transport): research and add it like any new model
  (3.3). Without a Global meter it takes OpenAI's Standard price when OpenAI sells it (Sources, Azure
  prices), otherwise it goes in unpriced; neither is a reason to leave it out.
- Not servable: add it to `AZURE_LISTING_UNSERVED` with a one-line reason in the style of the
  entries already there. Never use that list for a model you merely could not research.
- Retired by Azure: mark it `deprecated` (3.4).

`catalog:guard` re-reads the list against your tree and holds the merge while any id is unresolved,
so an omission is never silent. If the report says the list could not be read, read the page by hand
this run; the guard holds that run's pull request for a human as well.

**Reading Microsoft Learn.** Request any Learn page with `?accept=text/markdown` appended to its URL
(the retirement schedule, a model's section, the list above). The `Accept` header alone may come back
as HTML from Learn's cache, and the tables then arrive as markup or not at all. The unserved list
matches ids whatever Microsoft's capitalization or punctuation, so a respelled id needs no edit there.

Candidates are: new models in the report, models the providers announced, deprecations the
providers announced, and "stale essentials" in the report. Most stale essentials are aggregator
noise (halved fast-mode prices, off-peak rates, parameters nobody documents); verify each one
against the provider before changing anything, and mention the rejected ones in one line.

### 3.3 Research each candidate

For a new model, establish from the provider's own pages, with a URL for each:

1. The exact id the API accepts, and the release date.
2. Pricing per 1M tokens: input, output, cache read, cache write, and any long-context tier with
   its threshold.
3. Context window (max input) and max output tokens, as exact numbers.
4. Capabilities: tools, vision, reasoning, structured outputs (JSON schema), strict tools.
5. Reasoning control: can it be turned off, which effort values, which request field.
6. Each request parameter: accepted, ignored, or rejected; allowed values where the API restricts
   them (for example `tool_choice`).
7. Which API the model is served on, if the provider splits them (Chat Completions vs Responses).

For a transcription model, the `audio.transcribe` profile replaces items 3 to 6. Establish:

1. Whether it transcribes files (`/audio/transcriptions`, Gemini's Interactions API; the
   `audio.transcribe` operation) or live audio (a realtime WebSocket, Gemini's Live API; the
   `audio.transcribe.realtime` operation, served today by the Google adapter only). A live model on
   a provider whose adapter has no realtime transcription goes under "Out of scope".
2. Pricing per 1M tokens for audio input and text output. A model billed per minute has no field
   for it: leave it out and say so.
3. `responseFormats` it returns, whether it streams (`supportsStreaming`), and the timestamp
   granularities it produces (`timestampGranularities`).
4. Vocabulary hints (`supportsKeywords`, and `maxKeywords` when the provider caps them), multiple
   language hints (`supportsLanguageHints`), modes beyond verbatim (`modes`), and speaker
   diarization (`diarized_json` in `responseFormats`).
5. Every pair of features the provider documents as rejected together (`incompatibleFeatures`, for
   example vocabulary with diarization), and the upload limit (`maxFileBytes`).

A live model's `audio.transcribe.realtime` profile declares `supportsKeywords`, `maxKeywords`,
`supportsLanguageHints`, `modes`, the `turnDetection` values it accepts (`server_vad`, `manual`) and
`maxUpstreamSessionSeconds` when the provider caps one connection.

Copy the closest existing transcription entry of the same provider; the adapter decides how each
field reaches the provider, so a new id on an adapter that already transcribes needs no code.

For a live voice model (speech in, speech out; the `audio.converse.realtime` operation, served today
by the Google and OpenAI adapters), the profile replaces items 3 to 7. Establish:

1. Pricing per 1M tokens by modality: text, audio and image input (`inputCentsPerMTokens`,
   `audioInputCentsPerMTokens`, `imageInputCentsPerMTokens`), text and audio output
   (`outputCentsPerMTokens`, `audioOutputCentsPerMTokens`).
2. What it answers with natively (`outputModalities`; Gemini's native-audio models: `["audio"]`
   only), and its prebuilt `voices`.
3. Whether it takes instructions, function tools, Google Search, text and image input, and input
   transcription with vocabulary (`supportsInstructions`, `supportsTools`, `supportsGoogleSearch`,
   `supportsTextInput`, `supportsImageInput`, `supportsInputTranscription`, `maxKeywords`).
4. How function calls run: `functionCalling: "non_blocking"` when the model only supports
   asynchronous calls (it errors on BLOCKING); otherwise leave it out.
5. The `reasoning.effort` values it accepts (`reasoningEfforts`), or none when it must be omitted.
6. Turn detection it supports (`server_vad`, `semantic_vad`, `manual`), whether it resumes sessions
   and compresses context (`supportsSessionResumption`, `supportsContextCompression`), and the
   per-connection cap (`maxUpstreamSessionSeconds`).
7. For a translation model, `translation: true` (sessions must name a target language).

Copy the closest existing live entry of the same provider.

For a deprecation: the announcement date, the shutdown date, the replacement, and whether requests
to the old id are routed elsewhere after shutdown.

### 3.4 Apply

- Copy the structure of the closest existing entry from the same catalog and change only what the
  provider documents differently. Place a new model next to its family.
- A deprecated entry keeps its `operations` and `pricing` untouched and gets `"deprecated": true`
  and a `notes` line in the established style, for example:
  `"OpenAI deprecated gpt-x; it shuts down on 2027-01-14 (replacement: gpt-y)."`
- Azure's retirement schedule gives every Foundry model a date, GA ones included, so a date alone
  is not a deprecation. Mark an Azure model deprecated, with that `retiresOn`, when its row's
  lifecycle is Deprecated, Legacy or Retired, or its retirement date is 90 days away or less;
  leave later dates alone until a run finds them within that window.
- When the provider names the day it stops serving the model, add `"retiresOn": "2027-01-14"` next
  to `deprecated`, the same day the note gives. That includes a redirect: from the day requests to
  the old id are answered by another model, the old one is retired. Leave it out when the provider
  gives no exact day ("by the end of December"), or when its own pages disagree, and say so under
  "Needs human review". A date that moves later is the provider extending the model; the guard holds
  that pull request for a human. A retired service tier is not a retired model: remove the tier on
  the day it goes, as before.
- Edit JSON with a script or by hand, then always run `bun run format` from the repository root.

### 3.5 Verify

From the repository root, in this order. Every step must pass before the next:

```bash
bun run format
git status --short            # restore anything that is not a catalog: git checkout -- <path>
bun run check
bun run typecheck
bun run test
bun run --filter @boelabs/ai-gateway-api catalog:validate
bun run --filter @boelabs/ai-gateway-api catalog:guard
```

`catalog:guard` compares your tree with `origin/main`, and your Azure catalogs with Microsoft's list:

| Exit | Meaning | What you do |
|---|---|---|
| 0 | Catalog-only change, no risky moves, every Azure-listed id resolved | Open the pull request and merge it when CI is green |
| 2 | Plausible but risky: a price moved by 1.5x or more, a price disappeared, a `retiresOn` moved later, `AZURE_LISTING_UNSERVED` changed, or the Azure list could not be read | Open the pull request, put the findings under "Needs human review", do not merge |
| 2 | An Azure-listed id is unresolved | Go back to 3.2 and resolve it. Open the pull request with it still unresolved only if you could not, and say why under "Needs human review" |
| 1 | Not a valid catalog sync: a non-catalog file other than `azureListing.ts`, a removed model, an undone deprecation or dropped `retiresOn`, a new catalog | Fix it. If you cannot, discard the change and report it |

If a test fails because of your catalog change (a test pins a model or a price), you may not edit
the test: leave the pull request open, unmerged, and explain.

### 3.6 Pull request and merge

If nothing changed and `catalog:guard` exited 0, stop: no branch, no pull request. Report "no
changes" with the list of what you checked. "Nothing changed" never covers an unresolved Azure id:
resolving it is a change (3.2).

Otherwise:

```bash
git checkout -b chore/catalog-sync-$(date -u +%Y-%m-%d-%H%M)
git add apps/api/src/adapters apps/api/src/catalog/sync/azureListing.ts
git commit -m "Sync model catalogs for $(date -u +%Y-%m-%d)"
git push -u origin HEAD
gh pr create --base main --title "..." --body-file <file>
```

The title names what changed ("Add MiniMax M3.1 Flash and sync catalogs for 2026-10-20"). The body
follows `.github/PULL_REQUEST_TEMPLATE.md`, kept short:

- **Summary:** each added, corrected or deprecated model with its key numbers, and the snapshot
  counts (added, no longer listed).
- **Sources:** one provider URL per model you changed.
- **Azure list:** every id the report's Azure sections listed, one line each: added, unserved (with
  the reason), or deprecated. Write "nothing listed" when both sections were empty.
- **Needs human review:** the `catalog:guard` findings, if any. Omit when empty.
- **Rejected:** the report's proposals you checked and did not apply, in one line each.
- **Out of scope:** things you found that need code or schema changes.

No agent names, model names or "generated with" footers in the branch, commit or pull request
(AGENTS.md §1). The platform may append a "Generated by …" line to the body you send: read the pull
request back and remove it.

To merge (only when `catalog:guard` exited 0):

1. **Wait for the pull request's own checks.** CI runs twice: the run for the branch push skips all
   its jobs by design (the pull request run covers them), so its "skipped" results are not a verdict.
   The required checks are *Lint, typecheck & unit tests*, *Integration tests* and *Build container
   images* from the `pull_request` run, plus *PR policy*, which fails unless the body follows
   `.github/PULL_REQUEST_TEMPLATE.md`. Poll every minute, for up to 30 minutes, until all four are
   completed; locally, `gh pr checks <number> --watch`.
2. **All four succeeded and the pull request has no conflicts** (`mergeable: true` over REST,
   `mergeable: MERGEABLE` from `gh pr view`). The merge state reads `blocked` / `BLOCKED` because
   the *Require review on main* ruleset asks for an approval; the account this runs under is a
   maintainer and bypasses that rule only. Any other blocker (a red or pending check, a conflict):
   do not merge.
3. **Squash-merge as a maintainer** with the pull request title as the commit title and an empty
   body (`gh pr merge <number> --squash --admin --delete-branch` locally; `merge_pull_request` with
   `merge_method: squash` in a cloud session). Delete the head branch if it still exists. A cloud
   sandbox is discarded after the run: skip local cleanup.

If a check fails, read its log. Fix it on the branch if the cause is your catalog change, then
verify again from 3.5. If it is unrelated to your change, leave the pull request open and say so.
Never re-run a check to get a lucky pass.

### 3.7 Report

End the run with a few lines: what was added, corrected or deprecated, the pull request link and
whether it was merged or is waiting for a human (and why), and anything out of scope. Then one line
per provider from 3.2: what you read and what you found, or that the page could not be read.
