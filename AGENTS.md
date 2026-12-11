# AGENTS.md

Guidance for coding agents working in this repository.

## What this is

**AI Agent Course** is a static site of in-browser labs that teach how AI agents work (ReAct loop, function calling, error recovery, guardrails). It is published with GitHub Pages from the root of `main`:
https://urcraft.github.io/ai-agents-course/

There is no build step, no package manager and no framework. Every file is served as-is.

## Layout

| Path | Purpose |
| --- | --- |
| `index.html` | Course home page: lab list plus the model settings dialog (provider, API key, model). Plain HTML/CSS/JS. |
| `shared/providers.js` | Shared provider layer loaded by every page as a classic `<script>`; exposes `window.CourseProviders`. Handles settings storage, model lists and requests for Gemini, OpenAI, Anthropic and OpenRouter. |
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
  - `ai-agent-course:models:v1:<provider>:<sha256(key)>`: model list cache (24 h)
- Keep pages static and dependency-free apart from pinned CDN versions. Don't add a bundler or `package.json` unless the user asks.
- Links between pages must be relative (`index.html`, `shared/providers.js`) so the site works under the `/ai-agents-course/` path.

## Provider layer (`shared/providers.js`)

- Labs keep conversation history in Gemini's `contents` shape: `{ role: "user" | "model", parts: [...] }` with `text`, `functionCall { id, name, args }` or `functionResponse { id, name, response }` parts.
- `callModel({ provider, key, model, system, contents, tools, temperature })` returns `{ content, exchange }`. Append `content` to history unchanged: it carries a provider-native copy (`native`) that is replayed exactly (OpenAI reasoning items, Claude `tool_use` blocks, Gemini thought signatures).
- Tools are passed as Gemini-style declarations (upper-case types are fine); the module converts them to JSON Schema per provider.
- Every tool result must carry the `id` of its call. `repairHistory()` adds placeholder results for unanswered calls because OpenAI, Anthropic and OpenRouter reject unpaired calls; keep it in the request path.
- Parallel tool calls are disabled where the API allows it, since the labs run one tool per step.
- To add a provider: add it to `PROVIDERS`, then handle it in `headers()`, `buildRequest()`, `normalizeResponse()` and `listModels()`.

## Adding a lab

1. Create the lab page at the repo root (or in a folder, adjusting relative paths).
2. Load `shared/providers.js` before the lab's own script, and read settings with `CourseProviders.getActiveConfig()`.
3. Give it a back link to `index.html` and a simulator fallback.
4. Add a card for it in the `.labs` grid in `index.html` and a row in the README's Labs table.

## Visual style

Neo-brutalist "arcade toybox": cream `#FFF6E0` background with a 20px dot grid, ink `#18181B` borders (2–2.5px), hard offset shadows (`4px 4px 0`), rounded corners, accent colours lime `#A3E635`, amber `#FCD34D`, violet `#A78BFA`, rose `#FB7185`. Fonts: Fredoka (headings), Inter (UI), JetBrains Mono (code/IDs). Match it in new pages.

## Testing

There is no automated test suite. Before pushing:

1. Syntax-check scripts: `node --check shared/providers.js`, and extract inline `<script>` blocks from changed HTML into a scratch file and run `node --check` on it.
2. Serve locally and exercise the change in a browser. To test the live path without real keys, replace `window.fetch` with a stub that returns provider-shaped responses (Gemini `candidates`, OpenAI `output`, Anthropic `content`, OpenRouter `choices`) and run a mission with `state.autoRun = true; await runReActLoop("...")`.
3. Check the console for errors (a missing `favicon.ico` 404 is expected).
4. Run the key scan above.

State in your report which checks ran with real provider keys and which used stubs.

## Deploying

Pushing to `main` deploys to GitHub Pages automatically; nothing else is needed. Check with `gh api repos/urcraft/ai-agents-course/pages/builds/latest`. Commit or push only when the user asks.
