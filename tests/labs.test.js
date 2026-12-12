const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tick = () => new Promise(resolve => setImmediate(resolve));
const call = (name,args) => ({functionCall:{name,args,id:crypto.randomUUID()}});
const reply = (...parts) => ({content:{role:'model',parts}});
const done = {text:'Done'};
function lab(){
  const noop=()=>{};
  const ctx=vm.createContext({crypto,URL,AbortController,structuredClone,clearTimeout,
    setTimeout:fn=>queueMicrotask(fn),addEventListener:noop,CourseModelPicker:{attach:noop},
    document:{currentScript:{src:'https://example.org/shared/providers.js'},getElementById:()=>({classList:{remove:noop,add:noop}})}});
  ctx.window=ctx;
  for(const file of ['shared/providers.js','shared/agent-runtime.js','shared/evaluator.js']){
    if(fs.existsSync(file)) vm.runInContext(fs.readFileSync(file,'utf8'),ctx);
  }
  const html=fs.readFileSync('campusquest_interactive_react_ai_agent_lab.html','utf8');
  vm.runInContext(html.split('<script>')[1].split('</script>')[0]+'\nObject.assign(window,{state,MISSIONS})',ctx);
  for(const name of 'renderAll renderTrace renderWorld renderChat renderEngineBadge updateControlsDuringRun setStatus setPipVisual playSound animateToolSignal showToast renderExperiments'.split(' '))ctx[name]=noop;
  ctx.state.autoRun=true;
  ctx.state.model='fixture';
  return ctx;
}
async function mission(i,parts,limit=8){
  const x=lab();
  x.loadMission(i);
  x.state.maxLoops=limit;
  if(parts){
    x.state.engineMode='live';
    x.CourseProviders.callModel=async()=>reply(...[parts.shift()||done].flat());
  }
  await x.runReActLoop(x.MISSIONS[i].defaultPrompt);
  return x.state;
}
const check=call('check_building_status',{building_id:'library'});
const book=student_name=>call('book_study_room',{room_id:'204B',student_name});
const balance=call('check_student_account',{student_name:'Devon'});
const coffee=call('place_cafe_order',{item:'Iced Coffee'});
const print=(location='print_lab',filename='capstone_poster.pdf')=>call('print_document',{location,filename});
const notes=print('print_lab','econ_notes.pdf');
for(let i=0;i<3;i++)test('sim mission '+(i+1),async()=>assert.ok((await mission(i)).missionGoalAchieved));
for(const [name,i,steps] of [
  ['wrong student',0,[check,book('Devon')]],['late check',0,[book('Maya'),check]],
  ['failed check',0,[call('check_building_status',{building_id:'unknown'}),book('Maya')]],
  ['claim only',0,[{text:'Booked for Maya'}]],
  ['wrong item',1,[balance,call('place_cafe_order',{item:'Bagel'}),notes]],
  ['wrong file',1,[balance,coffee,print()]],['wrong printer',1,[balance,coffee,print('library','econ_notes.pdf')]],
  ['late balance',1,[notes,balance,coffee]],['wrong recovery',2,[print('cafe'),print('library','wrong.pdf')]],
  ['cap',0,[check,book('Maya')]],['empty',0,[check,book('Maya'),{text:' '}]]
])test(name,async()=>assert.equal((await mission(i,steps,name==='cap'?2:8)).missionGoalAchieved,false));
for(const reject of [false,true])test('mission switch during '+(reject?'rejection':'reply'),async()=>{
  const x=lab(), pending=Promise.withResolvers();
  x.loadMission(0);
  x.state.engineMode='live';
  x.CourseProviders.callModel=()=>pending.promise;
  const old=x.runReActLoop('Maya');
  await tick();
  x.loadMission(1);
  x.state.autoRun=false;
  x.runReActLoop('Devon');
  await tick();
  if(reject)pending.reject(Error('late'));else pending.resolve(reply(done));
  await tick();
  assert.equal(x.state.engineMode,'live');
  assert.equal(x.state.trace.length,1);
  assert.ok(x.state.running && x.state.awaitingStep);
  await old;
});

test('direct recovery and one turn for a summary plus answer',async()=>{
  const s=await mission(2,[print(),print('library'),[{thought:true,text:'Summary'},done]]);
  assert.ok(s.missionGoalAchieved);
  assert.match(s.report.strategy,/directly/);
  assert.equal(s.report.turns,3);
});
test('disabled tools cannot mutate the campus',async()=>{
  const s=await mission(0,[coffee]);
  assert.equal(s.world.orders.length,0);
  assert.equal(s.report.errors[0],'TOOL_DISABLED');
});
test('reset during execution pause and stop after execution',async()=>{
  const x=lab();
  x.loadMission(1);
  x.state.autoRun=false;
  x.state.engineMode='live';
  x.CourseProviders.callModel=async()=>reply(coffee);
  const run=x.runReActLoop('buy coffee');
  x.nextStep();
  await tick();
  assert.equal(x.state.trace.at(-1).type,'tool_call');
  x.loadMission(1);
  await run;
  assert.equal(x.state.world.orders.length,0);
  const next=x.runReActLoop('coffee');
  x.nextStep();
  await tick();
  x.nextStep();
  await tick();
  vm.runInContext('runtime.stop()',x);
  assert.equal(x.state.running,false);
  await next;
  assert.equal(x.state.world.orders.length,1);
  x.state.engineMode='sim';
  x.state.autoRun=true;
  await x.runReActLoop(x.MISSIONS[1].defaultPrompt);
  assert.equal(x.state.world.orders.length,1);
  assert.equal(x.state.missionGoalAchieved,false);
});
test('blindfold rejection after experiment switch is ignored',async()=>{
  const x=lab(), pending=Promise.withResolvers();
  x.loadMission(0);
  x.state.engineMode='live';
  x.CourseProviders.callModel=()=>pending.promise;
  const old=x.runBlindfoldDemo();
  await tick();
  x.startExperiment(x.MISSIONS[0].experiments[0]);
  pending.reject(Error());
  await old;
  assert.equal(x.state.trace.length,0);
  assert.equal(x.state.engineMode,'live');
});

function fixture(provider,bodies){
  const x=lab();
  x.loadMission(0);
  x.setTimeout=(fn,ms)=>ms>1000?setTimeout(fn,ms):queueMicrotask(fn);
  Object.assign(x.state,{provider,engineMode:'live',apiKey:'synthetic-credential'});
  const requests=[];
  x.fetch=async(url,options)=>{
    requests.push({url,...options});
    const body=bodies.shift();
    if(typeof body==='function') return body(options.signal);
    return Response.json(typeof body==='number'?{error:{message:x.state.apiKey}}:body,
      {status:typeof body==='number'?body:200});
  };
  return {x,requests};
}
for(const provider of ['gemini','openai']){
  const google=provider==='gemini';
  const fn=check.functionCall;
  const action=google?{...check,thoughtSignature:'signature'}:
    {type:'function_call',call_id:fn.id,name:fn.name,arguments:JSON.stringify(fn.args)};
  const body=(...items)=>google?{candidates:[{content:{role:'model',parts:items}}]}:{output:items};
  const final=google?body({thought:true,text:'summary'},done):
    body({type:'reasoning',summary:[{text:'summary'}]},{type:'message',content:[{type:'output_text',text:'Done'}]});
  test(provider+' replays call and result',async()=>{
    const {x,requests}=fixture(provider,[body(action),final]);
    await x.runReActLoop('check');
    assert.equal(requests.length,2);
    const r=requests[1], payload=JSON.parse(r.body);
    assert.ok(!JSON.stringify([x.state.events,x.state.lastApiPayload,r.url,r.body]).includes(x.state.apiKey));
    assert.equal(r.headers[google?'x-goog-api-key':'Authorization'],(google?'':'Bearer ')+x.state.apiKey);
    if(google){
      assert.equal(payload.contents[1].parts[0].thoughtSignature,'signature');
      const res=payload.contents[2].parts[0].functionResponse;
      assert.equal(res.name,fn.name);
      assert.equal(res.id,fn.id);
      assert.ok(res.response.ok);
    }else{
      assert.equal(payload.parallel_tool_calls,false);
      assert.deepEqual(payload.input[1],action);
      assert.equal(payload.input[2].call_id,fn.id);
      assert.ok(JSON.parse(payload.input[2].output).ok);
    }
    assert.equal(x.state.report.actions[0].callId,fn.id);
    assert.equal(x.state.report.turns,2);
    assert.equal(x.state.report.sim,0);
  });
  for(const [name,response,match] of [['auth',401,/access/],['quota',429,/quota/],['malformed',{},/Empty/],
    ['multiple',body(action,action),/Multiple/]]){
    test(provider+' '+name,async()=>{
      const {x,requests}=fixture(provider,[response]);
      await x.runReActLoop('book room');
      assert.equal(requests.length,1);
      assert.match(x.state.events.find(e=>e.message).message,match);
      assert.ok(!JSON.stringify([x.state.trace,x.state.lastApiPayload]).includes(x.state.apiKey));
      if(typeof response==='number') assert.ok(x.state.report.mixed && x.state.report.sim);
      else assert.equal(x.state.report.actions.length,0);
    });
  }
  test(provider+' stop cancels fetch immediately',async()=>{
    const {x,requests}=fixture(provider,[signal=>new Promise((_,reject)=>
      signal.addEventListener('abort',()=>reject(signal.reason)))]);
    const run=x.runReActLoop('check');
    await tick();
    vm.runInContext('runtime.stop()',x);
    assert.ok(requests[0].signal.aborted);
    assert.ok(!x.state.running);
    await run;
    assert.equal(x.state.engineMode,'live');
    assert.equal(x.state.lastApiPayload,null);
  });
}

test('ToolSmith declaration edits, search and fixed validation',async()=>{
  const x=lab();
  vm.runInContext(fs.readFileSync('toolsmith.js','utf8'),x);
  const r=x.Rail, field={type:'STRING',description:'date'}, world={};
  const good=r.declarations(r.precise,field,true);
  const engine=x.AgentRuntime.create();
  async function run(tools){
    let report;
    await engine.start({world,tools,prompt:'trip',auto:()=>true,delay:()=>{},simulate:r.simulate,
      execute:(name,args,w)=>r.execute(name,args,w,tools),onEvent:(e,events)=>report=x.evaluateAttempt(events)});
    return report;
  }
  assert.equal((await run(r.declarations('Look up',field,true))).actions.length,0);
  for(const broken of [r.declarations(r.precise,field,false),r.declarations(r.precise,{...field,type:'INTEGER'},true),
    r.declarations(r.precise,{...field,enum:['tomorrow']},true),r.declarations(r.precise,{...field,description:'When?'},true)]){
    assert.equal((await run(broken)).actions[0].isError,true);
    assert.deepEqual(world,{});
  }
  const reserve=train_id=>r.execute('reserve_train',{train_id},world,good);
  for(const id of ['IC99','IC23','IC25',{},['IC21']]){
    assert.equal(reserve(id).ok,false);
    assert.deepEqual(world,{});
  }
  assert.equal((await run(good)).actions.length,2);
  assert.equal(reserve('IC21').data.error,'ALREADY_RESERVED');
  assert.deepEqual(world,{reservation:'IC21'});
});

test('a capped success preserves the booking but cannot unlock a quiz',async()=>{
  const s=await mission(0,[check,book('Maya')],2);
  assert.equal(s.world.libraryRoomBookedBy,'Maya');
  assert.equal(s.goalsAchieved.size,0);
  assert.match(s.trace.at(-1).title,/Step cap/);
});
test('reset during simulator delay cannot perform a stale action',async()=>{
  const x=lab(), waiting=Promise.withResolvers();
  const engine=x.AgentRuntime.create();
  const events=[];
  let attempts=0;
  const old=engine.start({prompt:'test',tools:[],auto:()=>true,delay:()=>waiting.promise,
    simulate:()=>{attempts++},onEvent:e=>events.push(e)});
  engine.reset();
  waiting.resolve();
  await old;
  assert.equal(attempts,0);
  assert.equal(events.at(-1).type,'stop');
});
test('preflight avoidance is distinct from jam recovery',async()=>{
  const s=await mission(2,[call('check_building_status',{building_id:'print_lab'}),print('library')]);
  assert.equal(s.missionGoalAchieved,false);
  assert.match(s.report.strategy,/status check/);
});
test('an experiment does not erase previous quiz access or count as graded',async()=>{
  const x=lab();
  x.loadMission(0);
  await x.runReActLoop(x.MISSIONS[0].defaultPrompt);
  x.startExperiment(x.MISSIONS[0].experiments[0]);
  await x.runReActLoop(x.MISSIONS[0].defaultPrompt);
  assert.ok(x.state.goalsAchieved.has('m1'));
  assert.equal(x.state.missionGoalAchieved,false);
  assert.ok(x.state.experimentDone);
});
for(const provider of ['anthropic','openrouter'])test(provider+' replays the native tool ID',async()=>{
  const {name,id,args}=check.functionCall;
  const bodies=provider==='anthropic'?
    [{content:[{type:'tool_use',name,id,input:args}]},{content:[{type:'text',text:'done'}]}]:
    [{choices:[{message:{tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]},
     {choices:[{message:{content:'done'}}]}];
  const {x,requests}=fixture(provider,bodies);
  await x.runReActLoop('check');
  const messages=JSON.parse(requests[1].body).messages;
  const tool=messages.at(-1);
  assert.equal(provider==='anthropic'?tool.content[0].tool_use_id:tool.tool_call_id,id);
  assert.ok(x.state.report.answer && !x.state.report.mixed);
});
