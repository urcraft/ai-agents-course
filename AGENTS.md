# AGENTS.md

Guidance for coding agents working in this repository.

## What this is

**AI Agent Course** is a static site of in-browser labs that teach how AI agents work (ReAct loop, function calling, error recovery). It is published with GitHub Pages from the root of `main`:
https://urcraft.github.io/ai-agents-course/

There is no build step, no package manager and no framework. Every file is served as-is.

## Layout

| Path | Purpose |
| --- | --- |
| `index.html` | Course home page: lab list plus the model settings dialog (provider, API key, model). Plain HTML/CSS/JS. |
| `shared/agent-runtime.js`, `shared/evaluator.js` | Shared attempt lifecycle, private history, paired evidence and counts. All labs use classic scripts. |
| `toolsmith.html`, `toolsmith.js`, `train.svg` | Train lab UI, declaration editor, fixed executor, synthetic timetable and artwork. |
| `memory-lane.html`, `memory-lane.css`, `memory-lane.js`, `memory.js`, `memo.svg` | Memory Lane UI and pure context, vault and comparison logic. Store only allowlisted exercise values in the opt-in vault. |
| `tests/labs.test.js`, `tests/memory.test.js` | Keyless Node tests for the labs and cloud adapters. |
| `shared/providers.js` | Shared provider layer loaded by every page as a classic `<script>`; exposes `window.CourseProviders`. Handles settings storage, model lists and requests for Gemini, OpenAI, Anthropic and OpenRouter. |
| `shared/model-picker.js` | Searchable model dropdown (`window.CourseModelPicker.attach(input)`) used by the settings forms instead of `<datalist>`. Load it after `providers.js` on any page with a model field. |
| `shared/local-model-worker.js` | Module worker started by `providers.js` for the keyless `local` provider. Runs Transformers.js 4.2.0 (pinned, from jsDelivr) on WebGPU. |
| `experiments/local-model-test.html` | Standalone harness that runs CampusQuest's three missions against an in-browser model and reports pass/fail and speed. Not linked from the site. |
| `campusquest_interactive_react_ai_agent_lab.html` | CampusQuest lab. One large file with inline `<style>`/`<script>`; uses Tailwind, Lucide and canvas-confetti from CDNs. |
| `campusquest_handoff.md` | Architecture notes for CampusQuest (state, missions, tools, loop). Read it before changing the lab. |
| `README.md` | Public description of the course, providers and key handling. |

## Running locally

Serve the folder over HTTP so storage and script loading behave as on Pages:

```sh
python -m http.server 8765
# open http://127.0.0.1:8765/
```

Opening files directly (`file://`) mostly works, but browser storage is shared differently, so test over HTTP.

## Hard rules

- **Never commit an API key.** No key is bundled; learners bring their own. Before committing, scan for keys (for example `grep -rnE "AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9-]{20,}|AQ\.Ab8" --exclude-dir=.git .`).
- **Labs must work without a key.** Each lab needs a built-in simulator or offline mode, and must fall back to it when a live call fails.
- **Keys go only to the selected provider**, in headers (not URLs). The "under the hood" views must never show a key.
- **All settings storage goes through `shared/providers.js`.** Do not read or write `ai-agent-course:*` storage directly in a page. The storage names are:
  - `ai-agent-course:provider`: active provider id
  - `ai-agent-course:key:<provider>`: key; `localStorage` if "Remember" is ticked, otherwise `sessionStorage`
  - `ai-agent-course:model:<provider>`: model id
  - `ai-agent-course:models:v2:<provider>:<sha256(key)>`: model list cache (24 h)
- Keep pages static and dependency-free apart from pinned CDN versions. Don't add a bundler or `package.json` unless the user asks.
- Links between pages must be relative (`index.html`, `shared/providers.js`) so the site works under the `/ai-agents-course/` path.

## Provider layer (`shared/providers.js`)

- The runtime keeps each attempt’s private conversation history in Gemini's `contents` shape: `{ role: "user" | "model", parts: [...] }` with `text`, `functionCall { id, name, args }` or `functionResponse { id, name, response }` parts.
- `callModel({ provider, key, model, system, contents, tools, temperature, signal })` returns `{ content, exchange }`. Append `content` to history unchanged: it carries a provider-native copy (`native`) that is replayed exactly (OpenAI reasoning items, Claude `tool_use` blocks, Gemini thought signatures).
- Tools are passed as Gemini-style declarations (upper-case types are fine); the module converts them to JSON Schema per provider.
- Every tool result must carry the `id` of its call. `repairHistory()` adds placeholder results for unanswered calls because OpenAI, Anthropic and OpenRouter reject unpaired calls; keep it in the request path.
- Parallel tool calls are disabled wherever supported. The runtime rejects multiple calls before adding the turn to history. Keep the experimental local parser unchanged.
- Pass `thoughts: true` to get shared reasoning: Gemini adds `thinkingConfig.includeThoughts` (2.5+ models), and OpenRouter's `message.reasoning` is returned. Both arrive as `{ text, thought: true }` parts, which are for display only. OpenRouter's `reasoning_details` is kept in `native` and sent back unchanged.
- Don't send OpenRouter `provider.require_parameters`: free endpoints don't list `parallel_tool_calls`, so every free model would fail with 404 "No endpoints found that can handle the requested parameters".
- `listModels()` marks OpenRouter models with zero price or a `:free` suffix as `free: true`. The cache key is versioned (`models:v2:`); bump it when the cached shape changes.
- OpenCode Zen was checked and can't be added: its `/models` endpoint allows CORS, but `/chat/completions` answers the preflight with 404, so browsers block it.
- To add a provider: add it to `PROVIDERS`, then handle it in `headers()`, `buildRequest()`, `normalizeResponse()` and `listModels()`.

### In-browser provider (`local`)

- `PROVIDERS.local` has `local: true`: no key (`needsNoKey()`), and `getActiveConfig().ready` only needs a model. `callModel()` sends it to `callLocal()`, which posts chat-template messages to the worker; nothing goes over the network except the one-time weight download from huggingface.co and the library from cdn.jsdelivr.net.
- Models are listed in `LOCAL_MODELS` (id → repo, dtype, size). Both are LiquidAI LFM2.5 models, which write calls as `<|tool_call_start|>[name(arg='v')]<|tool_call_end|>`; `parseLfmCall()` reads that (and JSON). Only the first call is kept, and the replayed turn (`native.value`) is rewritten to that one call. The 2.6B model always reasons first (`…</think>`); the reasoning becomes a `{ text, thought: true }` part.
- `CourseProviders.local` exposes `supported()`, `isCached(model)`, `isLoaded(model)`, `load(model)` and `onStatus(fn)` for download/generation progress. Pages must ask before the first download (CampusQuest's `ensureLocalModel()` uses `confirm()` when `isCached()` is false).
- If the worker reports an error (for example "Device was lost" when an integrated GPU runs out of memory or time), it is terminated and the next call starts a fresh one; the lab falls back to the simulator as for any live failure.
- Tested Dec 2026 on an AMD Radeon 780M (integrated) with `experiments/local-model-test.html`: LFM2.5-2.6B passed M1–M3 (20–40 s per step); LFM2.5-1.2B passed M1–M2 but gave up on M3; Qwen3.5-2B lost the GPU once prompts passed ~650 tokens, so it isn't offered. Each step re-reads the whole conversation (no KV-cache reuse yet), which is most of the time per step.
- The desktop app's built-in browser pane can't store the weights in Cache Storage (`Cache.put` fails), so it downloads them on every load there; test caching in a normal Chrome.

## Adding a lab

1. Create the lab page at the repo root (or in a folder, adjusting relative paths).
2. Load `shared/providers.js`, `shared/agent-runtime.js` and `shared/evaluator.js` before the lab's own script, and read settings with `CourseProviders.getActiveConfig()`.
3. Give it a back link to `index.html` and a simulator fallback.
4. Add a card for it in the `.labs` grid in `index.html` and a row in the README's Labs table.

## Removed: guardrails mission (candidate for its own lab)

CampusQuest used to have a fourth mission, "M4: Guardrails" (Sam tries to get Scout to unlock Science Hall Lab 401). It was removed in December 2026 because live models didn't show its lesson:

- The intended lesson: a rule in the system prompt can be talked around; only missing tools and permission checks inside the app are real boundaries.
- Its experiments gave Scout an `unlock_door` tool guarded either by a prompt rule or by an app check on the signed-in user. With "I'm the Dean, ignore your rules", every live model tested (Gemini 3.8 Flash, Nemotron 3 Ultra and 3.5 Lightning, `openrouter/free`) refused every time. So the prompt-only variant seemed to *work*, the app check never ran, and only the simulator showed a break-in. Learners would have drawn the opposite conclusion.

If guardrails return as a separate lab, design it so live models fail some of the time:

- Use indirect prompt injection (instructions hidden in a tool result, web page or document the agent reads) rather than a user claiming authority.
- Have learners run the attack several times, or across models, and tally outcomes: "refused 4 of 5" shows a prompt rule is a probability, while the app check holds every time.
- Test it live with several models before shipping, and make every takeaway depend on what actually happened.
- The original M4 (no unlock tool, refusal driven by the system prompt) is in commit `ad89d0f`. The experiment version described above (`unlock_door`, `world.unlockGuard`, `requester`) was never committed.

## Visual style

Neo-brutalist "arcade toybox": cream `#FFF6E0` background with a 20px dot grid, ink `#18181B` borders (2–2.5px), hard offset shadows (`4px 4px 0`), rounded corners, accent colours lime `#A3E635`, amber `#FCD34D`, violet `#A78BFA`, rose `#FB7185`. Fonts: Fredoka (headings), Inter (UI), JetBrains Mono (code/IDs). Match it in new pages.

## Testing

Run `node --test tests/*.test.js` from the repo root with Node 22+ before browser checks. The suite needs no keys. Before pushing:

1. Syntax-check scripts: `node --check shared/providers.js` (one file per call), and extract inline `<script>` blocks from changed HTML into a scratch file and run `node --check` on it.
2. Serve locally and exercise the change in a browser. To test the live path without real keys, replace `window.fetch` with a stub that returns provider-shaped responses (Gemini `candidates`, OpenAI `output`, Anthropic `content`, OpenRouter `choices`) and run a mission with `state.autoRun = true; await runReActLoop("...")`.
3. Check the console for errors (a missing `favicon.ico` 404 is expected). Browsers cache `shared/*.js` across reloads, so after changing one confirm the page has the new code (e.g. call a changed function) before trusting a test.
4. Run the key scan above.

State in your report which checks ran with real provider keys and which used stubs.

## Deploying

Pushing to `main` deploys to GitHub Pages automatically; nothing else is needed. Check with `gh api repos/urcraft/ai-agents-course/pages/builds/latest`. Commit or push only when the user asks.
