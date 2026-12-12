/* AI Agent Course: shared model-provider support for every page on this site.
 *
 * Loaded as a plain <script>; exposes window.CourseProviders. No build step.
 *
 * Storage (shared by the home page and every lab):
 *   ai-agent-course:provider          active provider id                (localStorage)
 *   ai-agent-course:key:<provider>    API key   (localStorage if "Remember", else sessionStorage)
 *   ai-agent-course:model:<provider>  model id                          (localStorage)
 *   ai-agent-course:models:v2:<provider>:<sha256(key)>  model list cache, 24 h (localStorage)
 *
 * Conversation format: labs keep history in Gemini's "contents" shape
 *   { role: "user" | "model", parts: [{ text } | { functionCall: { id, name, args } }
 *                                     | { functionResponse: { id, name, response } }] }
 * Model turns returned by callModel() also carry `native`, the provider's own message,
 * so it can be replayed exactly (OpenAI reasoning items, Claude tool_use blocks, etc.).
 * When a model shares its reasoning (Gemini thought summaries, OpenRouter `reasoning`),
 * it arrives as a part { text, thought: true }; it is for display, not the answer.
 */
(function () {
  "use strict";

  const PREFIX = "ai-agent-course:";

  const PROVIDERS = {
    gemini: {
      label: "Google Gemini",
      short: "Gemini",
      endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
      models: "https://generativelanguage.googleapis.com/v1beta/models",
      keyLink: "https://aistudio.google.com/apikey",
      defaultModel: "gemini-2.5-flash",
      note: "Your key is sent only to Google's Gemini API. Google AI Studio offers a free tier."
    },
    openrouter: {
      label: "OpenRouter",
      short: "OpenRouter",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      models: "https://openrouter.ai/api/v1/models",
      keyLink: "https://openrouter.ai/settings/keys",
      defaultModel: "",
      note: "Your key is sent only to openrouter.ai. One key gives access to models from many providers; the list shows only models that support tool calling. Models marked FREE cost nothing but are rate-limited. Open reasoning models (DeepSeek, Qwen, GLM, Kimi…) usually show their reasoning."
    },
    openai: {
      label: "OpenAI",
      short: "OpenAI",
      endpoint: "https://api.openai.com/v1/responses",
      models: "https://api.openai.com/v1/models",
      keyLink: "https://platform.openai.com/api-keys",
      defaultModel: "",
      note: "Your key is sent only to api.openai.com. OpenAI's model list doesn't say which models support tools, so pick a recent GPT model."
    },
    anthropic: {
      label: "Anthropic (Claude)",
      short: "Claude",
      endpoint: "https://api.anthropic.com/v1/messages",
      models: "https://api.anthropic.com/v1/models",
      keyLink: "https://platform.claude.com/settings/keys",
      defaultModel: "",
      note: "Direct browser access is enabled for your own Claude API key. Your key is sent only to api.anthropic.com."
    },
    local: {
      label: "In-browser model (no key)",
      short: "In-browser",
      local: true, // runs on this computer with WebGPU; no key, no requests with your prompts
      endpoint: "",
      models: "",
      keyLink: "https://huggingface.co/LiquidAI",
      defaultModel: "lfm2.5-2.6b",
      note: "Runs a small open model on your own computer's graphics chip (WebGPU), so no key is needed and your prompts never leave this browser. The first run downloads the model from Hugging Face (1.5 GB for the recommended one) and the browser keeps it for later visits. Needs a recent Chrome or Edge and about 8 GB of RAM. Each step can take 20–40 seconds on a laptop."
    }
  };
  const IDS = Object.keys(PROVIDERS);

  /* Models offered by the "local" provider. LFM2.5 models write tool calls as
   * <|tool_call_start|>[name(arg='value')]<|tool_call_end|>. Others were tested and left out:
   * Qwen3.5 2B lost the GPU ("Device was lost") on integrated graphics once prompts passed ~650 tokens. */
  const LOCAL_MODELS = {
    "lfm2.5-2.6b": {
      repo: "LiquidAI/LFM2.5-2.6B-ONNX", dtype: "q4f16", sizeMB: 1540,
      name: "LFM2.5 2.6B (recommended): 1.5 GB download, shows its reasoning"
    },
    "lfm2.5-1.2b": {
      repo: "LiquidAI/LFM2.5-1.2B-Instruct-ONNX", dtype: "q4f16", sizeMB: 760,
      name: "LFM2.5 1.2B: 0.8 GB download, faster, but often gives up after a tool error"
    }
  };
  // Resolve the worker next to this file, so it works under any site path.
  const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || location.href;

  // Drop model-list caches written by older versions of this file.
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX + "models:v1:")) localStorage.removeItem(k);
    }
  } catch (_) {}

  /* ---------------------------------------------------------------- storage */

  const keyName = (p) => PREFIX + "key:" + p;
  const modelName = (p) => PREFIX + "model:" + p;

  function isProvider(p) { return Object.prototype.hasOwnProperty.call(PROVIDERS, p); }
  function needsNoKey(p) { return isProvider(p) && !!PROVIDERS[p].local; }

  function getActiveProvider() {
    try {
      const saved = localStorage.getItem(PREFIX + "provider");
      if (saved && isProvider(saved)) return saved;
    } catch (_) {}
    return "gemini";
  }

  /** { key, model, remembered } for one provider. Never throws. */
  function loadProfile(p) {
    const profile = { key: "", model: PROVIDERS[p].defaultModel, remembered: false };
    try {
      profile.key = localStorage.getItem(keyName(p)) || sessionStorage.getItem(keyName(p)) || "";
      profile.remembered = !!localStorage.getItem(keyName(p));
      profile.model = localStorage.getItem(modelName(p)) || profile.model;
    } catch (_) {}
    return profile;
  }

  /** Save one provider's settings and make it the active provider. Returns false if storage failed. */
  function saveProfile(p, { key, model, remembered }) {
    try {
      localStorage.removeItem(keyName(p));
      sessionStorage.removeItem(keyName(p));
      if (key) (remembered ? localStorage : sessionStorage).setItem(keyName(p), key);
      if (model) localStorage.setItem(modelName(p), model);
      else localStorage.removeItem(modelName(p));
      localStorage.setItem(PREFIX + "provider", p);
      return true;
    } catch (_) {
      return false;
    }
  }

  function forgetKey(p) {
    try { localStorage.removeItem(keyName(p)); } catch (_) {}
    try { sessionStorage.removeItem(keyName(p)); } catch (_) {}
  }

  /** The active provider's settings, plus whether a live model can be used. */
  function getActiveConfig() {
    const provider = getActiveProvider();
    const profile = loadProfile(provider);
    return { provider, ...profile, ready: !!((profile.key || needsNoKey(provider)) && profile.model) };
  }

  /* --------------------------------------------------------------- requests */

  function headers(p, key) {
    if (p === "gemini") return { "x-goog-api-key": key };
    if (p === "anthropic") {
      return {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      };
    }
    return { Authorization: "Bearer " + key };
  }

  function errorMessage(data, status) {
    const e = data && data.error;
    if (e && typeof e.message === "string" && e.message) return e.message;
    if (typeof e === "string") return e;
    if (data && typeof data.message === "string") return data.message;
    return "HTTP " + status;
  }

  async function requestJSON(url, init, timeoutMs) {
    init.signal?.throwIfAborted();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 60000);
    let res, data;
    const cancel = () => ctrl.abort();
    init.signal?.addEventListener("abort", cancel, { once: true });
    try {
      res = await fetch(url, { ...init, signal: ctrl.signal });
      data = await res.json().catch(() => ({}));
      ctrl.signal.throwIfAborted();
    } catch (err) {
      init.signal?.throwIfAborted();
      throw new Error(err.name === "AbortError" ? "request timed out" : "network error or the browser blocked the request");
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", cancel);
    }

    if (!res.ok || (data && data.error)) {
      const secret = init.headers["x-goog-api-key"] || init.headers["x-api-key"] || init.headers.Authorization?.slice(7);
      const message = errorMessage(data, res.status);
      const err = new Error(secret && message.includes(secret) ? "HTTP " + res.status : message);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /** Gemini schemas use upper-case types ("OBJECT"); JSON Schema wants lower case. */
  function jsonSchema(value) {
    if (Array.isArray(value)) return value.map(jsonSchema);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) =>
        [k, k === "type" && typeof v === "string" ? v.toLowerCase() : jsonSchema(v)]));
    }
    return value;
  }

  let idCounter = 0;
  function newCallId() {
    idCounter += 1;
    return "call_" + Date.now().toString(36) + "_" + idCounter;
  }

  /**
   * Every provider except Gemini rejects a request where a tool call has no result.
   * The labs run one tool per step, and a run can be stopped mid-step, so add a
   * placeholder result for any call left without one.
   */
  function repairHistory(contents) {
    const out = [];
    for (let i = 0; i < contents.length; i++) {
      const turn = contents[i];
      out.push(turn);
      if (turn.role !== "model") continue;
      const calls = (turn.parts || []).filter((p) => p.functionCall).map((p) => p.functionCall);
      if (!calls.length) continue;
      const next = contents[i + 1];
      const answered = new Set(((next && next.role === "user" && next.parts) || [])
        .filter((p) => p.functionResponse).map((p) => p.functionResponse.id));
      const missing = calls.filter((c) => !answered.has(c.id)).map((c) => ({
        functionResponse: {
          id: c.id,
          name: c.name,
          response: { skipped: true, note: "This tool call was not run. Only one tool runs per step; request it again if it is still needed." }
        }
      }));
      if (!missing.length) continue;
      if (next && next.role === "user") {
        // Tool results come first in the user turn, in the same order as the calls.
        const nextParts = next.parts || [];
        const ordered = calls.map((c) =>
          nextParts.find((p) => p.functionResponse && p.functionResponse.id === c.id) ||
          missing.find((m) => m.functionResponse.id === c.id));
        const rest = nextParts.filter((p) => !ordered.includes(p));
        contents[i + 1] = { ...next, parts: [...ordered, ...rest] };
      } else {
        out.push({ role: "user", parts: missing });
      }
    }
    return out;
  }

  function stripForGemini(contents) {
    // Preserve IDs supplied by Gemini, but omit app-generated pairing IDs.
    const nativeIds = new Set(contents.flatMap(c => c.native?.provider === "gemini"
      ? c.native.value.parts.map(part => part.functionCall?.id).filter(Boolean) : []));
    return contents.map((c) => ({
      role: c.role,
      parts: (c.parts || []).map((p) => {
        if (nativeIds.has(p.functionCall?.id || p.functionResponse?.id)) return p;
        if (p.functionCall) {
          const { id, ...rest } = p.functionCall;
          return { ...p, functionCall: rest };
        }
        if (p.functionResponse) {
          const { id, ...rest } = p.functionResponse;
          return { ...p, functionResponse: rest };
        }
        return p;
      })
    }));
  }

  /**
   * Build the provider request body.
   * @param {string} p provider id
   * @param {string} model
   * @param {{ system: string, contents: object[], tools: object[], temperature?: number, thoughts?: boolean }} req
   *   tools are Gemini-style function declarations ({ name, description, parameters }).
   *   thoughts: ask models that think internally to return a readable summary of it.
   */
  function buildRequest(p, model, req) {
    const contents = repairHistory(req.contents.map((c) => ({ ...c })));
    const tools = req.tools || [];
    const native = (c) => c.native && c.native.provider === p ? c.native.value : null;

    if (p === "gemini") {
      const body = {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: stripForGemini(contents)
      };
      const gen = {};
      if (typeof req.temperature === "number") gen.temperature = req.temperature;
      // Thought summaries exist only on thinking models (2.5 and later).
      if (req.thoughts && /^gemini-(2\.5|[3-9])/.test(model)) gen.thinkingConfig = { includeThoughts: true };
      if (Object.keys(gen).length) body.generationConfig = gen;
      if (tools.length) body.tools = [{ functionDeclarations: tools }];
      return body;
    }

    const schemas = tools.map((t) => ({ name: t.name, description: t.description, parameters: jsonSchema(t.parameters) }));

    if (p === "local") {
      // Chat-template messages for Transformers.js. Model turns are replayed as the model wrote them.
      const messages = [{ role: "system", content: req.system }];
      for (const c of contents) {
        const n = native(c);
        if (n) { messages.push({ role: "assistant", content: n }); continue; }
        if (c.role === "model") {
          const parts = c.parts || [];
          const text = parts.filter((part) => part.text && !part.thought).map((part) => part.text).join("\n");
          const call = parts.find((part) => part.functionCall);
          messages.push({ role: "assistant", content: text + (call ? lfmCall(call.functionCall.name, call.functionCall.args) : "") });
          continue;
        }
        for (const part of c.parts || []) {
          if (part.functionResponse) messages.push({ role: "tool", content: JSON.stringify(part.functionResponse.response) });
          else if (part.text) messages.push({ role: "user", content: part.text });
        }
      }
      return { model: LOCAL_MODELS[model] ? LOCAL_MODELS[model].repo : model, messages, tools: schemas.map((t) => ({ type: "function", function: t })) };
    }

    if (p === "openai") {
      const input = contents.flatMap((c) => {
        const n = native(c);
        if (n) return n;
        return (c.parts || []).flatMap((part) => {
          if (part.functionCall) {
            return [{ type: "function_call", call_id: part.functionCall.id, name: part.functionCall.name, arguments: JSON.stringify(part.functionCall.args || {}) }];
          }
          if (part.functionResponse) {
            return [{ type: "function_call_output", call_id: part.functionResponse.id, output: JSON.stringify(part.functionResponse.response) }];
          }
          if (part.text) return [{ role: c.role === "model" ? "assistant" : "user", content: part.text }];
          return [];
        });
      });
      const body = { model, instructions: req.system, input, store: false, include: ["reasoning.encrypted_content"] };
      if (schemas.length) {
        body.tools = schemas.map((t) => ({ type: "function", ...t, strict: false }));
        body.parallel_tool_calls = false;
      }
      return body;
    }

    if (p === "anthropic") {
      const messages = contents.map((c) => {
        const n = native(c);
        if (n) return { role: "assistant", content: n };
        return {
          role: c.role === "model" ? "assistant" : "user",
          content: (c.parts || []).flatMap((part) => {
            if (part.functionCall) return [{ type: "tool_use", id: part.functionCall.id, name: part.functionCall.name, input: part.functionCall.args || {} }];
            if (part.functionResponse) {
              const r = part.functionResponse.response;
              return [{ type: "tool_result", tool_use_id: part.functionResponse.id, content: JSON.stringify(r), is_error: !!(r && r.ok === false) }];
            }
            if (part.text) return [{ type: "text", text: part.text }];
            return [];
          })
        };
      }).filter((m) => m.content.length);
      const body = { model, system: req.system, max_tokens: 4096, messages };
      if (schemas.length) {
        body.tools = schemas.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
        body.tool_choice = { type: "auto", disable_parallel_tool_use: true };
      }
      return body;
    }

    // OpenRouter: OpenAI-compatible chat completions.
    const messages = [{ role: "system", content: req.system }];
    for (const c of contents) {
      const n = native(c);
      if (n) { messages.push(n); continue; }
      const calls = (c.parts || []).filter((part) => part.functionCall);
      if (c.role === "model" && calls.length) {
        const text = (c.parts || []).filter((part) => part.text).map((part) => part.text).join("\n");
        messages.push({
          role: "assistant",
          content: text || null,
          tool_calls: calls.map((part) => ({ id: part.functionCall.id, type: "function", function: { name: part.functionCall.name, arguments: JSON.stringify(part.functionCall.args || {}) } }))
        });
        continue;
      }
      for (const part of c.parts || []) {
        if (part.functionResponse) messages.push({ role: "tool", tool_call_id: part.functionResponse.id, content: JSON.stringify(part.functionResponse.response) });
        else if (part.text) messages.push({ role: c.role === "model" ? "assistant" : "user", content: part.text });
      }
    }
    const body = { model, messages };
    if (schemas.length) {
      body.tools = schemas.map((t) => ({ type: "function", function: t }));
      // Ask for one call per step. Don't add provider.require_parameters: free endpoints
      // don't list parallel_tool_calls, so it would rule them all out (404 "No endpoints found").
      // Where a provider ignores the flag, repairHistory() covers the extra calls.
      body.parallel_tool_calls = false;
    }
    return body;
  }

  function parseArgs(value) {
    try {
      const parsed = typeof value === "string" ? JSON.parse(value || "{}") : value;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch (_) {}
    return { __invalid_arguments: String(value) };
  }

  /* ------------------------------------------------- in-browser tool calls */

  /** One call in LFM's pythonic syntax, quoted the way its chat template quotes arguments. */
  function lfmCall(name, args) {
    const fmt = (v) => typeof v === "string"
      ? "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n") + "'"
      : JSON.stringify(v);
    const list = Object.entries(args || {}).map(([k, v]) => `${k}=${fmt(v)}`).join(", ");
    return `<|tool_call_start|>[${name}(${list})]<|tool_call_end|>`;
  }

  /** First call in "<|tool_call_start|>[f(a='x', b=2), g()]<|tool_call_end|>" (JSON also accepted). */
  function parseLfmCall(body) {
    body = body.trim();
    try {
      const j = JSON.parse(body);
      const c = Array.isArray(j) ? j[0] : j;
      if (c && typeof c.name === "string") return { name: c.name, args: c.arguments || c.parameters || {} };
    } catch (_) {}
    body = body.replace(/^\[\s*/, "");
    const m = body.match(/^([A-Za-z_]\w*)\s*\(/);
    if (!m) return null;
    const args = {};
    let i = m[0].length;
    const re = /\s*,?\s*(\w+)\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\{[^}]*\}|\[[^\]]*\]|[^,)\s]+)/y;
    for (;;) {
      re.lastIndex = i;
      const a = re.exec(body);
      if (!a) break;
      i = re.lastIndex;
      let v = a[2];
      if (/^["']/.test(v)) {
        v = v.slice(1, -1).replace(/\\n/g, "\n").replace(/\\(["'\\])/g, "$1");
      } else {
        try { v = JSON.parse(v); } catch (_) { v = v === "True" ? true : v === "False" ? false : v === "None" ? null : v; }
      }
      args[a[1]] = v;
    }
    return { name: m[1], args };
  }

  /** Split a local model's raw reply into reasoning, visible text and at most one tool call. */
  function normalizeLocal(text) {
    let reasoning = "";
    let rest = text;
    const end = text.indexOf("</think>");
    if (end !== -1) {
      reasoning = text.slice(0, end).replace(/^\s*<think>/, "").trim();
      rest = text.slice(end + "</think>".length);
    }
    const start = rest.indexOf("<|tool_call_start|>");
    let call = null;
    let visible = rest;
    if (start !== -1) {
      const stop = rest.indexOf("<|tool_call_end|>", start);
      const body = rest.slice(start + "<|tool_call_start|>".length, stop === -1 ? undefined : stop);
      call = parseLfmCall(body);
      if (!call) throw new Error("the model wrote a tool call that couldn't be read: " + body.slice(0, 120));
      visible = rest.slice(0, start) + (stop === -1 ? "" : rest.slice(stop + "<|tool_call_end|>".length));
    }
    visible = visible.replace(/<\|[a-z_]+\|>/g, "").trim();
    const parts = [];
    if (reasoning) parts.push({ text: reasoning, thought: true });
    if (visible) parts.push({ text: visible });
    if (call) parts.push({ functionCall: { id: newCallId(), name: call.name, args: call.args } });
    // Replay one call per step, the way the labs run tools (parallel calls are dropped).
    const replay = (reasoning ? "<think>" + reasoning + "</think>" : "") + visible + (call ? lfmCall(call.name, call.args) : "");
    return { role: "model", parts, native: { provider: "local", value: replay } };
  }

  /** Convert a provider response into a Gemini-style model turn (with `native`). */
  function normalizeResponse(p, data) {
    const parts = [];
    let native;
    if (p === "local") return normalizeLocal(data.text || "");
    if (p === "gemini") {
      const cand = data?.candidates?.[0];
      if (!Array.isArray(cand?.content?.parts)) {
        throw new Error(cand && cand.finishReason ? "model stopped: " + cand.finishReason : "empty model response");
      }
      // Keep Gemini's turn verbatim (it may hold thought signatures); add ids for the app.
      const content = {
        role: "model",
        native: { provider: "gemini", value: cand.content },
        parts: cand.content.parts.map((part) => part.functionCall
          ? { ...part, functionCall: { ...part.functionCall, id: part.functionCall.id || newCallId() } }
          : part)
      };
      return content;
    }
    if (p === "openai") {
      if (!data) throw new Error("empty model response");
      if (data.status === "failed" || data.status === "incomplete") throw new Error("incomplete response (" + data.status + ")");
      native = data.output || [];
      for (const item of native) {
        if (item.type === "reasoning") for (const summary of item.summary || []) parts.push({thought:true,text:summary.text});
        if (item.type === "function_call") parts.push({ functionCall: { id: item.call_id, name: item.name, args: parseArgs(item.arguments) } });
        if (item.type === "message") {
          for (const block of item.content || []) {
            if (block.type === "output_text") parts.push({ text: block.text });
            else if (block.type === "refusal") parts.push({ text: block.refusal });
          }
        }
      }
    } else if (p === "anthropic") {
      if (data.stop_reason === "max_tokens") throw new Error("response was cut off (max_tokens)");
      native = data.content || [];
      for (const block of native) {
        if (block.type === "tool_use") parts.push({ functionCall: { id: block.id, name: block.name, args: parseArgs(block.input) } });
        if (block.type === "text") parts.push({ text: block.text });
      }
    } else {
      const choice = data.choices && data.choices[0];
      if (choice && choice.finish_reason === "length") throw new Error("response was cut off (length)");
      native = choice && choice.message;
      if (!native) throw new Error("empty model response");
      if (typeof native.reasoning === "string" && native.reasoning.trim()) parts.push({ text: native.reasoning.trim(), thought: true });
      if (typeof native.content === "string" && native.content) parts.push({ text: native.content });
      for (const call of native.tool_calls || []) {
        parts.push({ functionCall: { id: call.id || newCallId(), name: call.function && call.function.name, args: parseArgs(call.function && call.function.arguments) } });
      }
      // Replay only what the chat-completions API accepts back. OpenRouter asks for
      // reasoning_details to be passed back unchanged so reasoning models keep their chain.
      native = {
        role: "assistant",
        content: native.content || null,
        ...(native.tool_calls ? { tool_calls: native.tool_calls } : {}),
        ...(Array.isArray(native.reasoning_details) && native.reasoning_details.length ? { reasoning_details: native.reasoning_details } : {})
      };
    }
    return { role: "model", parts, native: { provider: p, value: native } };
  }

  function endpointFor(p, model) {
    return p === "gemini"
      ? `${PROVIDERS.gemini.endpoint}/${encodeURIComponent(model)}:generateContent`
      : PROVIDERS[p].endpoint;
  }

  /**
   * Send one model step.
   * @returns {Promise<{ content: object, exchange: { provider, endpoint, request, response } }>}
   *   content: Gemini-style model turn to append to history.
   *   exchange: request/response for "under the hood" views (no API key in it).
   *   On failure the thrown Error carries `exchange` too.
   */
  async function callModel({ provider, key, model, system, contents, tools, temperature, thoughts, signal }) {
    if (!isProvider(provider)) throw new Error("unknown provider " + provider);
    if (needsNoKey(provider)) return callLocal({ model, system, contents, tools });
    if (!key) throw new Error("no API key set. Add one on the course home page or in Settings");
    if (!model) throw new Error("no model selected. Choose one on the course home page or in Settings");
    const body = buildRequest(provider, model, { system, contents, tools, temperature, thoughts });
    const exchange = { provider: PROVIDERS[provider].label, endpoint: endpointFor(provider, model), request: body };
    try {
      const data = await requestJSON(exchange.endpoint, {
        method: "POST", signal, redirect: "error",
        headers: { ...headers(provider, key), "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      // Reject credential echoes before a response can reach history, trace or inspection UI.
      if (key.length >= 12 && JSON.stringify(data).includes(JSON.stringify(key).slice(1, -1))) {
        throw new Error("unsafe response");
      }
      exchange.response = data;
      return { content: normalizeResponse(provider, data), exchange };
    } catch (err) {
      if (err.status) exchange.response = { status: err.status };
      err.exchange = exchange;
      throw err;
    }
  }

  /** Small request to check a key + model. Resolves to true or throws with the provider's message. */
  async function testConnection({ provider, key, model }) {
    if (needsNoKey(provider)) {
      // Don't download a model just to test: check the model id and that WebGPU works here.
      if (!LOCAL_MODELS[model]) throw new Error("choose one of the listed in-browser models");
      if (!(await local.supported())) throw new Error("WebGPU isn't available in this browser. Try a recent Chrome or Edge on a computer with a graphics chip");
      return true;
    }
    await callModel({
      provider, key, model,
      system: "You are a connection test.",
      contents: [{ role: "user", parts: [{ text: "Reply with the single word: ready" }] }],
      tools: []
    });
    return true;
  }

  /* ------------------------------------------------------ in-browser model */

  /**
   * The "local" provider runs the model in a worker (shared/local-model-worker.js) with
   * Transformers.js on WebGPU. One model is kept loaded per page. If the worker fails
   * (for example the GPU is lost), it is stopped and the next call starts a fresh one.
   */
  const local = (() => {
    let worker = null;
    let loadedModel = null;
    let loadPromise = null;
    let loadSettle = null;
    let seq = 0;
    let gpuCheck = null;
    const pending = new Map();
    const listeners = new Set();
    const emit = (event) => listeners.forEach((fn) => { try { fn(event); } catch (_) {} });

    function reset(reason) {
      if (worker) worker.terminate();
      worker = null;
      loadedModel = null;
      if (loadSettle) loadSettle.reject(new Error(reason));
      loadPromise = null;
      loadSettle = null;
      for (const p of pending.values()) p.reject(new Error(reason));
      pending.clear();
    }

    function getWorker() {
      if (worker) return worker;
      worker = new Worker(new URL("local-model-worker.js", SCRIPT_SRC), { type: "module" });
      worker.onmessage = (e) => {
        const msg = e.data || {};
        if (msg.type === "progress") emit({ phase: "download", loadedBytes: msg.loadedBytes, totalBytes: msg.totalBytes });
        else if (msg.type === "loaded") { emit({ phase: "loaded", seconds: msg.seconds }); if (loadSettle) loadSettle.resolve(); loadSettle = null; }
        else if (msg.type === "token") emit({ phase: "generating", tokens: msg.count });
        else if (msg.type === "result") { const p = pending.get(msg.id); pending.delete(msg.id); if (p) p.resolve(msg); }
        else if (msg.type === "error") reset(/device|lost|mapAsync/i.test(msg.message)
          ? "the in-browser model stopped because the graphics chip ran out of memory or time (" + msg.message.slice(0, 160) + ")"
          : msg.message);
      };
      worker.onerror = (e) => reset("the in-browser model worker failed: " + (e.message || "unknown error"));
      return worker;
    }

    async function supported() {
      if (!gpuCheck) {
        gpuCheck = (async () => {
          try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch (_) { return false; }
        })();
      }
      return gpuCheck;
    }

    /** True when this model's weights are already in the browser cache (no download needed). */
    async function isCached(model) {
      const m = LOCAL_MODELS[model];
      if (!m || !window.caches) return false;
      try {
        const cache = await caches.open("transformers-cache");
        const keys = await cache.keys();
        return keys.some((r) => r.url.includes(m.repo) && r.url.includes(`model_${m.dtype}.onnx_data`));
      } catch (_) { return false; }
    }

    function load(model) {
      const m = LOCAL_MODELS[model];
      if (!m) return Promise.reject(new Error("unknown in-browser model " + model));
      if (loadedModel === model && loadPromise) return loadPromise;
      if (loadedModel && loadedModel !== model) reset("switching models");
      loadedModel = model;
      loadPromise = new Promise((resolve, reject) => { loadSettle = { resolve, reject }; });
      loadPromise.catch(() => {});
      supported().then((ok) => {
        if (!ok) { reset("WebGPU isn't available in this browser. Try a recent Chrome or Edge"); return; }
        emit({ phase: "download", loadedBytes: 0, totalBytes: m.sizeMB * 1e6 });
        getWorker().postMessage({ type: "load", repo: m.repo, dtype: m.dtype });
      });
      return loadPromise;
    }

    async function generate(model, messages, tools) {
      await load(model);
      const id = ++seq;
      const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      emit({ phase: "generating", tokens: 0 });
      getWorker().postMessage({ type: "generate", id, messages, tools, maxNewTokens: 512 });
      return result;
    }

    return {
      MODELS: LOCAL_MODELS,
      supported, isCached, load, generate,
      isLoaded: (model) => loadedModel === model && !!loadPromise && !loadSettle,
      /** fn({ phase: "download"|"loaded"|"generating", loadedBytes?, totalBytes?, tokens?, seconds? }); returns an unsubscribe function. */
      onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
    };
  })();

  async function callLocal({ model, system, contents, tools }) {
    if (!model || !LOCAL_MODELS[model]) throw new Error("choose an in-browser model on the course home page or in Settings");
    const body = buildRequest("local", model, { system, contents, tools: tools || [] });
    const exchange = { provider: PROVIDERS.local.label, endpoint: `in this browser (WebGPU) · ${LOCAL_MODELS[model].repo}`, request: body };
    try {
      const data = await local.generate(model, body.messages, body.tools);
      exchange.response = { text: data.text, prompt_tokens: data.promptTokens, new_tokens: data.newTokens, seconds: Number(data.seconds.toFixed(1)) };
      return { content: normalizeResponse("local", data), exchange };
    } catch (err) {
      err.exchange = exchange;
      throw err;
    }
  }

  /* ------------------------------------------------------------ model lists */

  const TTL = 24 * 60 * 60 * 1000;

  async function sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  /**
   * List models that can be used for tool calling.
   * @returns {Promise<{ models: {id, name, free?}[], fetchedAt: number, cached: boolean }>}
   *   free: true when the provider lists the model at no cost (OpenRouter).
   */
  async function listModels(p, key, force) {
    if (needsNoKey(p)) {
      return { models: Object.entries(LOCAL_MODELS).map(([id, m]) => ({ id, name: m.name, free: true })), fetchedAt: Date.now(), cached: false };
    }
    if (!key && p !== "openrouter") throw new Error("add an API key first");
    let cacheKey = null;
    try {
      cacheKey = `${PREFIX}models:v2:${p}:${await sha256(key || "")}`;
      const saved = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (!force && saved && Array.isArray(saved.models) && typeof saved.fetchedAt === "number" && Date.now() - saved.fetchedAt < TTL) {
        return { ...saved, cached: true };
      }
    } catch (_) {}

    const all = [];
    const seen = new Set();
    let cursor = "";
    for (let page = 0; page < 50; page++) {
      const url = new URL(PROVIDERS[p].models);
      if (p === "gemini") {
        url.searchParams.set("pageSize", "1000");
        if (cursor) url.searchParams.set("pageToken", cursor);
      }
      if (p === "anthropic") {
        url.searchParams.set("limit", "1000");
        if (cursor) url.searchParams.set("after_id", cursor);
      }
      const data = await requestJSON(url.href, { headers: key ? headers(p, key) : {} }, 20000);
      for (const m of data.models || data.data || []) {
        const id = p === "gemini" ? String(m.name).replace(/^models\//, "") : m.id;
        if (typeof id !== "string") continue;
        if (p === "gemini" && (!(m.supportedGenerationMethods || []).includes("generateContent") || /image|tts|robotics|computer-use|embedding|aqa/i.test(id))) continue;
        if (p === "openrouter" && !(m.supported_parameters || []).includes("tools")) continue;
        // OpenAI's list has no capability metadata; keep likely text models.
        if (p === "openai" && (!/^(gpt-|o[1345])/.test(id) || /audio|realtime|transcribe|tts|image|search|instruct|codex/.test(id))) continue;
        const entry = { id, name: m.displayName || m.display_name || m.name || id };
        const price = m.pricing || {};
        if (p === "openrouter" && (/:free$/.test(id) || (Number(price.prompt) === 0 && Number(price.completion) === 0 && price.prompt !== undefined))) entry.free = true;
        all.push(entry);
      }
      const next = p === "gemini" ? data.nextPageToken : (p === "anthropic" && data.has_more ? data.last_id : undefined);
      if (!next || seen.has(next)) break;
      seen.add(next);
      cursor = next;
    }
    if (!all.length) throw new Error("no compatible models returned");
    const result = {
      models: [...new Map(all.map((m) => [m.id, m])).values()].sort((a, b) => a.id.localeCompare(b.id)),
      fetchedAt: Date.now()
    };
    try { if (cacheKey) localStorage.setItem(cacheKey, JSON.stringify(result)); } catch (_) {}
    return { ...result, cached: false };
  }

  window.CourseProviders = {
    PROVIDERS, IDS,
    getActiveProvider, getActiveConfig, loadProfile, saveProfile, forgetKey,
    callModel, testConnection, listModels, buildRequest, newCallId, needsNoKey, local
  };
})();
