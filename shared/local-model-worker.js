/* AI Agent Course: runs an in-browser model with Transformers.js on WebGPU.
 *
 * Started by shared/providers.js as a module worker, so a slow generation never freezes the page.
 * Messages in:  { type: "load", repo, dtype }
 *               { type: "generate", id, messages, tools, maxNewTokens }
 * Messages out: { type: "progress", loadedBytes, totalBytes }
 *               { type: "loaded", repo, seconds }
 *               { type: "token", id, count }
 *               { type: "result", id, text, promptTokens, newTokens, seconds }
 *               { type: "error", id?, message }
 * The weights come from huggingface.co and are kept in the browser's Cache Storage
 * ("transformers-cache"), so only the first visit downloads them.
 */
import { AutoTokenizer, AutoModelForCausalLM, TextStreamer, env }
  from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0";

env.allowLocalModels = false;

let tokenizer = null;
let model = null;
let loadedRepo = null;
let loading = null;

async function load(repo, dtype) {
  if (loadedRepo === repo && model) return;
  if (model) { try { await model.dispose(); } catch (_) {} model = null; loadedRepo = null; }
  const files = {};
  const progress_callback = (p) => {
    if (p.status !== "progress" || !p.file) return;
    files[p.file] = p;
    let loadedBytes = 0, totalBytes = 0;
    for (const f of Object.values(files)) { loadedBytes += f.loaded || 0; totalBytes += f.total || 0; }
    self.postMessage({ type: "progress", loadedBytes, totalBytes });
  };
  const t0 = performance.now();
  tokenizer = await AutoTokenizer.from_pretrained(repo, { progress_callback });
  model = await AutoModelForCausalLM.from_pretrained(repo, { dtype, device: "webgpu", progress_callback });
  loadedRepo = repo;
  self.postMessage({ type: "loaded", repo, seconds: (performance.now() - t0) / 1000 });
}

async function generate({ id, messages, tools, maxNewTokens }) {
  const inputs = tokenizer.apply_chat_template(messages, {
    tools: tools && tools.length ? tools : undefined,
    add_generation_prompt: true,
    return_dict: true
  });
  const promptTokens = inputs.input_ids.dims[1];
  let count = 0;
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    callback_function: () => {},
    token_callback_function: () => { count++; if (count % 8 === 0) self.postMessage({ type: "token", id, count }); }
  });
  const t0 = performance.now();
  const out = await model.generate({ ...inputs, max_new_tokens: maxNewTokens || 512, do_sample: false, streamer });
  const seconds = (performance.now() - t0) / 1000;
  const newIds = out.slice(null, [promptTokens, null]);
  const raw = tokenizer.batch_decode(newIds, { skip_special_tokens: false })[0];
  // Keep tool-call markers; drop the end-of-turn token and anything after it.
  const text = raw.replace(/<\|im_end\|>[\s\S]*$/, "").replace(/<\|endoftext\|>/g, "");
  self.postMessage({ type: "result", id, text, promptTokens, newTokens: newIds.dims[1], seconds });
}

self.onmessage = async (e) => {
  const msg = e.data || {};
  try {
    if (msg.type === "load") {
      loading = load(msg.repo, msg.dtype);
      await loading;
    } else if (msg.type === "generate") {
      if (loading) await loading;
      if (!model) throw new Error("model is not loaded");
      await generate(msg);
    }
  } catch (err) {
    self.postMessage({ type: "error", id: msg.id, message: String((err && err.message) || err) });
  }
};
