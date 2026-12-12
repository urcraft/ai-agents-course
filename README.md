# AI Agent Course

Interactive, in-browser labs for learning how AI agents reason, call tools and recover from errors.

**Live site:** https://urcraft.github.io/ai-agents-course/

## Labs

| Lab | What it teaches |
| --- | --- |
| [CampusQuest: ReAct Agent Lab](https://urcraft.github.io/ai-agents-course/campusquest_interactive_react_ai_agent_lab.html) | The ReAct loop (Thought → Action → Observation), function calling and error recovery, across three missions with quizzes. |
| [ToolSmith](toolsmith.html) | Compare tool descriptions, repair a travel date and enforce a 250 DKK budget on a fictional Odense–Aarhus train trip. |
| [Memory Lane](memory-lane.html) | Discover what reaches a model, repair a lossy summary and manage a fictional travel profile across five missions and a sandbox. |

### Try the labs

Start with the scripted simulator. Predict a move, inspect the request, then execute it as the application. **Auto** follows the same steps. Stop discards any pending action and keeps completed work. Browser cancellation cannot guarantee that remote billing stops. Reset restores the exercise world.

In CampusQuest, inspect the report at the end of each attempt. A claim alone cannot unlock a quiz. Each mission requires a final answer and specific confirmed actions in that attempt. The concept quiz earns the badge. An experiment or a new attempt does not erase earned badges. After partial completion, reset for a clean graded attempt.

In ToolSmith, compare **Starter** with **Known-good example**. In Define, make the date required, choose Text, enter a date description and allow only `2030-05-14` or clear the allowed values. In Validate, try IC23, IC25 and IC21, then try IC21 again. Direct tests never call a model. All reservations are simulated.

The script looks for “train” in the search description and otherwise asks for clarification. It omits optional dates, sends 14 for a number, and for text uses the first allowed value or the trip date if the hint contains “date” or “YYYY”. Otherwise it sends “tomorrow”. It chooses the first eligible search result. Live models may follow other routes. Invalid declarations can be exercised in the simulator and are blocked before live submission.

### Memory Lane

Follow the replayable **Guide** to predict what Memo sees. Choose a prediction, build the request and inspect its contents before sending. Auto sends after the prediction. A wrong prediction is fine. Completing each experiment and explaining it earns a badge. Progress stays in the tab session.

The app controls history and the four memory operations. Review writes before saving, retrieve facts when building context, and use Keep or Delete to correct records. New chat clears messages and summaries. Each exercise has a separate vault. To test a refresh, opt in to browser storage in the vault. Uncheck it to remove the saved copy. Reset restores the exercise and removes its saved vault. **Erase all Memory Lane data** also clears badges and the guide preference. Course provider settings are separate.

In the sandbox, add an exchange to history to test follow-up questions. Compare six scripted runs and inspect recall after starting a new chat. The simulator recognizes fixed fictional values by keyword and can misread negation. Estimates use four characters per token and exclude provider overhead. The teaching limit is enforced locally. Comparisons do not call a provider. In live mode, the selected provider receives the assembled request. Use fictional data only.

## API keys and providers

Every lab runs without a key using a built-in simulator. To use a live model, open the course home page, choose **Manage API key**, pick a provider and paste your own key:

| Provider | API used | Get a key |
| --- | --- | --- |
| Google Gemini | `generateContent` | [Google AI Studio](https://aistudio.google.com/apikey) |
| OpenAI | Responses API | [OpenAI platform](https://platform.openai.com/api-keys) |
| Anthropic (Claude) | Messages API (direct browser access) | [Claude platform](https://platform.claude.com/settings/keys) |
| OpenRouter | Chat Completions (OpenAI-compatible) | [OpenRouter](https://openrouter.ai/settings/keys) |
| In-browser model (no key) | [Transformers.js](https://huggingface.co/docs/transformers.js) on WebGPU, in a Web Worker | No key needed |

- **In-browser model (CampusQuest only):** runs [LFM2.5 2.6B](https://huggingface.co/LiquidAI/LFM2.5-2.6B-ONNX) (1.5 GB download, recommended) or [LFM2.5 1.2B](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-ONNX) (0.8 GB, faster but often gives up after a tool error) on the learner's own graphics chip. Prompts never leave the browser. The weights download from Hugging Face on first use (the lab asks first) and the browser caches them. It needs WebGPU (recent Chrome or Edge) and about 8 GB of RAM. On a laptop with integrated graphics each step takes roughly 20–40 seconds. The 2.6B model passed all three CampusQuest missions in testing and shows its reasoning before each tool call.
- **Load models** lists the models your key can use (cached for 24 hours), or you can type a model ID. OpenRouter's free models are marked **FREE**, and the list can be filtered to show only those. Free models are rate-limited (and some are often busy), so a class sharing one key may see errors; the lab then falls back to its simulator.
- When a model shares its reasoning (Gemini thought summaries, or the `reasoning` field from open reasoning models on OpenRouter), the trace labels the model-provided summary. Hidden reasoning is unavailable.
- OpenCode Zen isn't supported: its chat endpoint doesn't allow requests from a browser page (no CORS), so a static site can't call it.
- Keys are stored separately for each provider. By default a key lives in the tab's `sessionStorage`; tick **Remember on this browser** to keep it in `localStorage`.
- Requests go directly from the browser to the chosen provider. Browser storage is not a secret vault, so don't use a shared computer.
- All provider code lives in [`shared/providers.js`](shared/providers.js), which every page loads. Labs keep conversation history in Gemini's `contents` shape and the module translates it for each provider.

## Development

Run from the repository root. No install or build is required.

```sh
python -m http.server 8765
```

Open [the course](http://127.0.0.1:8765/) and select a lab. For keyless regression tests with Node 22.0 or later, run the following in a second terminal.

```sh
node --test tests/*.test.js
```

Tests use simulated worlds, a headless JavaScript context and mocked Gemini and OpenAI responses. They do not read credentials or call paid APIs. For browser checks, use a fresh profile and exercise step mode, Auto, Stop, Reset and the quizzes. For optional live testing, select a provider and model in the course settings. Network or quota failures switch the run to the simulator and mark it mixed. Empty or multiple-action responses stop the attempt and select the simulator for a fresh start.

See [CampusQuest architecture](campusquest_handoff.md) for the shared runtime and grading rules.
