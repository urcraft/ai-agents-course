// Synthetic timetable and fixed application contract. No form value selects a handler or endpoint.
window.Rail = (() => {
  const date = "2030-05-14";
  const trains = [
    {id:"IC21",arrival:"09:18",price:225,available:true},
    {id:"IC23",arrival:"09:42",price:310,available:true},
    {id:"IC25",arrival:"10:12",price:180,available:true}
  ];
  const precise = "Search trains from Odense to Aarhus by travel date. Returns IDs, fares and arrival times.";
  function declarations(description,field,required) {
    return [
      {name:"search_trains", description, parameters:{type:"OBJECT",properties:{travel_date:field},
        required:required?["travel_date"]:[]}},
      {name:"reserve_train",description:"Reserve one available Odense to Aarhus train on "+date+" by ID.",
        parameters:{type:"OBJECT",properties:{train_id:{type:"STRING",description:"Train ID from the timetable"}},required:["train_id"]}}
    ];
  }
  function issues(tools) {
    const search=tools[0], {properties,required}=search.parameters;
    const field=properties.travel_date;
    const errors=[];
    if(!search.description.trim()) errors.push("Describe the search tool.");
    if(!field.description.trim()) errors.push("Describe the date parameter.");
    if(field.type!=="STRING") errors.push("Dates must be text.");
    if(!required.includes("travel_date")) errors.push("Make the date required.");
    if(field.enum && (field.enum.length!==1 || field.enum[0]!==date)) errors.push("Allow only "+date+" or leave allowed values blank.");
    return errors;
  }
  const reject=(error,message)=>({ok:false,data:{error,message}});
  function execute(name,args,world,tools) {
    if(name==="search_trains" && !Object.hasOwn(args || {},"travel_date")) return reject("MISSING_DATE","Require travel_date in the form.");
    if(!args || typeof args!=="object" || Array.isArray(args) || Object.keys(args).length!==1)
      return reject("INVALID_ARGUMENTS","Supply exactly one named field.");
    if(name==="search_trains") {
      if(args.travel_date!==date) return reject("INVALID_DATE","Use "+date+" as text.");
      if(issues(tools).length) return reject("INVALID_SCHEMA",issues(tools).join(" "));
      return {ok:true,data:{date,trains}};
    }
    if(name!=="reserve_train") return reject("TOOL_DISABLED","Unknown tool.");
    const train=trains.find(t=>t.id===args.train_id);
    if(!train) return reject("UNKNOWN_TRAIN","Choose an ID from this timetable.");
    if(!train.available) return reject("SOLD_OUT","No seats left.");
    if(train.price>250) return reject("OVER_BUDGET","Fare exceeds 250 DKK.");
    if(train.arrival>="10:00") return reject("TOO_LATE","Arrival must be before 10:00.");
    if(world.reservation) return reject("ALREADY_RESERVED","One ticket is already confirmed.");
    world.reservation=train.id;
    return {ok:true,data:{status:"CONFIRMED",train,date}};
  }
  function simulate(prompt,events,world,tools) {
    const last=events.filter(e=>e.type==="observation").at(-1);
    const answer=text=>({kind:"answer",text});
    if(last?.isError) return answer(last.result.data.message);
    if(world.reservation) return answer("Confirmed reservation on "+world.reservation+".");
    if(last?.toolName==="search_trains") {
      const match=last.result.data.trains.find(t=>t.available && t.price<=250 && t.arrival<"10:00");
      return match ? {kind:"tool_call",toolName:"reserve_train",toolArgs:{train_id:match.id}} : answer("No eligible train.");
    }
    const search=tools[0], field=search.parameters.properties.travel_date;
    if(!/train/i.test(search.description)) return answer("Which tool can find trains? The description is unclear.");
    let value=field.enum?.[0] || (/date|YYYY/i.test(field.description)?date:"tomorrow");
    if(field.type==="INTEGER") value=14;
    return {kind:"tool_call",toolName:"search_trains",toolArgs:search.parameters.required.length?{travel_date:value}:{}};
  }
  return {date,trains,precise,declarations,issues,execute,simulate};
})();
