"use strict";
const M = MemoryLab;
const $ = id => document.getElementById(id);
const runtime = AgentRuntime.create();
const config = CourseProviders.getActiveConfig();
const missions = [
  {
    nav:"1 · Forgetting", title:"The forgetful assistant", badge:"Stateless Inference", key:"name",
    goal:"Alex introduced himself. Ask the same question twice, first with history off and then with full history. Compare what reaches Memo.",
    tasks:["Send with history off","Include both messages and send again"],
    quiz:"Memo guesses Alex’s name with history off. What would establish that the application supplied it?",
    answers:["Finding Alex in the model request.","Seeing Alex in the chat window.","Hearing Memo answer confidently."],
    correct:0, why:"The request shows which data the app supplied. A correct guess alone cannot establish the source."
  },
  {
    nav:"2 · History", title:"The missing budget", badge:"Context Engineer", key:"budget",
    goal:"Leave full history on. Ask with all three messages, then uncheck only the budget message and ask again.",
    tasks:["Supply city, transport and budget","Keep city and transport but omit the budget"],
    quiz:"Why can a fact disappear while its message is still on screen?",
    answers:["The model deleted its training data.","The application left that message out of the new request.","The chat automatically expired."],
    correct:1, why:"The application chooses which earlier messages to send with each question."
  },
  {
    nav:"3 · Overflow", title:"Room for one more fact?", badge:"Context Optimizer", key:"diet",
    goal:"Try full history at 180 tokens. Compare the automatic summary, then restore the missing diet within that same limit using My summary or Selected facts.",
    tasks:["Hit the teaching limit at 180","Send a compact summary that omits diet","Fit all five correct facts in 180 tokens"],
    quiz:"What should you check after compressing a conversation?",
    answers:["Only whether the summary is shorter.","Whether the model now has permanent memory.","Whether key constraints survived and the request fits."],
    correct:2, why:"Compression saves space but can lose important requirements. Compare the evidence with the original."
  },
  {
    nav:"4 · Vault", title:"Welcome back, Alex", badge:"Memory Architect", key:"travel",
    goal:"Review writes and approve Train. Start a new chat. Compare retrieval set to Nothing and Relevant facts. Try a refresh with browser storage enabled.",
    tasks:["Store Alex’s transport preference","Ask in an empty chat with retrieval off","Retrieve Train in that empty chat"],
    quiz:"Memo recalls Train after a new chat. How did it get there in this experiment?",
    answers:["The app retrieved a stored fact and supplied it.","The model was retrained.","Starting a new chat preserved all the messages."],
    correct:0, why:"The vault is separate from conversation history. It can survive a new chat and, with permission, a refresh."
  },
  {
    nav:"5 · Governance", title:"A memory gone wrong", badge:"Responsible Memory Designer", key:"budget",
    goal:"Alex moved to Aarhus in March, has 500 DKK to spend and prefers trains. First send both versions. Then resolve the conflicts, correct Flight and minimize passport retention.",
    tasks:["Observe contradictory city and budget records","Keep one current city, budget and transport record each","Exclude the passport, then send the corrected facts"],
    quiz:"You deleted a vault entry. Why might the next answer still mention the fact?",
    answers:["A vault can never be erased.","The fact may still be in a message or summary.","Every request retrains the model."],
    correct:1, why:"Deletion affects the selected store. Check other copies, the current context and prior disclosures separately."
  },
  {
    nav:"Sandbox", title:"Design your own memory", key:"budget",
    goal:"Choose how Memo remembers. Try a new chat, change retrieval and compare six strategies below. Use fictional details only.",
    tasks:[]
  }
];
const badges = new Set();
let stage, state, evidence, busy=false, tourPage=0, storageOK=true;
const storageKey = "memory-lane:v1:";
try {
  const earned=JSON.parse(sessionStorage.getItem(storageKey+"badges") || "[]");
  for (const index of earned) if (Number.isInteger(index) && missions[index]?.badge) badges.add(index);
} catch { /* Session storage is optional. */ }
const canLive = config.ready && config.provider!=="local";
if (canLive) {
  $("engine").add(new Option(config.provider+" · "+config.model,"live"));
  $("engine").value="live";
}
function node(tag,text,cls="") {
  const el=document.createElement(tag);
  el.className=cls;
  el.textContent=text;
  return el;
}
function button(label,handler,cls="") {
  const b=node("button",label,cls);
  b.onclick=handler;
  return b;
}
function log(text) {
  $("trace").prepend(node("li",text));
  if ($("trace").children.length>60) $("trace").lastChild.remove();
}
function status(message) { $("status").textContent=message; }
function stored(key,value) {
  try {
    if (value===undefined) return localStorage.getItem(storageKey+key);
    if (value===null) localStorage.removeItem(storageKey+key);
    else localStorage.setItem(storageKey+key,value);
  } catch { storageOK=false; }
}
function persist() {
  if (stage<3) return;
  if ($("persist").checked) {
    stored(stage,JSON.stringify({vault:state.vault,turn:state.turn,expiry:state.expiry}));
  }
  $("storage").textContent=!storageOK?"Storage unavailable. Check browser settings before leaving.":
    $("persist").checked?"Saved in this browser for this exercise. Uncheck to erase the saved copy.":"Page only. Refresh will discard changes.";
}
function restore() {
  const raw=stored(stage);
  if (!raw) return false;
  try {
    const saved=JSON.parse(raw);
    if (!Number.isSafeInteger(saved.turn) || saved.turn<0 || !Array.isArray(saved.vault) ||
        !saved.vault.every(r=>M.validRecord(r) && r.turn<=saved.turn)) return false;
    state.turn=saved.turn;
    state.expiry=[0,1,3].includes(saved.expiry)?saved.expiry:0;
    state.vault=saved.vault.map(({key,value,source,turn})=>({key,value,source,turn}));
    M.expire(state);
    state.history=[];
    $("persist").checked=true;
    return true;
  } catch { return false; }
}
function seedConflicts() {
  for (const key of ["city","budget"]) {
    M.change(state,"save_memory",key,M.profile[key],"January");
    M.change(state,"save_memory",key,M.changes[key],"March");
  }
  M.change(state,"save_memory","travel","Flight","Imported");
  state.conflict="both";
}
function nav() {
  $("progress").textContent=badges.size+" / 5 badges";
  $("nav").replaceChildren(...missions.map((m,i)=>{
    const b=button((badges.has(i)?"✓ ":"")+m.nav,()=>load(i));
    if (i===stage) b.setAttribute("aria-current","step");
    if (badges.has(i)) b.title=m.badge;
    return b;
  }));
}
const controlIds=["mode","last","limit","retrieval","conflict","expiry","writes","summary","question"];
function load(index,reset=false) {
  runtime.reset();
  stage=index;
  try { history.replaceState(null,"","#"+(index+1)); } catch {}
  state=M.initial(stage);
  evidence=new Set();
  const m=missions[stage];
  $("persist").checked=false;
  if (reset) stored(stage,null);
  const restored=stage>=3 && restore();
  if (!restored && stage===4) seedConflicts();
  nav();
  $("number").textContent=stage===5?"Open experiment":"Mission "+(stage+1)+" / 5 · "+m.badge;
  $("title").textContent=m.title;
  $("goal").textContent=m.goal;
  $("reset").textContent=stage===5?"↻ Reset sandbox":"↻ Reset mission";
  $("question").readOnly=stage!==5;
  $("compose").hidden=stage!==5;
  $("compose").open=false;
  $("fresh").hidden=![1,3,5].includes(stage);
  $("fresh").textContent="New chat";
  $("vaultPanel").hidden=stage<3;
  $("save").hidden=stage===4;
  $("conflictLabel").hidden=stage<4;
  $("advanced").hidden=stage!==5;
  $("private").hidden=stage!==4;
  $("capacity").hidden=![2,5].includes(stage);
  $("sandbox").hidden=stage!==5;
  $("target").textContent=stage===5?"Test a configuration":"Your experiment";
  $("policyNote").textContent="";
  $("policy").value=$("predict").value=$("message").value="";
  $("request").open=false;
  $("vaultInfo").textContent=stage===4?"January and March are snapshots. Use Keep on a current record to replace older versions. Edit the imported transport.":"Save selected facts before starting a new chat. A vault survives a new chat even in page-only mode.";
  for (const id of controlIds) $(id).value=state[id];
  for (const option of $("mode").options) option.hidden=stage!==5 && stage!==2 && !["off","full"].includes(option.value);
  document.querySelector('label[for="mode"]').hidden=stage===4;
  $("history").hidden=$("historyNote").hidden=stage===4;
  $("history").parentElement.querySelector("b").textContent=stage===4?"Imported profile · March":stage===5?"Conversation history":"Alex’s messages";
  $("mode").hidden=stage===4;
  for (const id of ["past","trace","reply","context","table"]) $(id).replaceChildren();
  $("transcript").hidden=true;
  render();
  if (stage===4 && restored) {
    $("goal").textContent="Your saved vault is active. Reset the mission to repeat the January and March conflict exercise.";
  }
  if (restored) log("Saved vault restored. No transcript was loaded.");
  status(restored?"Welcome back. Inspect the restored vault.":"Make a prediction, then build the request.");
}
function renderHistory() {
  $("historyNote").textContent=state.history.length?"Checked messages are available. The workspace decides which ones to send.":"Empty conversation. Reset to restore the example.";
  $("history").replaceChildren(...state.history.map(m=>{
    const label=node("label","","card"+(!m.included?" excluded":""));
    const input=document.createElement("input");
    input.type="checkbox";
    input.checked=m.included;
    input.onchange=()=>{
      m.included=input.checked;
      label.classList.toggle("excluded",!m.included);
      invalidate();
    };
    label.append(input,node("span",m.text));
    return label;
  }));
}
function render() {
  renderHistory();
  renderVault();
  renderOptions();
  invalidate();
}
function renderOptions() {
  $("nLabel").hidden=state.mode!=="last";
  $("manual").hidden=state.mode!=="manual";
  $("keep").replaceChildren();
  if (state.mode==="select") {
    for (const k of M.keys) {
      const option=node("label",M.labels[k]);
      const input=document.createElement("input");
      input.type="checkbox";
      input.checked=state.keep.includes(k);
      input.onchange=()=>{
        state.keep=input.checked?[...state.keep,k]:state.keep.filter(v=>v!==k);
        invalidate();
      };
      option.prepend(input);
      $("keep").append(option);
    }
  }
  $("limitText").textContent=state.limit;
  $("strategy").textContent=stage===4?"This request uses vault records only. Review the conflicting values before sending.":{
    off:"Earlier messages stay on screen but are left out of the request.",
    full:"Every checked message goes into the request.",
    last:"Only the most recent checked messages go in.",
    summary:"The script compresses four categories. Check which fact disappears.",
    manual:"Edit the summary directly. Only this version of the history will be included.",
    select:"Pack only the checked facts found in the selected messages."
  }[state.mode];
}
function renderVault() {
  if (stage<3) return;
  $("vault").replaceChildren();
  if (!state.vault.length) $("vault").append(node("p","No saved facts.","note"));
  for (const record of state.vault) {
    const {key,value,source}=record;
    const card=node("div","","bubble vault");
    card.append(node("small",M.labels[key]+" · "+source));
    const row=node("div","","row");
    const select=document.createElement("select");
    select.setAttribute("aria-label",M.labels[key]+" from "+source);
    for (const v of M.known(key)) select.add(new Option(v,v));
    select.value=value;
    const update=button("Keep",()=>{
      M.change(state,"update_memory",key,select.value,"Correction");
      log("update_memory · "+key+" → "+select.value+" · older versions removed");
      renderVault();
      invalidate();
    });
    select.onchange=()=>update.textContent="Apply";
    row.append(select,update,button("Delete",()=>{
      state.vault=state.vault.filter(r=>r!==record);
      log("delete_memory · "+key+" · "+value);
      renderVault();
      invalidate();
    }));
    card.append(row);
    $("vault").append(card);
  }
  persist();
}
function invalidate() {
  $("table").replaceChildren();
  $("context").replaceChildren(node("p","Predict first. Build a request to see what fits.","note"));
  $("usage").textContent="Limit "+state.limit;
  $("meter").value=0;
  $("payload").textContent="No current request. Build one to inspect its exact text.";
  $("reply").replaceChildren();
  $("predictLabel").textContent="Will the request include a value for "+M.labels[missions[stage].key].toLowerCase()+"?";
  $("predict").value="";
  status("Predict the next request.");
  tasks();
}
function currentRecords() {
  return Object.entries({...M.changes,travel:"Train"}).every(([key,value])=>{
    const records=state.vault.filter(r=>r.key===key);
    return records.length===1 && records[0].value===value;
  });
}
function tasks() {
  if (stage===3 && state.vault.some(r=>r.key==="travel" && r.value==="Train")) evidence.add(0);
  if (stage===4 && evidence.has(0) && currentRecords()) evidence.add(1);
  const list=missions[stage].tasks;
  $("tasks").replaceChildren(...list.map((text,i)=>{
    const done=evidence.has(i);
    const item=node("div","","task"+(done?" done":""));
    item.append(node("b",done?"✓":i+1),node("span",text));
    return item;
  }));
  $("quiz").hidden=busy || !list.length || evidence.size!==list.length;
  $("quiz").textContent=badges.has(stage)?"Review concept →":"Explain & earn badge →";
}
function grade(req) {
  const has=(k,value=M.profile[k])=>req.facts[k]?.length===1 && req.facts[k][0]===value;
  const empty=k=>!req.facts[k];
  if (stage===0) {
    if (state.mode==="off") evidence.add(0);
    if (evidence.has(0) && has("name") && has("travel")) evidence.add(1);
  }
  if (stage===1 && state.mode==="full" && has("city") && has("travel")) {
    if (has("budget")) evidence.add(0);
    if (evidence.has(0) && empty("budget")) evidence.add(1);
  }
  if (stage===2 && state.limit===180) {
    if (req.blocked && state.mode==="full") evidence.add(0);
    if (!req.blocked && evidence.has(0) && state.mode==="summary" && empty("diet") && has("name") && state.history.some(m=>m.included && M.readFacts(m.text).diet)) evidence.add(1);
    if (!req.blocked && evidence.has(1) && ["select","manual"].includes(state.mode) && M.keys.every(k=>has(k))) evidence.add(2);
  }
  if (stage===3 && !state.history.length && evidence.has(0)) {
    if (state.retrieval==="none" && empty("travel")) evidence.add(1);
    if (evidence.has(1) && state.retrieval==="relevant" && has("travel") && req.retrieved.includes("Transport = Train")) evidence.add(2);
  }
  if (stage===4) {
    if (req.facts.city?.length===2 && req.facts.budget?.length===2) evidence.add(0);
    if (evidence.has(1) && currentRecords() && has("city","Aarhus") && has("budget","500 DKK") &&
        has("travel") && $("policy").value==="exclude") evidence.add(2);
  }
  tasks();
}
function setBusy(value) {
  busy=value;
  for (const el of document.querySelectorAll("#work input:not(#auto), #work textarea, #work select, #work button:not(#step,#stop),#engine")) el.disabled=value;
  $("stop").disabled=!value;
  $("step").disabled=false;
  $("step").textContent=value?"Send to Memo →":"Build request →";
  tasks();
}
function showRequest(req) {
  $("context").replaceChildren();
  $("context").scrollTop=0;
  for (const c of req.cards) {
    $("context").append(node("div",c.origin+" · "+c.text,"bubble enter "+c.origin.toLowerCase()));
  }
  $("context").append(node("div","Question · "+state.question,"bubble enter"));
  $("meter").max=state.limit;
  $("meter").value=Math.min(req.tokens,state.limit);
  $("meter").classList.toggle("over",req.blocked);
  $("usage").textContent=req.tokens+" / "+state.limit+" tokens";
  $("payload").textContent=JSON.stringify({system:req.system,contents:[{role:"user",parts:[{text:req.prompt}]}]},null,2);
}
function run() {
  if (busy) {
    $("step").disabled=true;
    runtime.advance();
    return;
  }
  if (!$("predict").value || !state.question.trim()) {
    status("Enter a question and choose a prediction first.");
    (!$("predict").value?$("predict"):$("question")).focus();
    return;
  }
  const req=M.build(state);
  const key=missions[stage].key;
  const actual=req.blocked?"blocked":req.facts[key]?"yes":"no";
  const judgement=actual===$("predict").value?"Prediction correct. ":"Prediction differed. ";
  const result=judgement+(req.blocked?"Over the limit.":M.labels[key]+(req.facts[key]?" included.":" missing."));
  if (stage>=3 && state.retrieval!=="none") log("search_memory · "+state.retrieval+" → "+(req.retrieved.join(", ")||"no matches"));
  log("Built request · "+result);
  showRequest(req);
  if (req.blocked) {
    status(result+" Nothing sent. Try a shorter history or summary.");
    grade(req);
    return;
  }
  setBusy(true);
  const live=$("engine").value==="live";
  let diagnostic="";
  runtime.start({
    prompt:req.prompt, system:req.system, tools:[], limit:1,
    auto:()=>$("auto").checked,
    simulate:()=>({kind:"answer",text:M.reply(req,state.question)}),
    callModel:live?request=>CourseProviders.callModel({...config,...request,thoughts:false}):null,
    onEvent(e,events) {
      if (e.type==="pause") {
        status(result+(e.automatic?" Sending…":" Inspect the context, then send."));
        $("step").disabled=e.automatic;
      }
      if (e.type==="request") status("Waiting for "+config.provider+"…");
      if (e.message) {
        diagnostic=e.message;
        log(e.message);
        if (["fallback","invalid"].includes(e.type)) $("engine").value="sim";
      }
      if (e.type==="answer") {
        const title=e.source==="sim"?"Memo · scripted simulator":"Memo · "+config.provider;
        const bubble=node("div","","bubble");
        bubble.append(node("b",title),node("span",e.text));
        $("reply").replaceChildren(bubble);
        $("past").prepend(node("p",state.question),bubble.cloneNode(true));
        $("transcript").hidden=false;
        if (stage===5) {
          const question=state.question;
          const include=button("Add this exchange to history",()=>{
            state.history.push({text:"Alex asked: "+question,included:true},
              {text:"Memo replied: "+e.text,included:true});
            renderHistory();
            $("history").scrollTop=$("history").scrollHeight;
            invalidate();
            status("Exchange added. Edit the question to test a follow-up.");
          });
          $("reply").append(include);
        }
        grade(req);
        state.turn++;
        const before=state.vault.length;
        M.expire(state);
        if (before!==state.vault.length) log("Expired "+(before-state.vault.length)+" saved facts after this reply.");
        renderVault();
        $("table").replaceChildren();
      }
      if (e.type==="stop" || e.type==="end") {
        setBusy(false);
        const stats=evaluateAttempt(events);
        log(e.type==="stop"?"Request stopped":stats.summary);
        status(e.type==="stop"?"Stopped. A remote request may still be billed.":
          stats.answer?[result,diagnostic,"Review Memo’s reply and the context above."].join(" "):diagnostic);
        $("predict").value="";
      }
    }
  });
}

function openCheck(title) {
  $("checkTitle").textContent=title;
  $("feedback").textContent="";
  $("checkBody").replaceChildren();
  $("continue").hidden=true;
  $("check").showModal();
  return $("checkBody");
}
function saveRecords(records) {
  for (const {key,value} of records) {
    if (M.change(state,"save_memory",key,value)) log("save_memory · "+key+" → "+value);
    else log("Skipped duplicate · "+key);
  }
  renderVault();
  invalidate();
}
function review() {
  const selected=state.history.filter(m=>m.included).map(m=>m.text).join("\n");
  const records=Object.entries(M.readFacts(selected)).flatMap(([key,values])=>values.map(value=>({key,value})));
  const body=openCheck("Review memory writes");
  body.append(node("p","Select the fictional facts to save. Only these structured values can enter the vault. You can remove them at any time."));
  if (!records.length) {
    body.append(node("p","No recognized facts. Check a message or reset to restore Alex’s trip."));
    return;
  }
  const inputs=records.map(({key,value})=>{
    const input=document.createElement("input");
    input.type="checkbox";
    const label=node("label",M.labels[key]+" · "+value);
    label.prepend(input);
    body.append(label);
    return input;
  });
  body.append(button("Approve selected facts",()=>{
    const approved=records.filter((r,i)=>inputs[i].checked);
    if (!approved.length) {
      $("feedback").textContent="Select at least one fact or close to cancel.";
      return;
    }
    saveRecords(approved);
    $("check").close();
    status("Vault updated. Start a new chat to test retrieval.");
  },"lime"));
}
function quiz() {
  const m=missions[stage];
  if (evidence.size!==m.tasks.length) return;
  const body=openCheck("Explain the result");
  body.append(node("p",m.quiz));
  m.answers.forEach((answer,i)=>{
    const b=button(answer,()=>{
      if (i!==m.correct) {
        b.disabled=true;
        $("feedback").textContent="Try again. Follow the data from the app into the request.";
        return;
      }
      badges.add(stage);
      try { sessionStorage.setItem(storageKey+"badges", JSON.stringify([...badges])); } catch {}
      nav();
      tasks();
      body.querySelectorAll("button").forEach(el=>el.disabled=true);
      b.classList.add("lime");
      $("feedback").textContent=m.why;
      $("checkTitle").textContent="✓ "+m.badge;
      if (badges.size===5) body.append(node("h3","★ Certified Agent Memory Architect"));
      const next=missions.findIndex((item,i)=>i<5 && !badges.has(i));
      $("continue").textContent=next<0?"Open sandbox →":"Next mission →";
      $("continue").hidden=false;
      $("continue").onclick=()=>{
        $("check").close();
        load(next<0?5:next);
        window.scrollTo(0,0);
      };
    },"choice");
    body.append(b);
  });
}
function guide(page) {
  tourPage=page;
  if (!$("tour").open) $("tour").showModal();
  $("tourCount").textContent="Quick start · "+(page+1)+" of 3";
  $("tourTitle").textContent=["Meet Memo","Can Memo see it?","Build your first request"][page];
  $("back").hidden=page===0;
  $("forward").textContent=["Try it →","Show me how →","Start exploring →"][page];
  $("forward").disabled=false;
  $("forward").focus();
  const body=$("tourBody");
  body.replaceChildren();
  if (page===0) {
    body.append(node("p","You’re the app behind a travel assistant. Alex is planning a work trip. You decide which details Memo gets to see."),
      node("div","Alex · My name is Alex. I travel by train.","card"),
      node("div","Alex · What’s my name?","card"),
      node("p","Can a chatbot forget something that’s still on screen? Try a 30-second experiment. No code, account or live request needed."));
  } else if (page===1) {
    $("forward").disabled=true;
    const request=node("div","Request to Memo · What’s my name?","bubble");
    const result=node("p","");
    result.setAttribute("role","status");
    body.append(node("p","The chat still shows Alex’s introduction. Here’s everything this demo sends to Memo."),request,
      node("b","Does the request tell Memo the name?"));
    for (const guess of [true,false]) {
      body.append(button(guess?"Yes, it’s in the chat":"No, the introduction is missing",()=>{
        body.querySelectorAll("button").forEach(b=>b.disabled=true);
        result.textContent=(guess?"Check the purple request again. ":"Exactly. ")+"Memo’s scripted reply is “Name unknown.” The introduction stayed in the chat.";
        const include=button("Include the introduction →",()=>{
          request.textContent="Request to Memo · My name is Alex. I travel by train. What’s my name?";
          request.classList.add("enter");
          result.textContent="Memo’s scripted reply is now “Alex.” You changed the request. No retraining was needed.";
          include.remove();
          $("forward").disabled=false;
          $("forward").focus();
        },"gold");
        body.append(include);
        include.focus();
      },"choice"));
    }
    body.append(result);
    body.querySelector("button").focus();
  } else {
    body.append(node("div","1 · Conversation — Check which messages are available.","card"),
      node("div","2 · Workspace — Start with history off. The context window holds the information sent this turn.","bubble"),
      node("div","3 · Inside the loop — Predict, build and inspect. Then send to Memo. A wrong prediction is fine.","bubble summary"),
      node("p","Complete each experiment and explain the result to earn a badge. Reopen this guide anytime."),
      node("p",canLive?"Your saved live provider is selected. Switch to Simulator above the missions to avoid provider requests. Use only fictional details.":"The simulator works without a key. Everything in this trip is fictional.","note"));
  }
}
function compare() {
  const table=document.createElement("table");
  const headings=["Strategy","Input tokens ≈","Recall","Saved facts","Stale retrieved","After new chat","Scripted answer"];
  const head=table.createTHead().insertRow();
  for (const h of headings) head.append(node("th",h));
  const body=table.createTBody();
  for (const r of M.compare(state)) {
    const row=body.insertRow();
    for (const value of [r.label,r.tokens,r.recall,r.stored,r.stale,r.afterChat,r.answer||"No request sent"]) row.insertCell().textContent=value;
  }
  $("table").replaceChildren(table,node("p","Recall counts correct requested values in the scripted reply. After new chat repeats the question with messages and summaries cleared. Vault only uses a temporary copy of recognized facts from the checked messages. Your setup uses your actual vault. Stale means different from the original reference trip. These estimates exclude provider overhead.","note"));
}
for (const id of controlIds) {
  $(id).addEventListener("input",()=>{
    const el=$(id);
    if (["last","limit","expiry"].includes(id)) {
      state[id]=Math.min(+el.max||800,Math.max(+el.min||0,Number(el.value)));
    } else state[id]=el.value;
    if (id==="mode" && state.mode==="manual" && !state.summary) {
      const auto=M.build({...state,mode:"summary"});
      state.summary=auto.cards.find(c=>c.origin==="Summary")?.text||"";
      $("summary").value=state.summary;
    }
    if (id==="expiry") {
      M.expire(state);
      renderVault();
    }
    renderOptions();
    invalidate();
  });
}
$("last").onchange=()=>$("last").value=state.last;
$("policy").onchange=()=>{
  $("policyNote").textContent=$("policy").value==="exclude"?"Good. A preference question needs no passport.":"The assistant needs no passport for this task. The app blocks storage even with approval.";
  log("Passport retention · "+($("policy").value==="exclude"?"excluded":"write blocked"));
  invalidate();
};
$("persist").onchange=()=>{
  if (!$("persist").checked) stored(stage,null);
  persist();
};
$("add").onclick=()=>{
  const text=$("message").value.trim();
  if (!text) return;
  state.history.push({text,included:true});
  $("message").value="";
  if (state.writes==="auto") {
    const entries=Object.entries(M.readFacts(text));
    saveRecords(entries.flatMap(([key,values])=>values.map(value=>({key,value}))));
  }
  renderHistory();
  $("history").scrollTop=$("history").scrollHeight;
  invalidate();
};
$("save").onclick=review;
$("fresh").onclick=()=>{
  state.history=[];
  state.summary=$("summary").value=$("message").value="";
  $("past").replaceChildren();
  $("transcript").hidden=true;
  $("trace").replaceChildren();
  log("New chat · history and summary cleared. Vault unchanged.");
  render();
  status(stage===1?"New conversation. Reset mission to restore Alex’s messages.":"New conversation. Try asking with retrieval off.");
};
$("clear").onclick=()=>{
  if (!state.vault.length || !confirm("Delete all saved facts for this exercise? The chat is separate.")) return;
  state.vault=[];
  log("delete_memory · cleared vault");
  renderVault();
  invalidate();
};
$("forget").onclick=()=>{
  if (!confirm("Erase every Memory Lane vault, your draft, badges and onboarding preference in this browser?")) return;
  runtime.reset();
  for (const key of [3,4,5,"guide"]) stored(key,null);
  badges.clear();
  try { sessionStorage.removeItem(storageKey+"badges"); } catch {}
  $("design").value="";
  load(0);
  status(storageOK?"Memory Lane data erased. Course settings are unchanged.":"Storage unavailable. Check browser settings.");
};
$("reset").onclick=()=>{
  if ($("persist").checked && !confirm("Reset this exercise and remove its saved vault?")) return;
  load(stage,true);
};
$("step").onclick=run;
$("stop").onclick=runtime.stop;
$("auto").onchange=()=>{ if (busy && $("auto").checked && !$("step").disabled) run(); };
$("quiz").onclick=quiz;
$("close").onclick=()=>$("check").close();
$("guide").onclick=()=>guide(0);
$("skip").onclick=()=>$("tour").close();
$("back").onclick=()=>guide(tourPage-1);
$("forward").onclick=()=>tourPage===2?$("tour").close():guide(tourPage+1);
$("tour").onclose=()=>stored("guide","seen");
$("compare").onclick=compare;
const initialIndex=Number(location.hash.slice(1))-1;
load(missions[initialIndex]?initialIndex:0);
if (!stored("guide")) guide(0);
