// One active attempt per lab. The UI owns the world, the attempt owns its history and pauses.
window.AgentRuntime = (() => {
  let serial = 0;
  function create() {
    let active;
    function advance(guess) {
      const resume = active?.resume;
      if (resume) {
        active.resume = null;
        resume(guess);
      }
    }
    function stop() {
      if (!active) return;
      const run = active;
      advance();
      active = null;
      run.controller.abort();
      run.emit("stop");
    }
    async function start(options) {
      stop();
      const {world, tools, execute, simulate, system, prompt, callModel, onEvent,
        auto = () => false, limit = 8, delay, onExchange} = options;
      const run = active = {id: ++serial, controller: new AbortController()};
      const {signal} = run.controller;
      const contents = [{role:"user", parts:[{text:prompt}]}];
      const events = [];
      let source = callModel ? "live" : "sim";
      function emit(type, fields = {}) {
        const event = {runId:run.id, seq:events.length+1, type, source, ...fields};
        events.push(event);
        onEvent(event, events);
      }
      run.emit = emit;
      function pause(phase) {
        if (auto()) {
          emit("pause", {phase, automatic:true});
          if (delay) return delay(signal);
          return new Promise(resolve => {
            function finish() {
              signal.removeEventListener("abort", finish);
              clearTimeout(timer);
              resolve();
            }
            const timer = setTimeout(finish, 550);
            signal.addEventListener("abort", finish, {once:true});
          });
        }
        return new Promise(resolve => {
          run.resume = resolve;
          emit("pause", {phase, automatic:false});
        });
      }
      try {
        emit("goal", {prompt});
        for (let turn=1; turn<=limit; turn++) {
          const guess = await pause("predict");
          if (active !== run) return;
          let step, content;
          if (source === "live") {
            emit("request");
            try {
              const response = await callModel({system, contents, tools, signal, thoughts:true, temperature:0.2});
              if (active !== run) return;
              onExchange?.(response.exchange);
              content = response.content;
              const parts = content?.parts;
              if (!Array.isArray(parts) || parts.some(p => !p || typeof p !== "object")) {
                throw new Error("empty model response");
              }
              const calls = parts.filter(p => p.functionCall);
              if (calls.length > 1) throw new Error("multiple calls");
              const read = flag => parts.filter(p => !!p.thought === flag && typeof p.text === "string")
                .map(p => p.text).join("\n").trim();
              const text = read(false);
              const fn = calls[0]?.functionCall;
              if (fn && (!fn.name || typeof fn.name !== "string" || !fn.id || !fn.args ||
                  typeof fn.args !== "object" || Array.isArray(fn.args) || Object.hasOwn(fn.args,"__invalid_arguments"))) {
                throw new Error("invalid call");
              }
              if (!fn && !text) throw new Error("empty model response");
              step = fn ? {kind:"tool_call", toolName:fn.name, toolArgs:fn.args, callId:fn.id, thought:text}
                        : {kind:"answer", text};
              step.reasoning = read(true);
            } catch (error) {
              if (active !== run) return;
              if (error.exchange) onExchange?.(error.exchange);
              const message = failureMessage(error);
              if (["multiple calls","invalid call","empty model response"].includes(error.message)) {
                emit("invalid", {message:message+" No action taken this turn. Start again to use the simulator."});
                return;
              }
              source = "sim";
              emit("fallback", {message:message+" Continuing with the scripted simulator."});
            }
          }
          if (source === "sim") {
            step = simulate(prompt, events, world, tools);
            if (step.kind === "tool_call") step.callId = "sim_"+run.id+"_"+turn;
          }
          const actual = step.kind === "answer" ? "answer" : step.toolName;
          const prediction = guess ? {guess, actual, correct:guess===actual} : null;
          emit(step.kind, {...step, turn, prediction});
          if (step.kind === "answer") return;
          await pause("execute");
          if (active !== run) return;
          const {toolName:name, toolArgs:args, callId:id} = step;
          const result = tools.some(t => t.name === name)
            ? execute(name,args,world) : {ok:false,data:{error:"TOOL_DISABLED"}};
          // Commit only complete pairs, including native reasoning and signatures.
          contents.push(content || {role:"model",parts:[{functionCall:{id,name,args}}]},
            {role:"user",parts:[{functionResponse:{id,name,response:{ok:result.ok,result:result.data}}}]});
          emit("observation", {callId:id, toolName:name, toolArgs:args, result,
            isError:!result.ok, errorCode:result.data.error});
        }
        emit("cap", {message:"Step cap reached. Partial attempt without a final answer."});
      } catch {
        if (active === run) emit("app_error", {message:"The app could not complete this step. Reset and try again."});
      } finally {
        if (active === run) {
          active = null;
          emit("end");
        }
      }
    }
    return {start, advance, stop, reset:stop};
  }
  function failureMessage(error) {
    if ([401,403].includes(error.status)) return "Provider denied access. Check your key and permissions.";
    if (error.status === 429) return "Provider quota or rate limit reached.";
    if (error.status) return "Provider rejected the request (HTTP "+error.status+").";
    if (error.message === "multiple calls") return "Multiple calls rejected. This lab accepts one call per turn.";
    if (error.message === "empty model response") return "Empty model reply.";
    if (error.message === "invalid call") return "Malformed tool request.";
    if (error.message === "request timed out") return "Provider timed out.";
    return "Live model unavailable. Check connectivity and model settings.";
  }
  return {create};
})();
