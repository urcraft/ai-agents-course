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
    }
  };
  const IDS = Object.keys(PROVIDERS);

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
    return { provider, ...profile, ready: !!(profile.key && profile.model) };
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
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 60000);
    let res;
    try {
      res = await fetch(url, { ...init, signal: ctrl.signal });
    } catch (err) {
      throw new Error(err.name === "AbortError" ? "request timed out" : "network error or the browser blocked the request");
    } finally {
      clearTimeout(timer);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data && data.error)) {
      const err = new Error(errorMessage(data, res.status));
      err.status = res.status;
      err.data = data;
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
    return contents.map((c) => ({
      role: c.role,
      parts: (c.parts || []).map((p) => {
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

  /** Convert a provider response into a Gemini-style model turn (with `native`). */
  function normalizeResponse(p, data) {
    const parts = [];
    let native;
    if (p === "gemini") {
      const cand = data.candidates && data.candidates[0];
      if (!cand || !cand.content || !cand.content.parts) {
        throw new Error(cand && cand.finishReason ? "model stopped: " + cand.finishReason : "empty model response");
      }
      // Keep Gemini's turn verbatim (it may hold thought signatures); add ids for the app.
      const content = {
        role: "model",
        parts: cand.content.parts.map((part) => part.functionCall
          ? { ...part, functionCall: { ...part.functionCall, id: part.functionCall.id || newCallId() } }
          : part)
      };
      return content;
    }
    if (p === "openai") {
      if (data.status === "failed" || data.status === "incomplete") throw new Error("incomplete response (" + data.status + ")");
      native = data.output || [];
      for (const item of native) {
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
  async function callModel({ provider, key, model, system, contents, tools, temperature, thoughts }) {
    if (!isProvider(provider)) throw new Error("unknown provider " + provider);
    if (!key) throw new Error("no API key set. Add one on the course home page or in Settings");
    if (!model) throw new Error("no model selected. Choose one on the course home page or in Settings");
    const body = buildRequest(provider, model, { system, contents, tools, temperature, thoughts });
    const exchange = { provider: PROVIDERS[provider].label, endpoint: endpointFor(provider, model), request: body };
    try {
      const data = await requestJSON(exchange.endpoint, {
        method: "POST",
        headers: { ...headers(provider, key), "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      exchange.response = data;
      return { content: normalizeResponse(provider, data), exchange };
    } catch (err) {
      if (err.data && !exchange.response) exchange.response = err.data;
      err.exchange = exchange;
      throw err;
    }
  }

  /** Small request to check a key + model. Resolves to true or throws with the provider's message. */
  async function testConnection({ provider, key, model }) {
    await callModel({
      provider, key, model,
      system: "You are a connection test.",
      contents: [{ role: "user", parts: [{ text: "Reply with the single word: ready" }] }],
      tools: []
    });
    return true;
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
    callModel, testConnection, listModels, buildRequest, newCallId
  };
})();
