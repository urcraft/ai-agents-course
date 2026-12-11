# AI Agent Course

Interactive, in-browser labs for learning how AI agents reason, call tools and recover from errors.

**Live site:** https://urcraft.github.io/ai-agents-course/

## Labs

| Lab | What it teaches |
| --- | --- |
| [CampusQuest: ReAct Agent Lab](https://urcraft.github.io/ai-agents-course/campusquest_interactive_react_ai_agent_lab.html) | The ReAct loop (Thought → Action → Observation), function calling, error recovery and tool guardrails, across four missions with quizzes. |

## API keys

Every lab runs without a key using a built-in simulator. To use a live model, open the course home page, choose **Manage API key** and paste your own [Gemini API key](https://aistudio.google.com/apikey).

- By default the key is kept in the tab's `sessionStorage`. Tick **Remember on this browser** to keep it in `localStorage`.
- Labs read it from the shared storage name `ai-agent-course:key:gemini` (model: `ai-agent-course:model:gemini`).
- Requests go directly from the browser to Google. Browser storage is not a secret vault, so don't use a shared computer.

## Development

Everything is static HTML with no build step. Open `index.html` locally or serve the folder with any static server, for example `python -m http.server`. See [`campusquest_handoff.md`](campusquest_handoff.md) for the CampusQuest architecture notes.
