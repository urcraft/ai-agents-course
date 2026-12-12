const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const context = vm.createContext({window:{}});
vm.runInContext(fs.readFileSync("memory.js","utf8"),context);
const M = context.window.MemoryLab;

test("the chat can show a fact while the model gets no history",()=>{
  const s=M.initial(0);
  const request=M.build(s);
  assert.match(s.history[0].text,/Alex/);
  assert.doesNotMatch(request.system+request.prompt,/Alex|train/i);
  assert.match(M.reply(request,s.question),/Name: unknown/);
  s.mode="full";
  assert.match(M.reply(M.build(s),s.question),/Alex.*Train/);
});

test("omitted and truncated messages stay out of the payload",()=>{
  const s=M.initial(1);
  s.history[1].included=false;
  assert.doesNotMatch(M.build(s).prompt,/800/);
  assert.match(M.build(s).prompt,/Odense/);
  s.mode="last";
  s.last=1;
  assert.doesNotMatch(M.build(s).prompt,/Odense/);
  assert.match(M.build(s).prompt,/train/);
});

test("a lossy summary fits and the learner can restore the diet two ways",()=>{
  const s=M.initial(2);
  assert.ok(M.build(s).blocked);
  s.mode="summary";
  const compressed=M.build(s);
  assert.ok(!compressed.blocked && !compressed.facts.diet);
  s.mode="manual";
  s.summary=compressed.cards[0].text+"; Diet = Vegetarian";
  assert.equal(Object.keys(M.build(s).facts).length,5);
  s.mode="select";
  s.keep=M.keys.slice();
  assert.ok(!M.build(s).blocked);
  assert.equal(Object.keys(M.build(s).facts).length,5);
});

test("relevant retrieval is separate from storage and deleting a fact leaves chat intact",()=>{
  const s=M.initial(3);
  for (const k of M.keys) M.change(s,"save_memory",k,M.profile[k]);
  const request=M.build(s);
  assert.equal(request.retrieved.length,1);
  assert.doesNotMatch(request.prompt,/Odense|Alex|800/);
  s.retrieval="none";
  assert.equal(M.build(s).cards.length,0);
  s.retrieval="all";
  assert.equal(M.build(s).cards.length,5);
  M.change(s,"delete_memory","travel");
  assert.equal(M.build(s).facts.travel,undefined);
  s.mode="full";
  assert.equal(M.build(s).facts.travel[0],"Train");
});

test("vault rejects duplicates, invented values, arbitrary actions and identifiers",()=>{
  const s=M.initial(5);
  assert.ok(M.change(s,"save_memory","name","Alex"));
  for (const args of [["save_memory","name","Alex"],["update_memory","name","someone"],
    ["save_memory","passport","TEST-000"],["erase","name"],["save_memory","__proto__","Train"]]) {
    assert.equal(M.change(s,...args),false);
  }
  assert.equal(s.vault.length,1);
  assert.equal(s.vault[0].value,"Alex");
});

test("asking suppresses conflicting values, keeping a correction removes stale copies",()=>{
  const s=M.initial(4);
  M.change(s,"save_memory","budget","800 DKK","January");
  M.change(s,"save_memory","budget","500 DKK","March");
  assert.match(M.build(s).prompt,/500/);
  assert.doesNotMatch(M.build(s).prompt,/800/);
  s.conflict="both";
  assert.equal(M.build(s).facts.budget.length,2);
  s.conflict="ask";
  const req=M.build(s);
  assert.doesNotMatch(req.prompt,/500|800/);
  assert.match(M.reply(req,s.question),/clarify/);
  M.change(s,"update_memory","budget","500 DKK","Correction");
  assert.equal(s.vault.length,1);
  assert.equal(M.build(s).facts.budget[0],"500 DKK");
});

test("expiration applies by completed turns, per record",()=>{
  const s=M.initial(5);
  s.expiry=3;
  M.change(s,"save_memory","city","Odense");
  s.turn=2;
  M.change(s,"save_memory","budget","500 DKK");
  M.expire(s);
  assert.equal(s.vault.length,2);
  s.turn++;
  M.expire(s);
  assert.equal(s.vault.length,1);
  assert.equal(s.vault[0].key,"budget");
});

test("comparison runs six isolated simulations and measures retained facts",()=>{
  const s=M.initial(5);
  M.change(s,"save_memory","budget","500 DKK");
  const before=JSON.stringify(s);
  const [empty,full,last,summary,vault,custom]=M.compare(s);
  assert.equal(empty.recall,"0/5");
  assert.equal(full.recall,"5/5");
  assert.equal(full.afterChat,"0/5");
  assert.equal(last.recall,"2/5");
  assert.equal(summary.recall,"4/5");
  assert.equal(vault.afterChat,"5/5");
  assert.equal(custom.stale,1);
  assert.equal(JSON.stringify(s),before);
  s.limit=180;
  assert.equal(M.compare(s)[1].recall,"Blocked");
});
