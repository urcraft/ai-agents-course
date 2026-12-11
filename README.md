# AI Agent Course

Interactive, in-browser labs for learning how AI agents reason, call tools and recover from errors.

**Live site:** https://urcraft.github.io/ai-agents-course/

## Labs

| Lab | What it teaches |
| --- | --- |
| [CampusQuest: ReAct Agent Lab](https://urcraft.github.io/ai-agents-course/campusquest_interactive_react_ai_agent_lab.html) | The ReAct loop (Thought → Action → Observation), function calling and error recovery, across three missions with quizzes. |

## API keys and providers

Every lab runs without a key using a built-in simulator. To use a live model, open the course home page, choose **Manage API key**, pick a provider and paste your own key:

| Provider | API used | Get a key |
| --- | --- | --- |
| Google Gemini | `generateContent` | [Google AI Studio](https://aistudio.google.com/apikey) |
| OpenAI | Responses API | [OpenAI platform](https://platform.openai.com/api-keys) |
| Anthropic (Claude) | Messages API (direct browser access) | [Claude platform](https://platform.claude.com/settings/keys) |
| OpenRouter | Chat Completions (OpenAI-compatible) | [OpenRouter](https://openrouter.ai/settings/keys) |

- **Load models** lists the models your key can use (cached for 24 hours), or you can type a model ID. OpenRouter's free models are marked **FREE**, and the list can be filtered to show only those. Free models are rate-limited (and some are often busy), so a class sharing one key may see errors; the lab then falls back to its simulator.
- When a model shares its reasoning (Gemini thought summaries, or the `reasoning` field from open reasoning models on OpenRouter), the lab shows it as Scout's reasoning, labelled as the model's own words.
- OpenCode Zen isn't supported: its chat endpoint doesn't allow requests from a browser page (no CORS), so a static site can't call it.
- Keys are stored separately for each provider. By default a key lives in the tab's `sessionStorage`; tick **Remember on this browser** to keep it in `localStorage`.
- Requests go directly from the browser to the chosen provider. Browser storage is not a secret vault, so don't use a shared computer.
- All provider code lives in [`shared/providers.js`](shared/providers.js), which every page loads. Labs keep conversation history in Gemini's `contents` shape and the module translates it for each provider.

## Development

Everything is static HTML with no build step. Open `index.html` locally or serve the folder with any static server, for example `python -m http.server`. See [`campusquest_handoff.md`](campusquest_handoff.md) for the CampusQuest architecture notes.
