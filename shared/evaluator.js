// Derive statistics and evidence from completed request/result pairs in one attempt.
window.evaluateAttempt = events => {
  const pending = new Map(), actions = [], predictions = [];
  let live = 0, sim = 0, turns = 0, answer = false, mixed = false;
  for (const e of events) {
    if (e.runId !== events[0].runId) continue;
    if (e.type === "request") live++;
    if (e.type === "fallback") mixed = true;
    if (e.type === "tool_call" || e.type === "answer") {
      turns++;
      if (e.source === "sim") sim++;
      if (e.prediction) predictions.push(e.prediction);
      if (e.type === "answer") answer = !!e.text.trim();
      else pending.set(e.callId,e);
    }
    if (e.type === "observation") {
      const call = pending.get(e.callId);
      if (call && call.toolName === e.toolName && call.seq < e.seq) {
        actions.push({...e, toolArgs:call.toolArgs});
        pending.delete(e.callId);
      }
    }
  }
  const score = {right:predictions.filter(p=>p.correct).length, total:predictions.length};
  const errors = actions.filter(a=>a.isError).map(a=>a.errorCode);
  const summary = [
    mixed ? "Mixed run (live → simulator)" : live ? "Live" : "Scripted simulator",
    turns+" turns", live+" live requests", sim+" simulator steps", actions.length+" tools executed",
    errors.length ? "Errors: "+errors.join(", ") : "No tool errors",
    score.total ? score.right+"/"+score.total+" predictions correct" : "No predictions"
  ].join(" · ");
  return {actions, answer, turns, live, sim, mixed, score, errors, summary};
};
