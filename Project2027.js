// Project 2027 v6.3 — Polar workouts, sleep and recovery / Health sync — nutrition, academics, performance, physique, training
async function main() {
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), 'project2027-data.json');
  const defaults = {goals:{calories:1900,protein:150,carbs:175,fat:67,weight:66,workouts:4},academic:{gpa:3.549,credits:122,total:134},meals:[],weights:[],workouts:[]};
  let db = defaults;
  if (fm.fileExists(path)) {
    const old = JSON.parse(fm.readString(path));
    db = Object.assign({},defaults,old);
    db.goals = Object.assign({},defaults.goals,old.goals || {});
    db.academic = Object.assign({},defaults.academic,old.academic || {});
    for (const k of ['meals','weights','workouts']) if (!Array.isArray(db[k])) throw new Error('Invalid saved data: '+k);
  }
  const courses=[{id:'4352',name:'Operating Systems',prof:'Juan Esquivel'},{id:'4354',name:'Database Systems',prof:'Manuel Zumbado'},{id:'4366',name:'Senior Capstone',prof:'Marcelo Jenkins'},{id:'4331',name:'Cybersecurity',prof:'Arturo Camacho'}];
  db.classes=db.classes||{};
  for(const c of courses) db.classes[c.id]=Object.assign({tasks:[],grades:[],categories:[]},db.classes[c.id]||{});
  const course=id=>{const c=db.classes[String(id).replace(/^CS\s*/i,'')];if(!c)throw Error('Unknown course');return c;};
  const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,9);
  function gradeFor(c){
    if(c.categories.length){let earned=0,used=0;for(const cat of c.categories){const rows=c.grades.filter(x=>x.category===cat.name);const max=rows.reduce((a,x)=>a+x.max,0);if(max>0){earned+=cat.weight*rows.reduce((a,x)=>a+x.earned,0)/max;used+=cat.weight;}}return used?{pct:earned/used*100,used,weighted:true}:null;}
    const max=c.grades.reduce((a,x)=>a+x.max,0);return max?{pct:100*c.grades.reduce((a,x)=>a+x.earned,0)/max,weighted:false}:null;
  }
  function upcoming(){return courses.flatMap(c=>db.classes[c.id].tasks.concat(canvasTasks(c.id).filter(t=>t.due>=day())).filter(t=>!t.done).map(t=>({...t,course:c}))).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));}
  const save = () => fm.writeString(path,JSON.stringify(db));
  const day = (d = new Date()) => d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);

  const polarPath=fm.joinPath(fm.documentsDirectory(),'project2027-polar-cache.json');
  const polarKey='project2027_polar_token';
  let polar={workouts:[],nights:[],recharges:[],updated:{},errors:{}};
  try {if(fm.fileExists(polarPath)) polar=Object.assign(polar,JSON.parse(fm.readString(polarPath)));} catch(e){}
  const num=v=>v==null||v===''?null:Number.isFinite(Number(v))?Number(v):null;
  const duration=v=>{const m=/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(String(v));return m?Number(m[1]||0)*3600+Number(m[2]||0)*60+Number(m[3]||0):null;};
  const fmtDuration=v=>v==null?'—':Math.floor(v/3600)+'h '+Math.floor(v%3600/60)+'m';
  function normalizePolar(key,x){
    if(key==='workouts'){
      const date=String(x.start_time||'').slice(0,10);if(!x.id||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
      return {id:String(x.id),date,name:String(x.detailed_sport_info||x.sport||'Workout'),seconds:duration(x.duration),calories:num(x.calories),heartRate:num(x.heart_rate&&x.heart_rate.average)};
    }
    const date=String(x.date||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
    if(key==='nights'){
      const stages=[x.light_sleep,x.deep_sleep,x.rem_sleep].map(num);
      const seconds=stages.every(v=>v!=null&&v>=0)?stages.reduce((a,b)=>a+b,0):null;
      return {date,seconds,score:num(x.sleep_score),light:stages[0],deep:stages[1],rem:stages[2],awake:num(x.total_interruption_duration),start:x.sleep_start_time,end:x.sleep_end_time};
    }
    return {date,hrv:num(x.heart_rate_variability_avg),heartRate:num(x.heart_rate_avg),status:num(x.nightly_recharge_status),ans:num(x.ans_charge)};
  }
  async function syncPolar(force=false){
    if(!Keychain.contains(polarKey))return;
    const specs=[['workouts','/exercises'],['nights','/users/sleep'],['recharges','/users/nightly-recharge']];
    const due=specs.filter(([k])=>force||Date.now()-(polar.updated[k]||0)>30*60*1000);
    if(!due.length)return;
    await Promise.all(due.map(async ([k,url])=>{
      try{
        const req=new Request('https://www.polaraccesslink.com/v3'+url);req.timeoutInterval=10;req.headers={Authorization:'Bearer '+Keychain.get(polarKey),Accept:'application/json'};
        const raw=await req.loadString(),status=req.response.statusCode;
        if(status!==200&&status!==204)throw Error('HTTP '+status);
        const data=status===204?[]:JSON.parse(raw);const rows=Array.isArray(data)?data:data&&data[k];
        if(!Array.isArray(rows))throw Error('Unexpected response');
        const id=x=>k==='workouts'?x.id:x.date;
        const map=new Map(polar[k].map(x=>[id(x),x]));
        for(const x of rows){const r=normalizePolar(k,x);if(r)map.set(id(r),r);}
        polar[k]=Array.from(map.values()).sort((a,b)=>a.date.localeCompare(b.date));delete polar.errors[k];
      }catch(e){polar.errors[k]=String(e);}
      polar.updated[k]=Date.now();
    }));
    fm.writeString(polarPath,JSON.stringify(polar));
  }
  function trainingDays(dates){
    const sessions=db.workouts.concat(polar.workouts.filter(x=>x.seconds>=300&&!/WALK|HIK|STROLL/i.test(x.name)));
    return Array.from(new Set(sessions.filter(x=>dates.includes(x.date)).map(x=>x.date)));
  }
  function recoveryWidget(w,width){
    const night=polar.nights.filter(x=>x.date<=day()).slice(-1)[0];
    const rec=night?polar.recharges.find(x=>x.date===night.date):null;
    w.addSpacer(3);header(w,'SLEEP / RECOVERY',night?night.date.slice(5):'NO DATA');
    const row=w.addStack();row.layoutHorizontally();
    for(const [label,value] of [['SLEEP',night?fmtDuration(night.seconds):'—'],['SCORE',night&&night.score!=null?String(night.score):'—'],['HRV',rec&&rec.hrv!=null?Math.round(rec.hrv)+' ms':'—']]){const c=row.addStack();c.layoutVertically();text(c,label,9,silver,true);text(c,value,17,white,true);if(label!=='HRV')row.addSpacer();}
    if(night&&night.seconds>0){const ctx=new DrawContext();ctx.size=new Size(width,5);ctx.opaque=false;ctx.respectScreenScale=true;const stages=[[night.awake,'#555555'],[night.deep,'#ffffff'],[night.light,'#999999'],[night.rem,'#cccccc']];const total=stages.reduce((a,x)=>a+(x[0]||0),0);let left=0;for(const [v,c] of stages){const span=width*(v||0)/total;ctx.setFillColor(new Color(c));ctx.fillRect(new Rect(left,0,span,5));left+=span;}const img=w.addImage(ctx.getImage());img.imageSize=new Size(width,5);text(w,'AWAKE / DEEP / LIGHT / REM',8,silver);}
    if(Object.keys(polar.errors).length)text(w,'POLAR OFFLINE / CACHED DATA',8,silver);
  }

  const canvasKey='project2027.canvas.feed';
  const cachePath=fm.joinPath(fm.documentsDirectory(),'project2027-canvas-cache.json');
  let cache={events:[],updated:0};
  try{if(fm.fileExists(cachePath))cache=JSON.parse(fm.readString(cachePath));}catch(e){}
  db.canvasDone=db.canvasDone||{};
  function parseICS(raw){
    if(!/BEGIN:VCALENDAR/i.test(raw)||!/END:VCALENDAR/i.test(raw))throw Error('Invalid calendar response');
    const lines=raw.replace(/\r\n/g,'\n').replace(/\n[ \t]/g,'').split('\n');
    const out=[];let e=null;
    const decode=v=>v.replace(/\\([nN,;\\])/g,(_,c)=>/n/i.test(c)?'\n':c);
    for(const line of lines){if(line==='BEGIN:VEVENT'){e={};continue;}if(line==='END:VEVENT'){if(e&&e.UID&&e.DTSTART&&e.SUMMARY)out.push(e);e=null;continue;}if(!e)continue;const i=line.indexOf(':');if(i<0)continue;const k=line.slice(0,i).split(';')[0];e[k]=decode(line.slice(i+1));}
    const result=[];for(const e of out){if(e.STATUS==='CANCELLED')continue;const m=e.DTSTART.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);if(!m)continue;
      const date=m[4]&&m[7]?new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6])):null;
      const due=date?day(date):m[1]+'-'+m[2]+'-'+m[3];
      const hay=[e.SUMMARY,e.DESCRIPTION,e.CATEGORIES].join(' ');const c=courses.find(c=>new RegExp('(?:CS[ _-]*'+c.id+'|'+c.name+'|'+({4354:'Concepts of Database Systems',4366:'Senior Capstone Project',4331:'Cybersecurity',4352:'Operating Systems'}[c.id])+')','i').test(hay));
      if(!c)continue;const id=e.UID+'|'+(e['RECURRENCE-ID']||'');result.push({id,name:e.SUMMARY,due,course:c,canvas:true});
    }return Array.from(new Map(result.map(x=>[x.id,x])).values());
  }
  let syncFailed=false;
  async function syncCanvas(force=false){if(!Keychain.contains(canvasKey))return;if(!force&&Date.now()-cache.updated<30*60*1000)return;
    try{const req=new Request(Keychain.get(canvasKey));req.timeoutInterval=10;const raw=await req.loadString();if(req.response.statusCode!==200)throw Error('Calendar request failed');const events=parseICS(raw);cache={events,updated:Date.now()};fm.writeString(cachePath,JSON.stringify(cache));}catch(e){syncFailed=true;}}
  function canvasTasks(id){return cache.events.filter(t=>t.course.id===id).map(t=>({...t,done:!!db.canvasDone[t.id]}));}
  async function canvasMenu(){const n=await choose('Canvas calendar',['Set / replace private feed','Refresh now','View synced deadlines','Disconnect']);if(n===0){const v=await fields('Canvas calendar',['Paste private ICS URL'],[]);if(!v)return;const url=v[0].trim().replace(/^webcal:/i,'https:');if(!/^https:\/\/texastech\.instructure\.com\/feeds\/calendars\/[^/?#]+\.ics$/i.test(url))throw Error('Expected TTU Canvas calendar feed URL');Keychain.set(canvasKey,url);cache={events:[],updated:0};fm.writeString(cachePath,JSON.stringify(cache));await syncCanvas(true);await message('Canvas',syncFailed?'Sync failed. Check the feed URL.':cache.events.length+' matching events synced.');}if(n===1){if(!Keychain.contains(canvasKey)){await message('Canvas','Set feed first');return;}await syncCanvas(true);await message('Canvas',syncFailed?'Refresh failed; cached data retained.':cache.events.length+' matching events synced.');}if(n===2){const events=cache.events.slice().sort((a,b)=>a.due.localeCompare(b.due));const j=await choose('Canvas deadlines',events.map(t=>(db.canvasDone[t.id]?'✓ ':'○ ')+t.due+' '+t.name));if(j>=0){db.canvasDone[events[j].id]=!db.canvasDone[events[j].id];save();}}if(n===3){if(Keychain.contains(canvasKey))Keychain.remove(canvasKey);cache={events:[],updated:0};if(fm.fileExists(cachePath))fm.remove(cachePath);}}

  function number(v,k,min=0,max=100000) {
    if(v==null || (typeof v==='string' && !v.trim())) throw new Error('Missing '+k);
    // Accept plain decimal strings in either regional format, not grouping or units.
    const text=typeof v==='string'?v.trim():null;
    const n=typeof v==='number'?v:(text!==null && /^[+-]?\d+(?:[.,]\d+)?$/.test(text)?Number(text.replace(',','.')):NaN);
    if(!Number.isFinite(n)||n<min||n>max) throw new Error('Invalid '+k);
    return n;
  }
  function insert(x) {
    if(typeof x==='string') x=JSON.parse(x);
    if(Array.isArray(x)){x.forEach(insert);return;}
    if(!x || typeof x!=='object') throw new Error('Expected a JSON entry');
    const date=x.date||day();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must be YYYY-MM-DD');
    if(x.type==='healthNutrition') {const r={};for(const k of ['calories','protein','carbs','fat'])r[k]=number(x[k],k);db.healthNutrition=db.healthNutrition||{};db.healthNutrition[date]={...r,updated:Date.now()};}
    else if(x.type==='healthBody') {
      if (typeof x.measurementDate !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(x.measurementDate)) throw Error('Invalid measurement date');
      const measured = new Date(x.measurementDate);
      if (!Number.isFinite(measured.getTime())) throw Error('Invalid measurement date');
      const timestamp = measured.toISOString();
      const r = {date:day(measured),measurementDate:timestamp,source:'Apple Health',weight:number(x.weight,'weight',1,500)};
      if(x.bodyFat!=null && x.bodyFat!=='') r.bodyFat=number(x.bodyFat,'bodyFat',0,100);
      if(x.leanMass!=null && x.leanMass!=='') r.leanMass=number(x.leanMass,'leanMass',0,500);
      const i=db.weights.findIndex(w=>w.measurementDate===timestamp);
      if(i>=0) db.weights[i]={...db.weights[i],...r};
      else db.weights.push(r);
    }
    else if(x.type==='meal') db.meals.push({date,name:String(x.name||'Meal'),calories:number(x.calories,'calories'),protein:number(x.protein,'protein'),carbs:number(x.carbs,'carbs'),fat:number(x.fat,'fat')});
    else if(x.type==='weight') {const r={date,weight:number(x.weight,'weight',1,500)};for(const k of ['bodyFat','leanMass']) if(x[k]!=null&&x[k]!=='') r[k]=number(x[k],k,0,k==='bodyFat'?100:500);db.weights.push(r);}
    else if(x.type==='workout') db.workouts.push({date,name:String(x.name||'Workout')});
    else if(x.type==='task') {const c=course(x.course);if(!String(x.name||'').trim())throw Error('Task name required');const due=x.due||'';if(due&&!/^\d{4}-\d{2}-\d{2}$/.test(due))throw Error('Due date must be YYYY-MM-DD');c.tasks.push({id:uid(),name:String(x.name),due,done:false});}
    else if(x.type==='grade') {const c=course(x.course);const category=String(x.category||'');if(c.categories.length&&!c.categories.some(y=>y.name===category))throw Error('Select a configured category');if(!String(x.name||'').trim())throw Error('Grade name required');c.grades.push({id:uid(),name:String(x.name),category,earned:number(x.earned,'earned points'),max:number(x.max,'possible points',0.01)});}
    else if(x.type==='categories') {const c=course(x.course);if(!Array.isArray(x.categories))throw Error('Expected categories array');const cats=x.categories.map(y=>({name:String(y.name||'').trim(),weight:number(y.weight,'weight',0.01,100)}));if(cats.some(y=>!y.name)||new Set(cats.map(y=>y.name)).size!==cats.length)throw Error('Category names must be unique and nonempty');if(Math.abs(cats.reduce((a,y)=>a+y.weight,0)-100)>0.01)throw Error('Weights must total 100');c.categories=cats;}
    else if(x.type==='academic') {db.academic.gpa=number(x.gpa,'GPA',0,4);db.academic.credits=number(x.credits,'credits',0,134);}
    else if(x.type==='goals') {for(const k of Object.keys(db.goals)) if(x[k]!=null) db.goals[k]=number(x[k],k,1,10000);}
    else throw new Error('Unknown entry type: '+x.type);
  }
  function commit(x){const before=JSON.stringify(db);try{insert(x);save();}catch(e){db=JSON.parse(before);throw e;}}
  const white='#EEEEEE',silver='#AAAAAA',green='#EEEEEE',gray='#282828';
  function text(parent,str,size,color=white,bold=false){const t=parent.addText(String(str));t.font=bold?Font.boldSystemFont(size):Font.systemFont(size);t.textColor=new Color(color);t.lineLimit=1;t.minimumScaleFactor=0.5;return t;}
  function bar(parent,p,width){const c=new DrawContext();c.size=new Size(width,5);c.opaque=false;c.respectScreenScale=true;c.setFillColor(new Color(gray));c.fillRect(new Rect(0,0,width,5));c.setFillColor(new Color(green));c.fillRect(new Rect(0,0,width*Math.max(0,Math.min(1,p)),5));const im=parent.addImage(c.getImage());im.imageSize=new Size(width,5);}
  const timetable=[{d:1,t:'14:00',end:'15:20',n:'Cybersecurity'},{d:2,t:'09:30',end:'10:50',n:'Databases'},{d:2,t:'11:40',end:'13:00',n:'Capstone'},{d:2,t:'14:00',end:'15:20',n:'Operating Systems'},{d:3,t:'14:00',end:'15:20',n:'Cybersecurity'},{d:4,t:'09:30',end:'10:50',n:'Databases'},{d:5,t:'11:40',end:'13:00',n:'Capstone'},{d:5,t:'14:00',end:'15:20',n:'Operating Systems'}];
  function header(w,left,right){const r=w.addStack();r.layoutHorizontally();text(r,left,10,silver,true);r.addSpacer();if(right)text(r,right,10,green,true);}
  function pair(w,left,right,size=11){const r=w.addStack();r.layoutHorizontally();text(r,left,size,white);r.addSpacer();text(r,right,size,silver,true);return r;}
  function trend(w,rows,width,height){const ctx=new DrawContext();ctx.size=new Size(width,height);ctx.opaque=false;ctx.respectScreenScale=true;const values=rows.map(x=>Number(x.weight));const lo=Math.min(...values, ...(!values.length?[0]:[])),hi=Math.max(...values, ...(!values.length?[0]:[]));const range=Math.max(hi-lo,1);ctx.setStrokeColor(new Color(gray));ctx.setLineWidth(1);for(let i=0;i<3;i++){const p=new Path();p.move(new Point(0,5+i*(height-10)/2));p.addLine(new Point(width,5+i*(height-10)/2));ctx.addPath(p);ctx.strokePath();}if(values.length>1){const p=new Path();values.forEach((v,i)=>{const pt=new Point(4+i*(width-8)/(values.length-1),height-5-(v-lo)/range*(height-10));if(i===0)p.move(pt);else p.addLine(pt);});ctx.addPath(p);ctx.setStrokeColor(new Color(green));ctx.setLineWidth(2);ctx.strokePath();}const img=w.addImage(ctx.getImage());img.imageSize=new Size(width,height);}
  function widget(mode,family){
    const w=new ListWidget();w.backgroundColor=new Color('#090909');w.setPadding(13,14,13,14);w.spacing=3;w.refreshAfterDate=new Date(Date.now()+15*60*1000);
    const width=family==='small'?100:260;const g=db.goals;
    if(mode==='nutrition'){
      const meals=db.meals.filter(x=>x.date===day());const synced=(db.healthNutrition||{})[day()];const sum=k=>synced?Number(synced[k]):meals.reduce((a,x)=>a+Number(x[k]||0),0);
      header(w,'02 / NUTRITION',synced?'HEALTH SYNC':meals.length+' MEALS');w.addSpacer(3);
      const r=w.addStack();r.layoutHorizontally();r.bottomAlignContent();text(r,String(Math.round(sum('calories'))),28,white,true);r.addSpacer(5);text(r,'/ '+g.calories+' kcal',12,silver);r.addSpacer();text(r,Math.round(sum('calories')/g.calories*100)+'%',12,green,true);
      bar(w,sum('calories')/g.calories,width);w.addSpacer(5);
      const macros=w.addStack();macros.layoutHorizontally();for(const [k,label] of [['protein','PROTEIN'],['carbs','CARBS'],['fat','FATS']]){const col=macros.addStack();col.layoutVertically();col.spacing=3;text(col,label,9,silver,true);text(col,Math.round(sum(k))+'/'+g[k]+'g',13,white,true);bar(col,sum(k)/g[k],76);if(k!=='fat')macros.addSpacer();}w.addSpacer();if(synced)text(w,'HEALTH '+new Date(synced.updated).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),9,silver);
    }else if(mode==='schedule'){
      const now=new Date(),today=now.getDay();const rows=timetable.filter(x=>x.d===today);header(w,'00 / TIMETABLE','SPRING 27');text(w,['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][today],23,white,true);w.addSpacer(3);
      if(rows.length)for(const c of rows)pair(w,c.n,c.t+'–'+c.end,12);else text(w,'No regular classes today',12,silver);w.addSpacer();text(w,'Weekly timetable · excludes holidays / changes',9,silver);
    }else if(mode==='academics'){
      header(w,'01 / ACADEMICS','SPRING 27');text(w,'FINAL SEMESTER',21,white,true);w.addSpacer(5);
      for(const c of courses){const data=db.classes[c.id],grade=gradeFor(data);const r=w.addStack();r.layoutHorizontally();text(r,c.name,13,white,true);r.addSpacer();text(r,grade?grade.pct.toFixed(1)+'%':'—%',15,grade&&grade.pct>=80?green:silver,true);const count=data.tasks.concat(canvasTasks(c.id).filter(t=>t.due>=day())).filter(t=>!t.done).length;text(w,'CS '+c.id+' / '+count+' open / '+(grade?(grade.weighted?'weighted':'points only'):'no grades'),9,silver);bar(w,grade?grade.pct/100:0,width);w.addSpacer(3);}
      header(w,'UP NEXT','');const next=upcoming();for(const t of next.slice(0,3))pair(w,t.name,(t.due?t.due.slice(5):'—')+' / '+t.course.id,10);if(!next.length)text(w,'No upcoming assignments',11,silver);
      w.addSpacer();header(w,'GPA '+Number(db.academic.gpa).toFixed(3),syncFailed?'CANVAS OFFLINE':cache.updated?'CANVAS '+new Date(cache.updated).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'NOT SYNCED');
    }else if(mode==='performance'){
      const list=db.weights.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.measurementDate||'').localeCompare(String(b.measurementDate||'')));const latest=list[list.length-1];const monday=new Date();monday.setDate(monday.getDate()-(monday.getDay()+6)%7);const dates=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setDate(d.getDate()+i);return day(d);});const sessions=trainingDays(dates);
      header(w,'03 / PROJECT 66','PERFORMANCE');text(w,latest?Number(latest.weight).toFixed(1)+' kg':'— kg',30,white,true);text(w,'TARGET '+g.weight+' KG'+(latest?' / '+Math.max(0,latest.weight-g.weight).toFixed(1)+' kg to go':''),10,green,true);
      if(family==='large'){w.addSpacer(6);text(w,'WEIGHT HISTORY / LAST 30 ENTRIES',9,silver,true);trend(w,list.slice(-30),width,44);if(list.length<2)text(w,'Log two weigh-ins to see a trend',10,silver);w.addSpacer(5);pair(w,'Fat mass',latest&&latest.bodyFat!=null?(latest.weight*latest.bodyFat/100).toFixed(1)+' kg':'—');pair(w,'Lean mass',latest&&latest.leanMass!=null?Number(latest.leanMass).toFixed(1)+' kg':'—');pair(w,'Body fat',latest&&latest.bodyFat!=null?latest.bodyFat+'%':'—');w.addSpacer(5);}
      header(w,'WEEKLY TRAINING',sessions.length+' / '+g.workouts);bar(w,sessions.length/g.workouts,width);const row=w.addStack();row.layoutHorizontally();for(let i=0;i<7;i++){const col=row.addStack();col.layoutVertically();col.centerAlignContent();text(col,'MTWTFSS'[i],9,silver,true);text(col,sessions.includes(dates[i])?'●':'○',15,sessions.includes(dates[i])?green:silver);if(i<6)row.addSpacer();}if(family==='large')recoveryWidget(w,width);w.addSpacer();
    } else if(mode==='physique') {
      text(w,'02 / PHYSIQUE',10,silver,true);w.addSpacer();
      const list=db.weights.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.measurementDate||'').localeCompare(String(b.measurementDate||'')));const x=list[list.length-1];
      text(w,x?Number(x.weight).toFixed(1)+' kg':'— kg',27,white,true);text(w,'Goal / '+g.weight+' kg',11,silver);
      if(x){const start=list[0].weight;bar(w,start>g.weight?(start-x.weight)/(start-g.weight):0,width);text(w,x.bodyFat!=null?x.bodyFat+'% fat':Math.max(0,x.weight-g.weight).toFixed(1)+' kg to goal',11,green);if(x.leanMass!=null)text(w,x.leanMass+' kg lean',10,silver);}
      else text(w,'Tap to log weight',11,green);w.addSpacer();
    } else if(mode==='training') {
      text(w,'04 / TRAINING',10,silver,true);w.addSpacer();const monday=new Date();monday.setDate(monday.getDate()-(monday.getDay()+6)%7);const dates=[];for(let i=0;i<7;i++){const d=new Date(monday);d.setDate(d.getDate()+i);dates.push(day(d));}const sessions=trainingDays(dates);
      text(w,sessions.length+' / '+g.workouts+' workouts',25,white,true);bar(w,sessions.length/g.workouts,width);w.addSpacer(4);
      const row=w.addStack();row.layoutHorizontally();for(let i=0;i<7;i++){text(row,'MTWTFSS'[i],12,sessions.includes(dates[i])?green:silver,true);if(i<6)row.addSpacer(12);}
      text(w,sessions.length?'Last: '+sessions[sessions.length-1]:'Discipline over motivation.',11,silver);w.addSpacer();
    } else throw new Error('Unknown widget parameter: '+mode);
    return w;
  }
  async function message(title,body){const a=new Alert();a.title=title;a.message=body;a.addAction('OK');await a.presentAlert();}
  async function choose(title,items){const a=new Alert();a.title=title;items.forEach(x=>a.addAction(x));a.addCancelAction('Cancel');return await a.presentSheet();}
  async function fields(title,labels,values){const a=new Alert();a.title=title;labels.forEach((x,i)=>a.addTextField(x,String(values[i]==null?'':values[i])));a.addAction('Save');a.addCancelAction('Cancel');if(await a.presentAlert()!==0)return null;return labels.map((x,i)=>a.textFieldValue(i));}
  async function classMenu(){
    const j=await choose('Select class',courses.map(c=>c.name));if(j<0)return;const c=courses[j],data=db.classes[c.id];
    while(true){const gr=gradeFor(data);const k=await choose(c.name+' / '+(gr?gr.pct.toFixed(1)+'%':'No grades'),['Add task','View / complete tasks','Add grade','View / edit grades','Configure category weights','Update cumulative GPA','Back']);if(k<0||k===6)return;
      if(k===0){const v=await fields('New task',['Task / reading / exam','Due YYYY-MM-DD (optional)'],[]);if(v)commit({type:'task',course:c.id,name:v[0],due:v[1]});}
      if(k===1){if(!data.tasks.length){await message('Tasks','No tasks yet');continue;}const n=await choose('Tasks',data.tasks.map(t=>(t.done?'✓ ':'○ ')+t.name+' '+t.due));if(n>=0){const t=data.tasks[n];const z=await choose(t.name,[t.done?'Mark open':'Mark complete','Edit','Delete']);if(z===0)t.done=!t.done;if(z===1){const v=await fields('Edit task',['Name','Due YYYY-MM-DD'],[t.name,t.due]);if(v){if(!v[0].trim()||(v[1]&&!/^\d{4}-\d{2}-\d{2}$/.test(v[1])))throw Error('Invalid task');t.name=v[0];t.due=v[1];}}if(z===2)data.tasks.splice(n,1);save();}}
      if(k===2){let category='';if(data.categories.length){const n=await choose('Assessment category',data.categories.map(x=>x.name));if(n<0)continue;category=data.categories[n].name;}const v=await fields('New grade',['Assessment','Points earned','Points possible'],['','','100']);if(v)commit({type:'grade',course:c.id,name:v[0],earned:v[1],max:v[2],category});}
      if(k===3){if(!data.grades.length){await message('Grades','No grades yet');continue;}const n=await choose('Grades',data.grades.map(x=>x.name+' '+x.earned+'/'+x.max+' '+x.category));if(n>=0){const x=data.grades[n];const z=await choose(x.name,['Edit points / name / category','Delete']);if(z===0){const v=await fields('Edit grade',['Name','Earned','Possible','Category'],[x.name,x.earned,x.max,x.category]);if(v){const earned=number(v[1],'earned'),max=number(v[2],'possible',0.01);if(data.categories.length&&!data.categories.some(y=>y.name===v[3]))throw Error('Unknown category');Object.assign(x,{name:v[0],earned,max,category:v[3]});save();}}if(z===1){data.grades.splice(n,1);save();}}}
      if(k===4){const v=await fields('Weights (must total 100)',['Category:weight, Category:weight'],[data.categories.map(x=>x.name+':'+x.weight).join(', ')]);if(v){const cats=v[0].split(',').map(x=>{const parts=x.split(':');return {name:parts[0].trim(),weight:parts[1]};});commit({type:'categories',course:c.id,categories:cats});await message('Weights saved','Assign any earlier grades to their correct categories using View / edit grades. Unassigned grades are excluded from the weighted average.');}}
      if(k===5){const v=await fields('Official GPA',['GPA','Completed credits'],[db.academic.gpa,db.academic.credits]);if(v)commit({type:'academic',gpa:v[0],credits:v[1]});}
    }
  }
  if(args.shortcutParameter!=null){if(args.shortcutParameter==='polarSync'||(args.shortcutParameter&&args.shortcutParameter.type==='polarSync')){await syncPolar(true);Script.setShortcutOutput(Object.keys(polar.errors).length?'Polar partial sync':'Polar synced');return;}commit(args.shortcutParameter);Script.setShortcutOutput('Saved');return;}
  if(config.runsInWidget){const mode=String(args.widgetParameter||'nutrition').trim().toLowerCase();if(mode==='performance'||mode==='training')await syncPolar();if(mode==='academics')await syncCanvas();Script.setWidget(widget(String(args.widgetParameter||'nutrition').trim().toLowerCase(),config.widgetFamily));return;}
  const items=['Log meal','Log weigh-in','Log workout','Manage classes','Edit targets','Import JSON from clipboard','Today’s meals','Undo last entry','Copy data backup','Preview widgets','Canvas calendar sync','Polar sync'];
  const i=await choose('PROJECT / 2027',items);let v;
  if(i===0){v=await fields('Meal',['Name','Calories','Protein g','Carbs g','Fat g'],[]);if(v)commit({type:'meal',name:v[0],calories:v[1],protein:v[2],carbs:v[3],fat:v[4]});}
  if(i===1){v=await fields('Weigh-in',['Weight kg','Body fat % (optional)','Lean mass kg (optional)'],[]);if(v)commit({type:'weight',weight:v[0],bodyFat:v[1],leanMass:v[2]});}
  if(i===2){v=await fields('Workout',['Session name'],['Upper']);if(v)commit({type:'workout',name:v[0]});}
  if(i===3)await classMenu();
  if(i===4){const keys=Object.keys(db.goals);v=await fields('Targets',keys,keys.map(k=>db.goals[k]));if(v){const x={type:'goals'};keys.forEach((k,j)=>x[k]=v[j]);commit(x);}}
  if(i===5){commit(Pasteboard.pasteString());await message('Saved','Clipboard entries imported.');}
  if(i===6)await message('Today',db.meals.filter(x=>x.date===day()).map(x=>x.name+': '+x.calories+' kcal / P '+x.protein+' / C '+x.carbs+' / F '+x.fat).join('\n')||'No meals logged');
  if(i===7){const j=await choose('Remove last entry',['Meal','Weigh-in','Workout']);if(j>=0){db[['meals','weights','workouts'][j]].pop();save();}}
  if(i===8){Pasteboard.copyString(JSON.stringify(db,null,2));await message('Copied','Data backup copied.');}
  if(i===10)await canvasMenu();
  if(i===11){if(!Keychain.contains(polarKey)){await message('Polar','Run Polar Setup first.');return;}await syncPolar(true);await message('Polar sync',polar.workouts.length+' workouts / '+polar.nights.length+' nights / '+polar.recharges.length+' recovery records'+(Object.keys(polar.errors).length?'\n'+JSON.stringify(polar.errors):''));}
  if(i===9){await syncCanvas();const modes=['nutrition','academics','performance','physique','training','schedule'];const j=await choose('Preview',modes);if(j>=0){if(j===2||j===4)await syncPolar();const family=(j===1||j===2)?'large':j===3?'small':'medium';const w=widget(modes[j],family);if(family==='large')await w.presentLarge();else if(family==='small')await w.presentSmall();else await w.presentMedium();}}
}
try {await main();} catch(e) {
  const detail=String(e);
  console.log(detail);
  if(config.runsInWidget){const w=new ListWidget();w.backgroundColor=new Color('#090909');const t=w.addText('PROJECT 2027 / ERROR');t.textColor=Color.white();const m=w.addText(detail);m.textColor=Color.white();m.font=Font.systemFont(11);Script.setWidget(w);}
  else if(args.shortcutParameter!=null)Script.setShortcutOutput('Error: '+detail);
  else {const a=new Alert();a.title='Project 2027 error';a.message=detail;a.addAction('OK');await a.presentAlert();}
}
Script.complete();
