# CampusQuest — Coding Agent Handoff & Architecture Context

## 1. Project Overview & Pedagogical Goal
**CampusQuest** (`campusquest_interactive_react_ai_agent_lab.html`) is a static web application designed to teach **ReAct (Reasoning + Acting) AI agents** and **function calling** to university students from both technical and non-technical backgrounds.

- **Setting:** Finals Week at **Northgate University**.
- **Agent Persona:** **Scout**, an AI assistant locked inside an isolated, blindfolded **LLM Booth** (`#pip-booth` in the SVG map). Scout cannot see campus state or act directly; it must request tools from the host application (**Campus App**) and reason over returned **Observations**.
- **Pedagogical Arc (3 Missions + Free-Play Sandbox):**
  1. **M1: Grounding (`m1` — The Blindfold Test):** Contrasts answering without tools (`runBlindfoldDemo()`, a real tool-less call to the live model, or a scripted reply in the simulator) vs. inspecting live state via `check_building_status` and `book_study_room`.
  2. **M2: Chaining (`m2` — The 8:00 AM Finals Rush):** Multi-step `Thought → Action → Observation` loop checking card balance, ordering coffee, and printing notes.
  3. **M3: Recovery (`m3` — The Paper Jam Crisis):** Demonstrates error recovery when `print_document` at `print_lab` returns `PAPER_JAM`, followed by a successful print at the library. A direct reroute earns credit too. A preflight check that avoids the failed print is reported separately.
  4. **Sandbox (`sandbox`):** Open lab where learners can toggle any of the 5 tools in **Scout's Toolbelt** and test custom or preset prompts.
- **Active-learning features:**
  - **Predict-then-run** (step mode only): before each model call a "What will Scout do next?" card (`renderPredictionCard()`) lists the enabled tools plus "final answer". The guess is scored against the step and stored as `prediction` on the trace item; the tally is `state.predictions`.
  - **"What if" experiments** (`MISSIONS[i].experiments`: `{ id, label, question, prompt?, apply(world, state), takeaway }`, where `takeaway` is a string or `(world, events) => string` so it can describe what a live model actually did): chips in the mission banner reset the mission and apply a tweak. M1 room already taken, M2 `$2.00` budget, M3 `terseErrors` (bare `{ error: "PAPER_JAM" }`, no hint). Experiments never unlock the quiz; they show `takeaway` when the run ends.
  - **Honest traces:** when a live model calls a tool without text, the thought is logged as "No visible reasoning" (`hiddenReasoning`), never invented. Simulator thoughts and answers carry a "simulated" tag. Hitting `maxLoops` logs a "Step cap reached" item.
- **One-screen layout:** from 1024px wide, `body.app-fit` pins the page to the viewport. The chat and trace panels scroll inside, the map shrinks to fit, and the step controls (`#btn-next-step`, Auto, Stop, Reset) sit at the bottom of the Inside the Loop panel, so learners never scroll the page. Windows shorter than 540px fall back to page scrolling.
- **Shared reasoning:** The runtime asks for `thoughts: true`. Reasoning the provider returns arrives as `{ text, thought: true }` parts and is logged by `thoughtTraceItem()` as a model-provided summary; with neither text nor reasoning the item says "No visible reasoning".
- **Model picker:** `shared/model-picker.js` (`CourseModelPicker.attach(input)`) replaces `<datalist>` on the home page and in the lab settings, giving a searchable dropdown that opens under the field.
- **Built-in Assessment & Onboarding:**
  - **3-step Onboarding Modal** (`#modal-onboarding`, auto-opens on first visit via `cq_onboard_seen` in `localStorage`, re-openable via **Guide** `#btn-guide`): covers the Finals Week story, bare-minimum ReAct & function-calling theory, and a 3-panel UI tour.
  - **Debrief + Mastery Quizzes** (`#modal-quiz`): reaching a mission's goal unlocks a debrief built from the learner's own trace (`renderDebrief()`: model calls, tool order, error observations, prediction score, `state.report.details`), then a 3–4 question concept check (13 questions total). Options are `{ text, correct?, feedback }`: they are shuffled each time, and a wrong pick shows that option's misconception feedback. The flow ends at `#modal-grad` (**Certified ReAct Architect!**). `state.goalsAchieved` keeps the quiz unlocked after resets and experiments.

---

## 2. File Structure & External Dependencies
Campus rules and rendering live in `campusquest_interactive_react_ai_agent_lab.html`. Both labs load classic scripts for providers, execution and evaluation. There is no build step or bundler.

### CDN Libraries Used
- **Tailwind CSS v3.4.17:** `https://cdn.tailwindcss.com/3.4.17`
- **Lucide Icons v0.460.0:** `https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js`
- **Canvas Confetti v1.9.3:** `https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/dist/confetti.browser.min.js`
- **Google Fonts:** `Fredoka` (display headings), `Inter` (UI/body), `JetBrains Mono` (code/JSON/IDs).
- **Sound Effects:** Zero external audio files; synthesized in-browser via Web Audio API (`playSound(type)` supporting `"think"`, `"tool"`, `"error"`, `"success"`).

---

## 3. Visual Language (Neo-Brutalist Arcade Toybox)
- **Canvas:** Warm cream (`#FFF6E0`) with a `20px` dot-grid background (`#E5D5B0`).
- **Containers & Buttons:**
  - `.game-card`: `2.5px solid #18181B` border, `4px 4px 0px #18181B` hard offset shadow, `18px` radius.
  - `.game-card-sm`: `2px solid #18181B` border, `3px 3px 0px #18181B` shadow.
  - `.game-btn`: `2px solid #18181B` border with `0px 3px 0px #18181B` tactile press depth.
- **Top Arcade HUD (`<header>`):** Dark ink (`bg-zinc-900`) with mission stepper pills (`#mission-nav`), **Guide** button, **Live Gemini / Simulator** toggle (`#btn-engine-toggle`), sound mute toggle (`#btn-sound`), **Under the hood** (`#btn-hood`), and **Settings** (`#btn-settings`).

---

## 4. Core State & Data Models

### Global `state` Object
- `missionIndex` (`0..3`, where 3 is the sandbox), `completedMissions` (`Set` of mission IDs)
- `onboardingStep` (`0..2`), `quizQuestionIndex` (`0..2`)
- `engineMode`: `"live"` | `"sim"` (starts as `"live"` only when the active provider has a stored key and model; the keyless `"local"` provider needs only a model)
- `provider`: `"gemini"` | `"openai"` | `"anthropic"` | `"openrouter"` | `"local"`, from `ai-agent-course:provider`
- `apiKey`, `model`: the active provider's settings from `ai-agent-course:key:<provider>` (localStorage if "Remember" was ticked, otherwise sessionStorage) and `ai-agent-course:model:<provider>`. No key is bundled.
- `traceView`: `"story"` (plain English for non-technical students) | `"json"` (raw payload view for CS students)
- `autoRun`: `boolean` (when `false`, execution pauses before each LLM call and each tool execution so the student clicks **Ask Scout to Think →** and **Execute Tool (Act as App) ⚡**)
- `world`: Mutable campus state per mission, built by `baseWorld(overrides)` (`studentName`, `wallet`, `mealSwipes`, `libraryRoomBookedBy`, `printLabJammed`, `terseErrors`, `orders`, `prints`). Science Hall Lab 401 is always locked; no tool can open it, so sandbox requests to unlock it show an agent declining what it has no tool for.
- `enabledTools`: `Set` of active tool names from `TOOL_DEFS`
- `chatMessages`, `trace` (display cards), `events` (current attempt), `report`, `lastApiPayload`, `maxLoops` (`8`)

### Registered Tools (`TOOL_DEFS`)
1. `check_building_status({ building_id })` — inspects `library`, `cafe`, `print_lab`, or `science_hall`.
2. `book_study_room({ room_id, student_name })` — reserves Room `204B` in `library`.
3. `check_student_account({ student_name })` — reads `wallet` balance and `mealSwipes`.
4. `place_cafe_order({ item })` — orders `"Iced Coffee"` (`$4.50`) or `"Bagel"` (`$3.50`) if `wallet` allows.
5. `print_document({ location, filename })` — prints at `print_lab` or `library` (`$1.00`); fails with `PAPER_JAM` at `print_lab` when `world.printLabJammed === true`.

---

## 5. Key Functions & Execution Flow
- **Mission lifecycle.** `loadMission(idx)` cancels the active run, restores the initial world and clears the conversation, trace and payload. Experiments also use this path. Earned badges live in `completedMissions`, quiz access in `goalsAchieved` and current performance in `missionGoalAchieved`.
- **Execution.** `runReActLoop(prompt, blind)` and ToolSmith each use an instance of `AgentRuntime.create()` from `shared/agent-runtime.js`. Each start owns its ID, controller, resolver and private history. Prediction and execution pauses both use `advance()`. Auto uses a cancellable delay. Stop releases controls immediately. Providers may still finish remote work. Only paired native turns and app observations enter the next request. A new attempt starts with fresh history and retains the world until reset.
- **Live steps.** CampusQuest retains `ensureLocalModel(signal)` and download consent. ToolSmith uses the simulator when the experimental local provider is selected. Cloud calls accept an abort signal. The runtime records network fallback, rejects multiple calls or blank replies and never retries a paid request automatically. The blindfold path runs without tools and is ungraded.
- **Evaluation.** `shared/evaluator.js` pairs requests with observations by attempt, ID, name and sequence. It counts live requests separately from simulator steps, turns, executions and predictions. `gradeCampus()` checks observations and world state. Maya needs an available room with outlets before a confirmed 204B booking. Devon needs a balance check before spending, an Iced Coffee and econ_notes.pdf at print_lab. Priya needs PAPER_JAM on capstone_poster.pdf at print_lab and a later successful library print of that file. Only an attempt with a final answer can unlock a quiz. Experiments and sandbox are ungraded.
- **ToolSmith.** `toolsmith.js` owns fixed search and reservation handlers. The form changes declarations only. Test invalid inputs with direct validation or the script. See README for the deterministic rules.
- **Tests.** Run `node --test tests/labs.test.js` on Node 22+ and serve with `python -m http.server 8765`. The local experiment harness uses separate pass criteria.
- **Interactive Campus SVG (`#campus-svg`):**
  - 4 clickable building nodes (`.building-node` with `data-building`): `library`, `cafe`, `print_lab`, `science_hall`.
  - Clicking any building directly inspects its live status in `#world-hint`.

---

## 6. Modals & Developer Inspection
- `#modal-onboarding`: 3-slide welcome, ReAct theory, and UI tour (`ONBOARDING_SLIDES`).
- `#modal-quiz`: Multi-question mastery check (`renderQuizQuestion()`).
- `#modal-grad`: Completion screen with confetti and 4-concept recap.
- `#modal-hood`: 4 tabs (`prompt`, `tools`, `payload`, `cheatsheet`) rendered by `renderHoodTab(tab)`.
- `#modal-settings`: Engine mode selector, provider selector, API key input (`#lab-key-fields`, hidden for the in-browser provider, which shows `#local-note` instead), model field with **Load models** (provider model list, cached 24 h), and **Test Connection** (`#btn-test-key`). Saving writes the same storage the course home page uses.

---

## 7. Notes & Gotchas for the Next Coding Agent
1. **API Key Security:** No key is hardcoded. The course home page (`index.html`) saves the learner’s selected provider profile; the lab reads and writes the same settings for Gemini, OpenAI, Anthropic and OpenRouter. All storage access goes through `shared/providers.js`. Old `cq_gemini_*` entries are deleted on load.
2. **Legacy Element IDs:** After renaming the agent from `Pip` to `Scout`, a few internal SVG/DOM IDs still use `pip` (`#pip-booth`, `#pip-glow`, `#pip-status-line1`, `#pip-status-line2`, `setPipVisual()`). Leave them paired or update both HTML and JS references together if refactoring.
3. **Resilience:** `localStorage` reads/writes are wrapped in `try/catch` blocks so the app runs cleanly inside sandboxed iframes or restricted environments.
4. **Adding New Missions or Tools:**
   - Add tool schemas to `TOOL_DEFS`, implement execution in `executeCampusTool()`, and add simulator branches in `callSimulatorStep()`.
   - Add mission objects to `MISSIONS` with `initialWorld()`, a rule in `gradeCampus()`, `description` (pose the challenge as a question; don't give away the outcome), optional `experiments`, and a `quiz.questions` array.
   - Keep `buildSystemPrompt()` generic. Mission-specific hints there undo the lesson: learners should see the behaviour come from observations and tool boundaries.
5. **Adding a Provider:** Add it to `PROVIDERS` in `shared/providers.js` and handle it in `headers()`, `buildRequest()`, `normalizeResponse()` and `listModels()`. Non-Gemini providers reject a tool call with no result, so keep `repairHistory()` in the request path.
