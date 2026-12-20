(()=>{'use strict';
const api=window.byobReview,root=document.getElementById('workspace-review-panel'),analyticsRoot=document.getElementById('workspace-analytics-panel');if(!root)return;
const $=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const add=(p,...children)=>{p.append(...children);return p;};
const btn=(label,fn,cls='')=>{const e=$('button','rv-btn '+cls,label);e.type='button';e.onclick=()=>Promise.resolve().then(fn).catch(error);return e;};
const txt=(t,cls='rv-muted')=>$('div',cls,t);
const iso=d=>d.toISOString().slice(0,10), date=s=>new Date(s+'T12:00:00Z'), plus=(s,n)=>{const d=date(s);d.setUTCDate(d.getUTCDate()+n);return iso(d);};
const monday=s=>plus(s,-((date(s).getUTCDay()+6)%7));
const nextDay=s=>plus(s,date(s).getUTCDay()===5?3:date(s).getUTCDay()===6?2:1);
const fmt=s=>date(s).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tbilisi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const period=w=>fmt(w)+' – '+fmt(plus(w,4))+', '+date(w).getUTCFullYear();
const weekNumber=w=>{let d=date(plus(w,3)), jan=Date.UTC(d.getUTCFullYear(),0,1);return Math.ceil(((d-jan)/86400000+1)/7);};
const defaults=['GOLD','NQ','DXY'];const stages=['Recap','Outlook','Result'];const uid=()=>crypto.randomUUID();
const clone=x=>JSON.parse(JSON.stringify(x));let db,active=null,asset='NQ',timer,queue=Promise.resolve(),lastSave=Promise.resolve(),status='',loadPromise,overlay,dirty=false;
function error(e){status='Error: '+(e?.message||e);const el=root.querySelector('.rv-status');if(el)el.textContent=status;else alert(status);}
function setStatus(s){status=s;const el=root.querySelector('.rv-status');if(el)el.textContent=s;}
function save(){clearTimeout(timer);if(!db)return Promise.resolve();const snap=clone(db);dirty=false;setStatus('Saving locally…');const p=queue.then(()=>api.save(snap));queue=p.catch(()=>{});lastSave=p.then(()=>{if(!dirty)setStatus('Saved locally');},e=>{dirty=true;error(e);throw e;});lastSave.catch(()=>{});return lastSave;}
function changed(){dirty=true;setStatus('Unsaved draft…');clearTimeout(timer);timer=setTimeout(()=>save().catch(()=>{}),300);}
async function flush(){if(dirty)return save();return lastSave;}
const makeAsset=()=>({charts:[],notes:''});
const reviewKey=(w,i)=>i===0?'W:'+w:'D:'+plus(w,i-1);
function makeReview(w,i){const d=i===0?plus(w,-1):plus(w,i-1);return {id:reviewKey(w,i),week:w,type:i===0?'Weekly':'Daily',day:d,target:i===0?w:nextDay(d),createdAt:new Date().toISOString(),assets:Object.fromEntries(defaults.map(a=>[a,makeAsset()])),removedAssets:{},cover:null,simpleReview:1};}
function current(){return db.reviews[active];}
function data(){return current()?.assets[asset];}
function assetHasContent(a){return !!(a?.charts?.length||a?.notes?.trim()||biasHasContent(a));}
function migrateAsset(old){
 const a=makeAsset(),notes=[],seen=new Set(),seenText=new Set();
 function consume(list,source){for(const b of list||[]){if(b.kind==='image'){const key=b.image+'\0'+(b.title||'');if(seen.has(key))continue;seen.add(key);a.charts.push({...clone(b),id:uid(),title:b.title||source});}
 else if(b.kind==='text'&&b.text?.trim()){const t=b.text.trim();if(!seenText.has(t)){seenText.add(t);notes.push(source+':\n'+b.text);}}}}
 for(const st of stages)consume(old[st],st);
 for(const [i,version] of (old.versions||[]).entries())consume(version.blocks,'Outlook version '+(i+1));
 if(old.lesson?.trim())notes.push('Lessons learned:\n'+old.lesson);
 if(old.rating&&old.rating!=='Pending')notes.push('Previous evaluation: '+old.rating);
 a.notes=notes.join('\n\n');return a;
}
function migrateDatabase(d){let changed=false;for(const r of Object.values(d.reviews)){if(r.simpleReview===1)continue;
 const old=r.assets||{};r.legacyAssets=clone(old);const next={};
 for(const [name,a] of Object.entries(old)){const converted=migrateAsset(a);if(name.toUpperCase()==='SUMMARY'){if(assetHasContent(converted))next['LEGACY SUMMARY']=converted;}else next[name]=converted;}
 r.assets=next;r.removedAssets={};r.simpleReview=1;changed=true;
 }
 for(const r of Object.values(d.reviews))for(const group of [r.assets||{},r.removedAssets||{}])for(const a of Object.values(group)){
  const seen=new Set();for(const b of a.charts||[]){if(typeof b.id!=='string'||!b.id||seen.has(b.id)){b.id=uid();changed=true;}seen.add(b.id);}
 }if(seedQuickTitles(d))changed=true;return changed;}

// Market Bias Tracker — independent asset and screenshot records.
// No schema migration is required: legacy items remain unset until first use.
const biasDirections=['Bullish','Bearish','Neutral'];
const biasResults=['Correct','Incorrect','Partial','Pending'];
const biasSymbols={Bullish:'↑',Bearish:'↓',Neutral:'↔',Correct:'✓',Incorrect:'×',Partial:'◐',Pending:'○'};
const resultScore={Correct:1,Partial:.5,Incorrect:0};
const newBias=()=>({version:1,history:[],initialResult:'Pending',finalResult:'Pending'});
function biasState(owner){
 const b=owner?.marketBias;
 return b?.version===1&&Array.isArray(b.history)?b:newBias();
}
function biasFirst(b){return b.history.find(x=>biasDirections.includes(x.direction))||null;}
function biasLast(b){return b.history.at(-1)||null;}
function biasCurrent(b){const x=biasLast(b);return biasDirections.includes(x?.direction)?x.direction:null;}
function biasChanged(b){return b.history.length>1;}
function biasResult(b,which){const v=which==='initial'?b.initialResult:b.finalResult;return biasResults.includes(v)?v:'Pending';}
function setBiasDirection(owner,direction,reason='',at=new Date().toISOString()){
 if(direction!==null&&!biasDirections.includes(direction))throw Error('Invalid bias direction');
 const b=biasState(owner);if(biasCurrent(b)===direction)return false;
 owner.marketBias=b;
 b.history.push({direction,at,reason:String(reason||'').trim()});
 b.finalResult='Pending';
 if(!biasChanged(b))b.initialResult='Pending';
 return true;
}
function setBiasResult(owner,which,value){
 if(!biasResults.includes(value)||!['initial','final'].includes(which))throw Error('Invalid bias evaluation');
 const b=biasState(owner);
 if(which==='initial'&&!biasFirst(b)||which==='final'&&!biasCurrent(b))return false;
 if(!biasChanged(b)){b.initialResult=value;b.finalResult=value;}
 else if(which==='initial')b.initialResult=value;else b.finalResult=value;
 owner.marketBias=b;return true;
}
function biasHasContent(owner){return !!biasFirst(biasState(owner));}
function biasDate(at){
 const d=new Date(at);if(!Number.isFinite(d.getTime()))return null;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tbilisi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).map(x=>[x.type,x.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}
function biasTiming(r,event){
 // Use the board's displayed review period, not the legacy next-session target.
 const end=r.type==='Weekly'?plus(r.week,4):r.day;
 const day=event&&biasDate(event.at);
 return !day||!end?'Unknown':day>end?'Retrospective':'Within period';
}
function biasRecords(scope,period,symbol){
 const records=[];
 for(const r of Object.values(db.reviews)){
  if(r.type!==period)continue;
  for(const [name,a] of Object.entries(r.assets||{})){
   if(symbol&&name!==symbol)continue;
   const owners=scope==='Overall'?[a]:a.charts||[];
   for(const owner of owners){
    const b=biasState(owner),first=biasFirst(b),last=biasLast(b);
    if(!first)continue;
    records.push({initial:{result:biasResult(b,'initial'),timing:biasTiming(r,first)},
     final:biasCurrent(b)?{result:biasResult(b,'final'),timing:biasTiming(r,last)}:null,
     changes:Math.max(0,b.history.length-1)});
   }
  }
 }
 return records;
}
function biasStats(values){
 const counts={Correct:0,Partial:0,Incorrect:0,Pending:0};
 for(const v of values)if(Object.hasOwn(counts,v))counts[v]++;
 const n=counts.Correct+counts.Partial+counts.Incorrect;
 return {counts,n,accuracy:n?(counts.Correct+counts.Partial*.5)/n*100:null};
}
function biasFormat(n){return n===null?'—':n.toFixed(1)+'%';}
function biasTimeLabel(at){const d=new Date(at);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tbilisi',dateStyle:'medium',timeStyle:'short'}).format(d):'Unknown time';}
function biasButton(value,selected,fn,compact=false){
 const e=btn(compact?biasSymbols[value]:biasSymbols[value]+' '+value,fn,'rv-bias-btn');
 e.dataset.tone=value;e.setAttribute('aria-pressed',String(selected));e.title=value;e.setAttribute('aria-label',value);return e;
}
function biasDialog(title,body,trigger){
 closeOverlay();const dialog=$('dialog','rv-asset-dialog rv-bias-dialog');
 const heading=$('h3','rv-grow',title),h=$('div','rv-row');
 const close=()=>{if(overlay!==dialog)return;closeOverlay();if(trigger?.isConnected)trigger.focus();};
 add(h,heading,btn('×',close));dialog.setAttribute('aria-label',title);
 add(dialog,h,body);root.append(dialog);overlay=dialog;
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}});
 dialog.showModal();return close;
}
function showBiasHistory(r,owner,trigger){
 const b=biasState(owner),body=$('div','rv-bias-history-list');
 if(!b.history.length)body.append(txt('No direction recorded.'));
 for(const [i,h] of b.history.entries()){
  const item=$('div','rv-bias-history-item'),row=$('div','rv-row'),v=txt(h.direction||'Not Set','rv-bias-label');v.dataset.tone=h.direction||'Pending';
  add(row,txt(i===0?'Initial bias':'Revision '+i,'rv-grow rv-muted'),v);
  add(item,row,txt(biasTimeLabel(h.at)+' · '+biasTiming(r,h)));
  if(h.reason)item.append(txt(h.reason,'rv-bias-reason'));
  body.append(item);
 }
 biasDialog('Bias History · '+b.history.length+' records',body,trigger);
}
function confirmBiasChange(r,owner,direction,trigger,draw){
 const previous=biasCurrent(biasState(owner)),body=$('div','rv-bias-change-form');
 const from=txt((previous||'Not Set')+' → '+(direction||'Not Set'),'rv-bias-transition');
 const reason=$('textarea','rv-text');reason.placeholder='Reason for change (optional)';reason.setAttribute('aria-label','Reason for bias change');
 const actions=$('div','rv-row rv-bias-dialog-actions');
 add(body,from,txt('Reason for change (optional)'),reason,txt('Date and time are recorded automatically.'),actions);
 const close=biasDialog('Change Market Bias',body,trigger);
 add(actions,btn('Cancel',close),btn('Confirm Change',()=>{
  if(current()!==r)return close();
  if(setBiasDirection(owner,direction,reason.value)){changed();close();draw();}else close();
 },'rv-primary'));
 reason.focus();
}
function makeBiasControls(r,owner,compact=false){
 const head=$('div',compact?'rv-bias-head rv-bias-compact':'rv-bias-head'),
 foot=$('div',compact?'rv-bias-foot rv-bias-compact':'rv-bias-foot');
 let expanded=!compact;
 function draw(){
  head.replaceChildren();foot.replaceChildren();
  const b=biasState(owner),currentBias=biasCurrent(b),first=biasFirst(b),dual=biasChanged(b);
  const line=$('div','rv-bias-line'),directions=$('div','rv-bias-buttons');
  if(!compact)line.append(txt(r.type+' Bias','rv-bias-heading'));
  for(const d of biasDirections){
   let button;button=biasButton(d,currentBias===d,()=>{
    const next=currentBias===d?null:d;
    if(!first){if(setBiasDirection(owner,next)){changed();expanded=true;draw();}}
    else confirmBiasChange(r,owner,next,button,draw);
   },compact);directions.append(button);
  }
  line.append(directions);head.append(line);
  const meta=$('div','rv-bias-line rv-bias-meta');
  const summary=txt(currentBias?(dual?'Initial: '+first.direction+' · Current: '+currentBias:currentBias)+' · '+biasResult(b,'final'):'Bias not set','rv-grow rv-muted');
  if(currentBias)summary.dataset.tone=currentBias;
  const hist=btn('↶ '+(compact?'':'History ')+b.history.length,()=>showBiasHistory(r,owner,hist),'rv-bias-link');hist.title='Bias History';hist.disabled=!b.history.length;
  const toggle=btn(expanded?'Evaluation ▴':'Evaluation ▾',()=>{expanded=!expanded;draw();},'rv-bias-link');toggle.setAttribute('aria-expanded',String(expanded));
  add(meta,summary,hist,toggle);foot.append(meta);
  if(!expanded||!first)return;
  function evaluation(label,which,available){
   const row=$('div','rv-bias-evaluation'),options=$('div','rv-bias-buttons');
   row.append(txt(label,'rv-bias-heading'));
   for(const v of biasResults){
    const e=biasButton(v,biasResult(b,which)===v,()=>{if(setBiasResult(owner,which,v)){changed();draw();}},compact);
    e.disabled=!available;options.append(e);
   }
   row.append(options);foot.append(row);
  }
  if(dual)evaluation('Initial · '+first.direction,'initial',true);
  if(currentBias)evaluation(dual?'Final · '+currentBias:'Result','final',true);
  if(!currentBias)foot.append(txt('Select a current bias to evaluate its final result.'));
  if(biasTiming(r,first)==='Retrospective'||(currentBias&&biasTiming(r,biasLast(b))==='Retrospective'))foot.append(txt('Includes retrospective entries.','rv-bias-late'));
 }
 draw();return {head,foot};
}
function showBiasAnalytics(){
 const p=newOverlay('Market Bias Accuracy'),filters=$('div','rv-bias-line rv-bias-filters'),body=$('div','rv-bias-analytics-body');
 function select(label,values){
  const wrap=$('label','rv-bias-filter'),e=$('select','rv-input');
  wrap.append(txt(label));for(const [value,name] of values){const opt=$('option','',name);opt.value=value;e.append(opt);}wrap.append(e);filters.append(wrap);e.onchange=draw;return e;
 }
 const scope=select('Scope',[['Overall','Overall Bias'],['Screenshot','Screenshot Bias']]);
 const period=select('Period',[['Weekly','Weekly'],['Daily','Daily']]);
 const assets=[...new Set(Object.values(db.reviews).flatMap(r=>Object.keys(r.assets||{})))].sort();
 const symbol=select('Asset',[['','All Assets'],...assets.map(x=>[x,x])]);
 const timing=select('Recorded',[['Within period','By period end'],['Retrospective','After period end'],['All','All records']]);
 add(p,filters,body);
 function draw(){
  body.replaceChildren();const records=biasRecords(scope.value,period.value,symbol.value);
  const qualifies=x=>x&&(timing.value==='All'||x.timing===timing.value);
  const grid=$('div','rv-bias-stats-grid');
  for(const [key,label] of [['initial','Initial Bias'],['final','Final Bias']]){
   const s=biasStats(records.map(x=>x[key]).filter(qualifies).map(x=>x.result));
   const card=$('div','rv-bias-stat'),value=txt(biasFormat(s.accuracy),'rv-bias-stat-value');
   add(card,txt(label,'rv-bias-heading'),value,txt('Weighted Accuracy · '+s.n+' evaluated'));
   const bar=$('div','rv-bias-stat-bar');
   for(const k of ['Correct','Partial','Incorrect']){
    const seg=$('span');seg.dataset.tone=k;seg.style.width=(s.n?s.counts[k]/s.n*100:0)+'%';bar.append(seg);
   }
   card.append(bar);
   for(const k of biasResults){const row=$('div','rv-row'),l=txt(k,'rv-grow rv-bias-label');l.dataset.tone=k;add(row,l,txt(String(s.counts[k])));card.append(row);}
   grid.append(card);
  }
  body.append(grid);
  const paired=records.filter(x=>qualifies(x.initial)&&qualifies(x.final)&&Object.hasOwn(resultScore,x.initial.result)&&Object.hasOwn(resultScore,x.final.result));
  const diff=paired.length?paired.reduce((s,x)=>s+resultScore[x.final.result]-resultScore[x.initial.result],0)/paired.length*100:null;
  const adaptation=$('div','rv-bias-stat'),v=txt(diff===null?'—':(diff>0?'+':'')+diff.toFixed(1)+' pp','rv-bias-stat-value');
  v.dataset.tone=diff>0?'Correct':diff<0?'Incorrect':'Pending';
  add(adaptation,txt('Bias Adaptation · matched evaluations','rv-bias-heading'),v,txt(paired.length+' paired records · '+records.reduce((s,x)=>s+x.changes,0)+' direction revisions (all matching records)'));
  body.append(adaptation);
  const retrospective=records.filter(x=>x.initial.timing==='Retrospective'||x.final?.timing==='Retrospective').length;
  body.append(txt('Retrospective records: '+retrospective+' · excluded from the default view. “By period end” is not proof of a pre-market forecast. Evaluations are manual; Partial = 0.5.','rv-bias-help'));
 }
 draw();
}


// Chart Evolution: references to existing review charts; no image copies.
const chainNorm=x=>String(x||'').trim().replace(/\s+/g,' ').toLowerCase();
let chainCols=2;
function chains(){return Array.isArray(db.analysisChains)?db.analysisChains:[];}
function chainRef(r,name,b){return {reviewId:r.id,asset:name,chartId:b.id};}
const refKey=x=>JSON.stringify([x.reviewId,x.asset,x.chartId]);
function resolveChainRef(ref){
 const r=db.reviews[ref.reviewId];if(!r)return null;
 const archived=!Object.hasOwn(r.assets||{},ref.asset);
 const a=(archived?r.removedAssets:r.assets)?.[ref.asset];
 const i=a?.charts?.findIndex(b=>b.id===ref.chartId)??-1;
 return i<0?null:{ref,r,a,b:a.charts[i],i,archived};
}
function allChainCharts(symbol){
 const out=[];
 for(const r of Object.values(db.reviews))for(const [name,a] of Object.entries(r.assets||{})){
  if(symbol&&name!==symbol)continue;
  for(const [i,b] of (a.charts||[]).entries())out.push({ref:chainRef(r,name,b),r,a,b,i,archived:false});
 }return out;
}
function chainChrono(a,b){
 return String(a.r.day||'').localeCompare(String(b.r.day||''))||
 String(a.b.chainCapturedAt||'').localeCompare(String(b.b.chainCapturedAt||''))||
 a.r.id.localeCompare(b.r.id)||a.i-b.i||refKey(a.ref).localeCompare(refKey(b.ref));
}
function chainItems(c,chronological=false){
 const seen=new Set(),items=[];
 for(const ref of c.members||[]){const k=refKey(ref);if(seen.has(k))continue;seen.add(k);const x=resolveChainRef(ref);if(x)items.push(x);}
 return chronological||c.order!=='manual'?items.sort(chainChrono):items;
}
function chainsFor(ref){const k=refKey(ref);return chains().filter(c=>c.members.some(m=>refKey(m)===k));}
function chainMatches(ref){
 const x=resolveChainRef(ref),title=chainNorm(x?.b.title);if(!title)return [];
 const linked=new Set(chainsFor(ref).map(c=>c.id));
 return chains().filter(c=>c.status==='Active'&&c.asset===ref.asset&&!linked.has(c.id)&&chainNorm(c.matchTitle)===title)
 .sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
}
function chainName(name){const n=String(name||'').trim();if(!n||n.length>120)throw Error('Enter a chain name (1–120 characters).');return n;}
function chainCreate(ref,name){
 const x=resolveChainRef(ref);if(!x)throw Error('Screenshot is no longer available.');
 const c={id:uid(),name:chainName(name),asset:ref.asset,matchTitle:x.b.title?.trim()||'',createdAt:new Date().toISOString(),status:'Active',order:'auto',members:[clone(ref)]};
 db.analysisChains??=[];db.analysisChains.push(c);return c;
}
function chainAdd(c,ref){
 if(!chains().includes(c)||!resolveChainRef(ref)||ref.asset!==c.asset)throw Error('Screenshot or chain is unavailable.');
 if(c.members.some(m=>refKey(m)===refKey(ref)))return false;
 c.members.push(clone(ref));return true;
}
function chainUnlink(c,ref){c.members=c.members.filter(m=>refKey(m)!==refKey(ref));}
function chainRemoveRefs(predicate){for(const c of chains())c.members=c.members.filter(m=>!predicate(m));}
function chainAffected(predicate){return chains().filter(c=>c.members.some(predicate));}
function reviewConfirm(title,message,label='Delete',action=null,host=root){
 return new Promise(resolve=>{
  const previous=document.activeElement,dialog=$('dialog','rv-asset-dialog rv-confirm-dialog');
  const head=$('div','rv-row'),heading=$('h3','rv-grow',title),body=txt(message,'rv-confirm-message'),feedback=txt('','rv-confirm-error'),actions=$('div','rv-tools rv-asset-dialog-actions');
  feedback.setAttribute('role','alert');feedback.hidden=true;
  let busy=false,finished=false;
  function finish(result){if(finished)return;finished=true;if(dialog.open)dialog.close();dialog.remove();if(previous?.isConnected)previous.focus();resolve(result);}
  const cancel=btn('Cancel',()=>{if(!busy)finish(false);});
  const yes=btn(label,async()=>{
   if(busy||finished)return;
   if(!action){finish(true);return;}
   busy=true;cancel.disabled=yes.disabled=cross.disabled=true;feedback.hidden=true;yes.textContent='Saving…';
   try{await action();finish(true);}
   catch(e){feedback.textContent='Unable to save changes: '+(e?.message||e);feedback.hidden=false;error(e);}
   finally{busy=false;if(!finished){cancel.disabled=yes.disabled=cross.disabled=false;yes.textContent=label;}}
  },'rv-confirm-danger');
  const cross=btn('×',()=>{if(!busy)finish(false);});cross.setAttribute('aria-label','Close confirmation');
  dialog.setAttribute('aria-label',title);add(head,heading,cross);add(actions,cancel,yes);add(dialog,head,body,feedback,actions);
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)finish(false);});
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!busy)finish(false);}});
  dialog.addEventListener('close',()=>{if(!finished)finish(false);});
  host.append(dialog);dialog.showModal();cancel.focus();
 });
}
function chainDeleteWarning(base,predicate,action=null,title='Delete screenshot',label='Delete'){
 const affected=chainAffected(predicate);
 return reviewConfirm(title,base+(affected.length?'\n\nLinked chains ('+affected.length+'):\n'+affected.map(c=>'• '+c.asset+' · '+c.name).join('\n')+'\n\nThe deleted screenshots will also be removed from these chains. Other screenshots remain.':''),label,action);
}
async function persistRemoval(apply,rollback){
 await flush();
 apply();
 try{await save();}catch(e){rollback();clearTimeout(timer);dirty=false;lastSave=Promise.resolve();setStatus('Delete failed — original data retained');throw e;}
}
async function deleteReview(r){
 const key=r.id;
 const ok=await chainDeleteWarning('Delete this entire review? Export a backup first if you want to keep it.',m=>m.reviewId===key,async()=>{
  if(db.reviews[key]!==r)throw Error('Review is no longer available.');
  const members=chainAffected(m=>m.reviewId===key).map(c=>[c,c.members]),week=db.weeks[r.week],hadWeek=Object.hasOwn(db.weeks,r.week);
  await persistRemoval(()=>{
   chainRemoveRefs(m=>m.reviewId===key);delete db.reviews[key];
   if(!Object.values(db.reviews).some(other=>other.week===r.week))delete db.weeks[r.week];
  },()=>{db.reviews[key]=r;for(const [c,refs] of members)c.members=refs;if(hadWeek)db.weeks[r.week]=week;});
 },'Delete review','Delete review');
 if(ok){active=null;smartUndo.clear();batchUndo=null;render();setStatus('Review deleted');}
}
async function deleteChart(r,name,b){
 const a=r.assets[name],list=a?.charts,ref=chainRef(r,name,b),key=refKey(ref);
 const ok=await chainDeleteWarning('Remove this screenshot from the review?',m=>refKey(m)===key,async()=>{
  const i=list?.indexOf(b)??-1;if(i<0)throw Error('Screenshot is no longer available.');
  const cover=r.cover,members=chainAffected(m=>refKey(m)===key).map(c=>[c,c.members]);
  await persistRemoval(()=>{chainRemoveRefs(m=>refKey(m)===key);list.splice(i,1);ensureCover(r);},()=>{list.splice(i,0,b);r.cover=cover;for(const [c,refs] of members)c.members=refs;});
 },'Remove screenshot','Remove');
 if(ok){smartUndo.clear();batchUndo=null;render();setStatus('Screenshot removed');}
}
function chainMove(c,ref,delta){
 const items=chainItems(c),i=items.findIndex(x=>refKey(x.ref)===refKey(ref)),j=i+delta;
 if(i<0||j<0||j>=items.length)return false;
 [items[i],items[j]]=[items[j],items[i]];
 c.members=items.map(x=>x.ref);c.order='manual';return true;
}
function chainStats(c){
 const items=chainItems(c,true),records=items.map(x=>({x,b:biasState(x.b)}));
 const first=records.find(y=>biasFirst(y.b)),last=records.filter(y=>biasCurrent(y.b)).at(-1);
 const current=records.map(y=>biasCurrent(y.b)).filter(Boolean);
 return {records,initial:first?biasFirst(first.b).direction:null,latest:last?biasCurrent(last.b):null,
 changes:current.reduce((n,v,i)=>n+(i>0&&v!==current[i-1]?1:0),0),
 initialStats:biasStats(records.filter(y=>biasFirst(y.b)).map(y=>biasResult(y.b,'initial'))),
 finalStats:biasStats(records.filter(y=>biasCurrent(y.b)).map(y=>biasResult(y.b,'final')))};
}
function chainLabel(x){return x.r.day+' · '+x.r.type+' · '+chartLabel(x.ref.asset,x.b,x.i)+(x.archived?' · Removed asset':'');}
function chainStatus(c){const e=txt('● '+c.status,'rv-chain-status');e.dataset.tone=c.status==='Active'?'Correct':'Pending';return e;}
function chainToggle(c){c.status=c.status==='Active'?'Completed':'Active';changed();}
function chainCommit(){changed();}
function chainPicker(ref,trigger){
 const x=resolveChainRef(ref);if(!x)return;
 const body=$('div','rv-chain-dialog-body'),matches=new Set(chainMatches(ref).map(c=>c.id));
 body.append(txt(chainLabel(x),'rv-chain-title'));
 const related=chains().filter(c=>c.asset===ref.asset).sort((a,b)=>Number(matches.has(b.id))-Number(matches.has(a.id))||Number(b.status==='Active')-Number(a.status==='Active'));
 const list=$('div','rv-chain-pick-list'),existing=new Set(chainsFor(ref).map(c=>c.id));
 const done=()=>{chainCommit();close();render();};
 for(const c of related){
  const row=$('div','rv-chain-pick-row'),left=$('div','rv-grow');
  add(left,txt(c.name,'rv-chain-title'),txt(chainItems(c).length+' charts · '+c.status+(matches.has(c.id)?' · Suggested match':'')));
  const b=btn(existing.has(c.id)?'Linked':'Link',()=>{if(chainAdd(c,ref))done();},matches.has(c.id)?'rv-primary':'');
  b.disabled=existing.has(c.id);add(row,left,b);list.append(row);
 }
 if(!related.length)list.append(txt('No existing chains for '+ref.asset+'.'));
 body.append(list);
 const others=allChainCharts(ref.asset).filter(y=>refKey(y.ref)!==refKey(ref)&&!chainsFor(y.ref).length).sort(chainChrono).reverse();
 if(others.length){
  body.append(txt('Or connect directly to previous screenshots'));
  const picks=$('div','rv-chain-pick-list'),chosen=new Set();
  const search=$('input','rv-input');search.type='search';search.placeholder='Find screenshot by date or title';
  const connect=btn('Connect selected',()=>{if(!chosen.size)return;const c=chainCreate(ref,x.b.title?.trim().slice(0,120)||'Analysis');for(const y of others)if(chosen.has(refKey(y.ref)))chainAdd(c,y.ref);done();},'rv-primary');connect.disabled=true;
  function drawPicks(){picks.replaceChildren();const q=chainNorm(search.value);for(const y of others){if(!chainNorm(chainLabel(y)).includes(q))continue;const key=refKey(y.ref),row=$('label','rv-chain-pick-row'),check=$('input');check.type='checkbox';check.checked=chosen.has(key);check.onchange=()=>{if(check.checked)chosen.add(key);else chosen.delete(key);connect.disabled=!chosen.size;};add(row,check,image(y.b.image,true,'rv-link-preview-thumb'),txt(chainLabel(y),'rv-grow'));picks.append(row);}}
  search.oninput=drawPicks;add(body,search,picks,connect);drawPicks();
 }

 const input=$('input','rv-input');input.maxLength=120;input.placeholder='New chain name';input.value=x.b.title?.trim()||'Analysis chain';input.setAttribute('aria-label','New chain name');
 const row=$('div','rv-row');add(row,input,btn('+ Create & Link',()=>{chainCreate(ref,input.value);done();},'rv-primary'));body.append(row);
 body.append(txt('Suggestions match asset and exact normalized title. Completed chains are not suggested, but can be linked manually.'));
 const close=biasDialog('Link screenshot · '+ref.asset,body,trigger);
}
// Quick Titles: local database, per asset, including titles already in old reviews.
function quickTitleRecords(d,name,create=false){
 if(!Array.isArray(d.quickTitles)){if(!create)return [];d.quickTitles=[];}
 let group=d.quickTitles.find(g=>g.asset===name);
 if(!group&&create){group={asset:name,titles:[]};d.quickTitles.push(group);}
 return Array.isArray(group?.titles)?group.titles:[];
}
function seedQuickTitles(d){
 let updated=false;
 for(const r of Object.values(d.reviews))for(const group of [r.assets||{},r.removedAssets||{}])for(const [name,a] of Object.entries(group))for(const b of a.charts||[]){
  const title=String(b.title||'').trim(),key=chainNorm(title);if(!key)continue;
  const records=quickTitleRecords(d,name,true);
  if(!records.some(x=>chainNorm(x.title)===key)){records.push({title,hidden:false});updated=true;}
 }
 return updated;
}
function rememberQuickTitle(name,value){
 const title=String(value||'').trim(),key=chainNorm(title);if(!key)return false;
 const records=quickTitleRecords(db,name,true),found=records.find(x=>chainNorm(x.title)===key);
 if(found){found.hidden=false;found.lastUsed=new Date().toISOString();}
 else records.push({title,hidden:false,lastUsed:new Date().toISOString()});
 return true;
}
function quickTitleList(name){
 const counts=new Map();for(const x of allChainCharts(name)){const k=chainNorm(x.b.title);if(k)counts.set(k,(counts.get(k)||0)+1);}
 return quickTitleRecords(db,name).filter(x=>!x.hidden&&chainNorm(x.title)).slice().sort((a,b)=>(counts.get(chainNorm(b.title))||0)-(counts.get(chainNorm(a.title))||0)||String(b.lastUsed||'').localeCompare(String(a.lastUsed||''))||a.title.localeCompare(b.title));
}
function titleControl(name,b,index){
 const wrap=$('div','rv-quick-title-wrap rv-title-picker'),input=$('input','rv-input rv-chart-title'),panel=$('div','rv-title-options');
 input.type='text';input.placeholder='Type or select title...';input.value=b.title||'';input.autocomplete='off';input.spellcheck=false;input.readOnly=false;input.disabled=false;
 input.setAttribute('aria-label','Screenshot '+(index+1)+' title');input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls',panel.id='rv-title-'+uid());panel.hidden=true;
 let committed=input.value,linkTimer,filter='',highlight=-1;
 function refreshLinks(){clearTimeout(linkTimer);if(!input.isConnected)return;for(const el of root.querySelectorAll('.rv-chain-card-links'))el.rvDraw?.();}
 function scheduleLinks(){clearTimeout(linkTimer);linkTimer=setTimeout(refreshLinks,250);}
 function commit(){if(input.value===committed)return;committed=input.value;b.title=input.value;rememberQuickTitle(name,input.value);changed();scheduleLinks();}
 function hidePanel(){panel.hidden=true;input.setAttribute('aria-expanded','false');wrap.classList.remove('rv-title-open');highlight=-1;}
 function choose(title){input.value=title;b.title=title;rememberQuickTitle(name,title);committed=title;changed();hidePanel();input.blur();refreshLinks();}
 function drawPanel(){
  panel.replaceChildren();const items=quickTitleList(name).filter(x=>!filter||chainNorm(x.title).includes(filter));highlight=-1;
  for(const item of items){
   const row=$('div','rv-title-option'),pick=$('button','rv-title-choice',item.title),remove=$('button','rv-title-forget','×');
   pick.type=remove.type='button';pick.title='Use '+item.title;pick.setAttribute('aria-pressed',String(chainNorm(input.value)===chainNorm(item.title)));
   remove.title='Forget saved title (existing screenshots stay unchanged)';remove.setAttribute('aria-label','Forget '+item.title);
   pick.onpointerdown=remove.onpointerdown=e=>e.preventDefault();
   pick.onclick=()=>choose(item.title);
   remove.onclick=()=>{item.hidden=true;changed();drawPanel();};
   add(row,pick,remove);panel.append(row);
  }
  if(!items.length)panel.append(txt('Type any title, then press Enter to save.','rv-title-hint'));
  panel.hidden=false;wrap.classList.add('rv-title-open');input.setAttribute('aria-expanded','true');
 }
 input.addEventListener('focus',()=>{filter='';drawPanel();});
 input.addEventListener('click',()=>{if(panel.hidden){filter='';drawPanel();}});
 input.addEventListener('input',()=>{b.title=input.value;changed();filter=chainNorm(input.value);drawPanel();scheduleLinks();});
 input.addEventListener('change',commit);
 input.addEventListener('blur',()=>{commit();});
 input.addEventListener('keydown',e=>{
  e.stopPropagation();if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();hidePanel();return;}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();if(panel.hidden){filter='';drawPanel();}
   const choices=[...panel.querySelectorAll('.rv-title-choice')];if(!choices.length)return;
   highlight=e.key==='ArrowDown'?(highlight+1)%choices.length:(highlight<=0?choices.length-1:highlight-1);
   choices.forEach((x,i)=>x.classList.toggle('rv-title-highlight',i===highlight));choices[highlight].scrollIntoView({block:'nearest'});return;
  }
  if(e.key==='Enter'){e.preventDefault();const options=panel.querySelectorAll('.rv-title-choice');if(!panel.hidden&&highlight>=0&&options[highlight]){options[highlight].click();return;}commit();hidePanel();input.blur();refreshLinks();}
 });
 input.addEventListener('keyup',e=>e.stopPropagation());
 wrap.addEventListener('focusout',e=>{if(!wrap.contains(e.relatedTarget)){commit();hidePanel();}});
 add(wrap,input,panel);return wrap;
}
// Match previous original screenshots, not just pre-created chains.
// Never merge separate active chains or silently reuse a completed chain.
function smartLinkPlan(ref){
 const current=resolveChainRef(ref),title=chainNorm(current?.b.title);if(!current||!title)return {current,loose:[],matches:[]};
 const key=refKey(ref),prior=allChainCharts(ref.asset).filter(x=>refKey(x.ref)!==key&&chainNorm(x.b.title)===title&&chainChrono(x,current)<0).sort(chainChrono);
 const loose=prior.filter(x=>chainsFor(x.ref).length===0);
 const matches=chainMatches(ref).filter(c=>chainItems(c,true).some(x=>!x.archived&&chainChrono(x,current)<0));
 return {current,loose,matches};
}
const smartUndo=new Map();
const smartSignature=c=>JSON.stringify([c.name,c.status,c.order,c.matchTitle,c.members.map(refKey)]);
function canUndoSmart(ref,c){const entry=smartUndo.get(refKey(ref));return entry?.database===db&&entry.chain===c&&entry.signature===smartSignature(c);}

function smartLinkApply(ref,selectedId=null){
 const plan=smartLinkPlan(ref);if(!plan.current||chainsFor(ref).length)return false;
 if(plan.matches.length>1&&!selectedId)throw Error('Choose which matching chain to continue.');
 const existing=selectedId?plan.matches.find(c=>c.id===selectedId):plan.matches[0];
 if(selectedId&&!existing)throw Error('Matching chain changed; please try again.');
 if(!existing&&!plan.loose.length)return false;
 const before=new Set(existing?existing.members.map(refKey):[]);
 const c=existing||chainCreate(plan.loose[0].ref,plan.current.b.title.trim().slice(0,120));
 for(const x of plan.loose)chainAdd(c,x.ref);chainAdd(c,ref);
 const added=c.members.filter(m=>!before.has(refKey(m))).map(refKey);
 smartUndo.set(refKey(ref),{database:db,chain:c,created:!existing,added,signature:smartSignature(c)});
 chainCommit();return true;
}
function undoSmartLink(ref){
 const key=refKey(ref),entry=smartUndo.get(key);if(!entry||!chains().includes(entry.chain)||!canUndoSmart(ref,entry.chain))return false;
 const {chain:c,added}=entry,keys=new Set(added);c.members=c.members.filter(m=>!keys.has(refKey(m)));
 if(entry.created&&!c.members.length)db.analysisChains=chains().filter(x=>x!==c);
 smartUndo.delete(key);chainCommit();return true;
}
function smartDates(items){
 const dates=[...new Set(items.map(x=>x.r.day+' · '+(x.r.type==='Weekly'?'Weekly':date(x.r.day).toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'}))))];
 return dates.slice(0,3).join(' / ')+(dates.length>3?' / +'+(dates.length-3)+' more':'');
}
function smartChoose(ref,trigger){
 const plan=smartLinkPlan(ref),body=$('div','rv-chain-dialog-body');
 body.append(txt('Choose which '+plan.current.b.title+' analysis to continue. Separate chains will not be merged.'));
 for(const c of plan.matches){const row=$('div','rv-chain-pick-row'),left=$('div','rv-grow'),items=chainItems(c,true);
  add(left,txt(c.name,'rv-chain-title'),txt(items.length+' charts · '+smartDates(items)),txt(plan.loose.length?'+ '+plan.loose.length+' matching unlinked charts':''));
  add(row,left,btn('Link All',()=>{if(smartLinkApply(ref,c.id)){close();render();}},'rv-primary'));body.append(row);
 }
 const close=biasDialog('Matching analyses',body,trigger);
}
function previewSmart(ref,trigger){
 const plan=smartLinkPlan(ref);if(!plan.current)return;
 if(plan.matches.length>1)return smartChoose(ref,trigger);
 const c=plan.matches[0],items=[...(c?chainItems(c,true):[]),...plan.loose,plan.current].sort(chainChrono);
 const body=$('div','rv-chain-dialog-body'),list=$('div','rv-chain-pick-list');
 body.append(txt('These screenshots will be connected. Original images stay in Review.'));
 for(const x of items){const row=$('div','rv-chain-pick-row');add(row,image(x.b.image,true,'rv-link-preview-thumb'),txt(chainLabel(x),'rv-grow'),txt(refKey(x.ref)===refKey(ref)?'Current':'Match'));list.append(row);}
 body.append(list);const actions=$('div','rv-tools');body.append(actions);
 const close=biasDialog('Preview matching screenshots',body,trigger);
 add(actions,btn('Cancel',close),btn('Link All',()=>{if(smartLinkApply(ref,c?.id)){close();render();}},'rv-primary'));
}
function chainCard(r,name,b){
 const ref=chainRef(r,name,b),box=$('div','rv-chain-card-links');
 function draw(){
  box.replaceChildren();const linked=chainsFor(ref);
  for(const c of linked){
   const row=$('div','rv-chain-link-row'),left=$('div','rv-grow');
   add(left,txt(c.name,'rv-chain-title'),txt(chainItems(c).length+' linked charts · '+c.status));
   add(row,left,btn('View All',()=>showChain(c.id),'rv-chain-accent'));
   if(canUndoSmart(ref,c))row.append(btn('Undo',()=>{if(undoSmartLink(ref))render();}));
   const more=btn('⋯',()=>chainPicker(ref,more));more.title='Advanced linking options';more.setAttribute('aria-label','Advanced linking options');row.append(more);
   const unlink=btn('Unlink',async()=>{if(!await reviewConfirm('Unlink screenshot','Unlink this screenshot from '+c.name+'? The original screenshot stays in Review.','Unlink'))return;chainUnlink(c,ref);smartUndo.delete(refKey(ref));chainCommit();render();});row.append(unlink);box.append(row);
  }
  if(linked.length)return;
  const plan=smartLinkPlan(ref),row=$('div','rv-row');
  if(plan.loose.length||plan.matches.length){
   row.classList.add('rv-smart-link-row');const left=$('div','rv-grow');
   if(plan.matches.length>1){add(left,txt(plan.matches.length+' matching analyses','rv-chain-title'),txt('Choose which analysis to continue.'));const choose=btn('Choose',()=>smartChoose(ref,choose),'rv-primary');add(row,left,choose);}
   else {const existing=plan.matches[0],items=[...(existing?chainItems(existing,true):[]),...plan.loose].sort(chainChrono);
    add(left,txt(items.length+' matching photo'+(items.length===1?'':'s')+' found','rv-chain-title'),txt(smartDates(items)));
    const preview=btn('Preview',()=>previewSmart(ref,preview));add(row,left,preview,btn('Link All',()=>{if(smartLinkApply(ref,existing?.id))render();},'rv-primary'));
   }
   const more=btn('⋯',()=>chainPicker(ref,more));more.title='Manual linking';more.setAttribute('aria-label','Manual linking');row.append(more);
  }else{row.classList.add('rv-smart-link-empty');const manual=btn('Link manually',()=>chainPicker(ref,manual),'rv-quick-manage');add(row,txt(chainNorm(b.title)?'No previous matching photos':'','rv-grow'),manual);}
  box.append(row);
 }
 box.rvDraw=draw;draw();return {box,draw};
}
function chainRename(c,returnTo){
 const body=$('div','rv-chain-dialog-body'),input=$('input','rv-input');
 input.value=c.name;input.maxLength=120;input.setAttribute('aria-label','Chain name');
 const match=$('input','rv-input');match.value=c.matchTitle||'';match.maxLength=120;match.setAttribute('aria-label','Matching screenshot title');
 add(body,txt('Chain name'),input,txt('Smart match title (exact, case-insensitive)'),match);
 const actions=$('div','rv-row');body.append(actions);
 const close=biasDialog('Edit chain',body);
 add(actions,btn('Cancel',()=>{close();returnTo();}),btn('Save',()=>{c.name=chainName(input.value);c.matchTitle=match.value.trim();chainCommit();close();returnTo();},'rv-primary'));
 input.focus();
}
function chainAddPicker(c,returnTo){
 const body=$('div','rv-chain-dialog-body'),search=$('input','rv-input'),list=$('div','rv-chain-pick-list'),chosen=new Set();
 search.placeholder='Search dates or screenshot titles';search.type='search';
 const already=new Set(c.members.map(refKey)),items=allChainCharts(c.asset).sort(chainChrono).filter(x=>!already.has(refKey(x.ref)));
 function draw(){
  list.replaceChildren();const q=chainNorm(search.value);
  for(const x of items){if(!chainNorm(chainLabel(x)).includes(q))continue;const k=refKey(x.ref),row=$('label','rv-chain-pick-row'),check=$('input');check.type='checkbox';check.checked=chosen.has(k);check.onchange=()=>{if(check.checked)chosen.add(k);else chosen.delete(k);};add(row,check,txt(chainLabel(x),'rv-grow'));list.append(row);}
  if(!list.children.length)list.append(txt('No available screenshots.'));
 }
 search.oninput=draw;add(body,search,list);
 const actions=$('div','rv-row');body.append(actions);
 const close=biasDialog('Add screenshots · '+c.asset,body);
 add(actions,btn('Cancel',()=>{close();returnTo();}),btn('Add selected',()=>{for(const x of items)if(chosen.has(refKey(x.ref)))chainAdd(c,x.ref);chainCommit();close();returnTo();},'rv-primary'));draw();
}
async function chainDelete(c,returnTo){
 const ok=await reviewConfirm('Delete chain','Delete chain "'+c.name+'"? All original screenshots stay in Review.','Delete chain',async()=>{
  const previous=db.analysisChains;
  await persistRemoval(()=>{db.analysisChains=chains().filter(x=>x.id!==c.id);},()=>{db.analysisChains=previous;});
 });
 if(ok){smartUndo.clear();batchUndo=null;returnTo();}
}
function showChains(){
 const p=newOverlay('Analysis Chains'),bar=$('div','rv-chain-toolbar'),body=$('div','rv-chain-manager');
 const search=$('input','rv-input');search.type='search';search.placeholder='Search chains…';
 const statusFilter=$('select','rv-input'),assetFilter=$('select','rv-input');
 for(const name of ['All','Active','Completed'])statusFilter.append($('option','',name));
 for(const name of ['All Assets',...new Set(chains().map(c=>c.asset))])assetFilter.append($('option','',name));
 add(bar,search,statusFilter,assetFilter);add(p,bar,body);
 function draw(){
  body.replaceChildren();const q=chainNorm(search.value);
  const list=chains().filter(c=>chainNorm(c.asset+' '+c.name+' '+c.matchTitle).includes(q));
  const counts=$('div','rv-row');add(counts,txt(chains().length+' total · '+chains().filter(c=>c.status==='Active').length+' active · '+chains().filter(c=>c.status==='Completed').length+' completed'));body.append(counts);
  for(const c of list){
   const items=chainItems(c,true),card=$('div','rv-chain-manager-card'),row=$('div','rv-row'),left=$('div','rv-grow');
   add(left,txt(c.asset+' · '+c.name,'rv-chain-title'),txt(items.length+' screenshots · '+(items.length?items[0].r.day+' → '+items.at(-1).r.day:'Empty chain')));
   add(row,left,chainStatus(c));card.append(row);
   const actions=$('div','rv-tools');
   add(actions,btn('View All',()=>showChain(c.id),'rv-primary'),btn('Add screenshots',()=>chainAddPicker(c,showChains)),btn('Rename / Match',()=>chainRename(c,showChains)),btn(c.status==='Active'?'Complete':'Reopen',()=>{chainToggle(c);draw();}),btn('Delete chain',()=>chainDelete(c,draw),'rv-danger'));card.append(actions);body.append(card);
  }
  if(!list.length)body.append(txt('No matching chains. Link matching screenshots directly from Review, or use Link manually.','rv-empty'));
 }
 search.oninput=draw;draw();
}
function showChainImage(c,x){
 // Reuse the existing full-resolution zoom/pan viewer, with a return to the chain.
 showViewer([{id:x.b.image,label:chainLabel(x)}]);
 const p=overlay,head=p.firstElementChild;head.insertBefore(btn('← All linked charts',()=>showChain(c.id)),head.lastElementChild);
}
function showChain(id){
 const c=chains().find(x=>x.id===id);if(!c)return showChains();
 const p=newOverlay(c.asset+' · '+c.name),bar=$('div','rv-chain-toolbar'),scroll=$('div','rv-chain-scroll');
 p.classList.add('rv-chain-overlay');add(p,bar,scroll);
 function draw(){
  bar.replaceChildren();scroll.replaceChildren();
  const items=chainItems(c);
  add(bar,btn('← Chains',showChains),chainStatus(c),txt(items.length+' linked charts'),btn('Add screenshots',()=>chainAddPicker(c,()=>showChain(id))),btn('Rename / Match',()=>chainRename(c,()=>showChain(id))),btn('Chronological order',()=>{c.order='auto';chainCommit();draw();}),txt(c.order==='manual'?'Manual order':'Auto order'));
  const sizes=$('div','rv-chain-size');sizes.append(txt('Grid size'));
  for(const n of [1,2,3,4]){const b=btn(String(n),()=>{chainCols=n;draw();},chainCols===n?'rv-primary':'');b.setAttribute('aria-pressed',String(chainCols===n));sizes.append(b);}bar.append(sizes);
  const grid=$('div','rv-chain-grid');grid.style.setProperty('--chain-cols',String(chainCols));
  for(const [i,x] of items.entries()){
   const card=$('article','rv-chain-view-card'),head=$('div','rv-row');
   const title=$('div','rv-grow');add(title,txt(String(i+1).padStart(2,'0')+' · '+chartLabel(x.ref.asset,x.b,x.i),'rv-chain-title'),txt(x.r.day+' · '+x.r.type+(x.archived?' · Removed asset':'')));
   if(x.b.chainCapturedAt)title.append(txt('Added '+biasTimeLabel(x.b.chainCapturedAt)));
   add(head,title);card.append(head);
   const pic=image(x.b.image,false,'rv-chain-full-image');pic.alt=chainLabel(x);pic.onclick=()=>showChainImage(c,x);pic.tabIndex=0;pic.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showChainImage(c,x);}};card.append(pic);
   const foot=$('div','rv-tools');
   const up=btn('↑',()=>{if(chainMove(c,x.ref,-1)){chainCommit();draw();}}),down=btn('↓',()=>{if(chainMove(c,x.ref,1)){chainCommit();draw();}});up.disabled=i===0;down.disabled=i===items.length-1;up.title='Move earlier in chain';down.title='Move later in chain';
   add(foot,up,down,btn('Fullscreen',()=>showChainImage(c,x)),btn('Unlink',async()=>{if(!await reviewConfirm('Unlink screenshot','Unlink screenshot? Original stays in Review.','Unlink'))return;chainUnlink(c,x.ref);chainCommit();draw();}));card.append(foot);grid.append(card);
  }
  if(!items.length)grid.append(txt('No linked screenshots. Add screenshots to this chain.','rv-empty'));
  scroll.append(grid);
 }
 draw();
}

function chartLabel(a,b,i){return b.title?.trim()||'Screenshot '+(i+1);}
function allImages(r){const out=[];for(const [a,v] of Object.entries(r.assets))for(const [i,b] of v.charts.entries())out.push({id:b.image,label:a+' · '+chartLabel(a,b,i)});return out;}
function meaningful(r){return !!r&&Object.values(r.assets).some(assetHasContent);}
function ensureCover(r){if(r.cover&&!allImages(r).some(x=>x.id===r.cover))r.cover=null;}
function validSymbol(val){const n=val.trim().toUpperCase();if((n!=='LEGACY SUMMARY'&&!/^[A-Z0-9._:/-]{1,40}$/.test(n))||['__PROTO__','CONSTRUCTOR','PROTOTYPE'].includes(n))throw Error('Invalid asset symbol');return n;}
function addAsset(r,n){if(!Object.hasOwn(r.assets,n)){if(Object.hasOwn(r.removedAssets,n)){r.assets[n]=r.removedAssets[n];delete r.removedAssets[n];}else r.assets[n]=makeAsset();}return n;}
function removeAsset(r,n){if(!Object.hasOwn(r.assets,n))return;r.removedAssets[n]=r.assets[n];delete r.assets[n];ensureCover(r);}
function image(id,small=false,cls=''){const e=$('img',cls);e.loading='lazy';e.alt='Review chart';api.imageUrl(id,small).then(u=>e.src=u).catch(()=>{e.alt='Image unavailable';});return e;}
function header(title,sub,actions){const h=$('div','rv-header');const left=$('div','rv-grow');add(left,$('h2','',title),txt(sub));if(title==='Market Review'&&window.byobModuleOptions)actions.append(window.byobModuleOptions('review'));return add(h,left,actions);}
function statusEl(){const e=txt(status,'rv-status');e.setAttribute('role','status');return e;}
async function loadSharedReview(){
 if(!api)throw Error('Requires the Electron desktop app.');
 if(loadPromise){await loadPromise;return;}
 if(!db){loadPromise=api.load().then(async d=>{db=d;if(migrateDatabase(d))await save();}).finally(()=>{loadPromise=null;});await loadPromise;}
}
async function init(){if(!db)root.textContent='Loading Market Review…';await loadSharedReview();if(!root.hidden)render();}
let analyticsMounted=null;
window.byobAnalyticsOpen=async()=>{
 if(!analyticsRoot)return;
 try{
  if(!db)analyticsRoot.textContent='Loading Analytics…';
  await loadSharedReview();if(analyticsRoot.hidden)return;
  if(analyticsMounted?.db===db&&analyticsMounted.p.isConnected){if(!analyticsMounted.p.dataset.analyticsSaving)analyticsMounted.draw();return;}
  analyticsRoot.replaceChildren();
  showAnalytics(null,analyticsRoot);
 }catch(e){analyticsRoot.textContent='Unable to load Analytics: '+e.message;}
};
window.byobAnalyticsClose=()=>{if(dirty)save().catch(()=>{});};

window.byobReviewClose=()=>{closeOverlay();if(dirty)save().catch(()=>{});};
window.byobReviewOpen=()=>init().catch(e=>{root.textContent='Unable to load Review: '+e.message;});
function render(){if(!db)return;root.replaceChildren();if(active&&current())renderEditor();else renderBoard();}

// Delete an entire week only if none of its reviews retain analysis content.
function weekReviewEntries(w){
 return Object.entries(db.reviews).filter(([key,r])=>r?.week===w||(!r?.week&&[0,1,2,3,4,5].some(i=>key===reviewKey(w,i))));
}
function legacyContent(a){
 if(!a||typeof a!=='object')return false;
 if(assetHasContent(a)||a.lesson?.trim()||(a.rating&&a.rating!=='Pending'))return true;
 const blocks=[...stages.flatMap(st=>Array.isArray(a[st])?a[st]:[]),...(Array.isArray(a.versions)?a.versions.flatMap(v=>Array.isArray(v?.blocks)?v.blocks:[]):[])];
 return blocks.some(b=>b?.kind==='image'||(b?.kind==='text'&&String(b.text||'').trim()));
}
function weekReviewHasContent(r){
 if(!r)return false;
 if(r.cover||biasHasContent(r))return true;
 for(const group of [r.assets,r.removedAssets,r.legacyAssets]){
  if(Object.values(group||{}).some(legacyContent))return true;
 }
 return false;
}
function canDeleteWeek(w){
 return Object.hasOwn(db.weeks,w)&&!weekReviewEntries(w).some(([,r])=>weekReviewHasContent(r));
}
async function deleteEmptyWeek(w){
 if(!canDeleteWeek(w))throw Error('This week contains saved review data.');
 const ok=await reviewConfirm('Delete empty week','Delete the entire week '+period(w)+'?\n\nAll empty Review cards in this week will be removed. Other weeks and saved titles will remain unchanged.','Delete week',async()=>{
  // Flush first; capture and validate the exact records being removed.
  await flush();
  if(!canDeleteWeek(w))throw Error('This week now contains saved review data. Nothing was deleted.');
  const entries=weekReviewEntries(w),keys=new Set(entries.map(([k])=>k)),week=db.weeks[w];
  const members=chainAffected(m=>keys.has(m.reviewId)).map(c=>[c,c.members]);
  await persistRemoval(()=>{
   if(!canDeleteWeek(w))throw Error('This week now contains saved review data.');
   chainRemoveRefs(m=>keys.has(m.reviewId));
   for(const [key] of entries)delete db.reviews[key];
   delete db.weeks[w];
  },()=>{
   db.weeks[w]=week;
   for(const [key,r] of entries)db.reviews[key]=r;
   for(const [c,refs] of members)c.members=refs;
  });
 });
 if(ok){active=null;smartUndo.clear();batchUndo=null;render();setStatus('Empty week deleted');}
}

function renderBoard(){active=null;
 const tools=$('div','rv-tools'),picker=$('input','rv-input');picker.type='date';picker.value=([0,6].includes(date(today()).getUTCDay())?plus(monday(today()),7):monday(today()));
 add(tools,btn('Chains',showChains,'rv-chain-accent'),btn('Backup',async()=>{await flush();if(await api.backup())setStatus('Backup created');}),btn('Restore',async()=>{if(!await reviewConfirm('Restore Review','Replace all current Review data with this backup? Trading data is not affected.','Restore'))return;await flush();if(await api.restore()){db=await api.load();smartUndo.clear();if(migrateDatabase(db))await save();render();setStatus('Review restored');}}),picker,btn('+ New Review',async()=>{if(!picker.value)throw Error('Choose a week date');const w=monday(picker.value);db.weeks[w]??={createdAt:new Date().toISOString()};const k=reviewKey(w,0);db.reviews[k]??=makeReview(w,0);await save();open(w,0);},'rv-primary'));
 add(root,header('Market Review','Weekly outlook & daily market analysis · Global',tools),statusEl());
 const weeks=Object.keys(db.weeks).sort().reverse();if(!weeks.length)add(root,txt('Choose the target week and select New Review to start.','rv-empty'));
 for(const w of weeks){const section=$('section','rv-week'),top=$('div','rv-row'),left=$('div','rv-grow');add(left,txt('WEEK '+weekNumber(w),'rv-weekno'),$('h3','',period(w)));const count=[1,2,3,4,5].filter(i=>meaningful(db.reviews[reviewKey(w,i)])).length;const progress=$('div','rv-progress'),bar=$('span');bar.style.width=count*20+'%';progress.append(bar);const right=$('div');add(right,txt(count+' / 5 Days'),progress);add(top,left,right);if(canDeleteWeek(w)){const removeWeek=btn('Delete week',()=>deleteEmptyWeek(w),'rv-danger');removeWeek.title='Delete this entire empty week';top.append(removeWeek);}section.append(top);
 const board=$('div','rv-board');
 for(let i=0;i<6;i++){const r=db.reviews[reviewKey(w,i)],filled=meaningful(r),card=$('button','rv-card '+(i===0?'weekly ':'')+(filled?'':'empty'));card.type='button';card.onclick=()=>open(w,i).catch(error);
 const top=$('div','rv-cardtop'),left=$('div');add(left,$('strong','',['Weekly Review','Monday','Tuesday','Wednesday','Thursday','Friday'][i]),txt(fmt(i===0?plus(w,-1):plus(w,i-1))));add(top,left,txt(filled?'●':'○'));card.append(top);
 const imgs=r?allImages(r):[],cover=imgs.find(x=>x.id===r?.cover)||imgs[0];
 if(cover)card.append(image(cover.id,true,'rv-preview'));else {const ph=$('div','rv-placeholder');add(ph,txt(filled?'▤':'+','rv-plus'),txt(filled?'Review saved':'Add Review'));card.append(ph);}
 const foot=$('div','rv-footer');if(filled){for(const a of Object.keys(r.assets).filter(a=>assetHasContent(r.assets[a]))){const tag=$('span','rv-tag',a);tag.style.color=a==='DXY'?'#67e8f9':a==='NQ'?'#c4b5fd':a==='GOLD'?'#fcd34d':'#a7d9be';foot.append(tag);}foot.append(txt(imgs.length+' Charts'));}else foot.append(txt('Empty Review'));card.append(foot);board.append(card);}
 section.append(board);root.append(section);}
}
async function open(w,i){await flush();const k=reviewKey(w,i);db.reviews[k]??=makeReview(w,i);active=k;asset=Object.hasOwn(current().assets,'NQ')?'NQ':Object.keys(current().assets)[0]||null;await save();render();}
let batchUndo=null;
function batchSignature(){return JSON.stringify(chains());}
function batchCanUndo(){return batchUndo?.database===db&&batchUndo.after===batchSignature();}
function linkAsset(r,name){
 const items=allChainCharts(name).filter(x=>x.r===r).sort(chainChrono);
 const before=clone(chains());let count=0,ambiguous=0;
 for(const x of items){
  if(chainsFor(x.ref).length)continue;
  const plan=smartLinkPlan(x.ref);
  if(plan.matches.length>1){ambiguous++;continue;}
  if(smartLinkApply(x.ref,plan.matches[0]?.id))count++;
 }
 if(count){batchUndo={database:db,before,after:batchSignature()};render();}
 setStatus(count+' screenshots linked'+(ambiguous?' · '+ambiguous+' need individual chain selection':'')+(count||ambiguous?'':' · No previous matches'));
}
function undoAssetLink(){
 if(!batchCanUndo())return;
 db.analysisChains=clone(batchUndo.before);batchUndo=null;smartUndo.clear();changed();render();
}
function renderEditor(){const r=current();if(!Object.hasOwn(r.assets,asset))asset=Object.keys(r.assets)[0]||null;const a=data();const actions=$('div','rv-tools');add(actions,btn('← Board',async()=>{await flush();active=null;render();}),btn('Compare charts',()=>comparePicker()),btn('Delete review',()=>deleteReview(r),'rv-danger'));
 add(root,header(r.type+' Review',r.type==='Weekly'?period(r.week):fmt(r.day)+' · '+period(r.week),actions),statusEl());
 const panel=$('div','rv-editor');root.append(panel);
 const ar=$('div','rv-tabs rv-asset-tabs');for(const [name,value] of Object.entries(r.assets)){const b=btn(name,()=>{asset=name;render();},name===asset?'rv-active':'');b.title=(value.charts.length)+' charts';ar.append(b);}
 const addButton=btn('+ Asset',()=>showAddAsset(r,addButton));ar.append(addButton);panel.append(ar);
 if(!a){panel.append(txt('No assets. Use + Asset to add a pair or instrument.','rv-empty'));return;}
 const list=a.charts,title=$('div','rv-row');add(title,$('h3','rv-grow',asset+' Analysis'),txt(list.length+' Screenshots'),btn('Remove asset',async()=>{const name=asset;if(!await reviewConfirm('Remove asset','Remove '+name+' from this review?\nIts charts and notes will be retained and restored if you add the same symbol again.','Remove asset'))return;removeAsset(r,name);asset=Object.keys(r.assets)[0]||null;changed();render();},'rv-danger'));title.insertBefore(btn('Smart Link All',()=>linkAsset(r,asset),'rv-chain-accent'),title.lastElementChild);if(batchCanUndo())title.insertBefore(btn('Undo batch',undoAssetLink),title.lastElementChild);panel.append(title);
 const grid=$('div','rv-chart-grid');
 for(const [i,b] of list.entries()){const block=$('div','rv-block rv-chart-card');const chainControl=chainCard(r,asset,b),titleInput=titleControl(asset,b,i);block.append(titleInput);
 const pic=image(b.image,true,'rv-chart-image');pic.alt=chartLabel(asset,b,i);pic.onclick=()=>showViewer([{id:b.image,label:asset+' · '+chartLabel(asset,b,i)}]);block.append(pic);
 const tools=$('div','rv-tools');const up=btn('↑',()=>{[list[i-1],list[i]]=[list[i],list[i-1]];changed();render();});up.title='Move earlier';up.disabled=i===0;const down=btn('↓',()=>{[list[i+1],list[i]]=[list[i],list[i+1]];changed();render();});down.title='Move later';down.disabled=i===list.length-1;add(tools,up,down,btn(r.cover===b.image?'★ Cover':'☆ Cover',()=>{r.cover=b.image;changed();render();}),btn('Copy',()=>api.copyImage(b.image)),btn('Replace',()=>chooseFiles(b)),btn('Fullscreen',()=>showViewer([{id:b.image,label:asset+' · '+chartLabel(asset,b,i)}])),btn('Remove',()=>deleteChart(r,asset,b),'rv-danger'));block.append(tools,chainControl.box);grid.append(block);}
 const drop=$('div','rv-drop rv-grid-drop');add(drop,txt('＋ Add Screenshot'),txt('Ctrl + V · Drag & Drop · Browse'),btn('Browse',()=>chooseFiles()));drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};drop.ondragleave=()=>drop.classList.remove('over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');upload([...e.dataTransfer.files]).catch(error);};grid.append(drop);panel.append(grid);
 const label=$('label','rv-notes-label','ANALYSIS NOTES — OPTIONAL'),notes=$('textarea','rv-text');notes.id='rv-simple-notes';label.htmlFor=notes.id;notes.placeholder='Write your market analysis…';notes.value=a.notes||'';notes.oninput=()=>{a.notes=notes.value;changed();};add(panel,label,notes);
 const bar=$('div','rv-tools rv-savebar');add(bar,btn('Save Review',()=>save(),'rv-primary'));panel.append(bar);
}
function chooseFiles(replace){const context={r:current(),a:data(),name:asset};if(!context.a)return;const input=$('input');input.type='file';input.accept='image/png,image/jpeg,image/webp,image/gif,image/bmp';input.multiple=!replace;input.onchange=()=>upload([...input.files],replace,context).catch(error);input.click();}
async function upload(files,replace,context){if(!active&&!context)return;const {r,a,name}=context||{r:current(),a:data(),name:asset};if(!a)return;const list=a.charts;for(const f of files){if(!f.type.startsWith('image/')&&!/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name||''))continue;const id=await api.addImage(await f.arrayBuffer());if(db.reviews[r.id]!==r||r.assets[name]!==a)throw Error('Review or asset was removed or restored');if(replace){if(!list.includes(replace))throw Error('Screenshot was removed');if(r.cover===replace.image)r.cover=id;replace.image=id;changed();break;}list.push({id:uid(),kind:'image',image:id,title:'',chainCapturedAt:new Date().toISOString()});changed();}await save();if(active===r.id)render();}
document.addEventListener('paste',e=>{if(root.hidden||!active||overlay||!data())return;const files=[...(e.clipboardData?.items||[])].filter(x=>x.kind==='file'&&x.type.startsWith('image/')).map(x=>x.getAsFile()).filter(Boolean);if(files.length){e.preventDefault();upload(files).catch(error);}});
function showAddAsset(r,trigger){
 closeOverlay();
 const dialog=$('dialog','rv-asset-dialog'),form=$('form','rv-asset-form');
 dialog.setAttribute('aria-labelledby','rv-asset-dialog-title');
 const h=$('div','rv-row'),heading=$('h3','rv-grow','Add Asset');heading.id='rv-asset-dialog-title';
 const cancel=()=>{if(overlay!==dialog)return;closeOverlay();if(trigger.isConnected)trigger.focus();};
 const cross=btn('×',cancel);cross.setAttribute('aria-label','Close Add Asset');add(h,heading,cross);
 const label=$('label','rv-notes-label','ASSET SYMBOL'),input=$('input','rv-input rv-asset-symbol');
 input.type='text';input.id='rv-new-asset-symbol';label.htmlFor=input.id;input.placeholder='e.g. EURUSD, ES, BTCUSD';input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-describedby','rv-asset-hint');
 const hint=txt('Enter the symbol of your asset.','rv-asset-hint rv-muted');hint.id='rv-asset-hint';hint.setAttribute('aria-live','polite');
 const submit=$('button','rv-btn rv-primary','+ Add Asset');submit.type='submit';submit.disabled=true;
 const actions=$('div','rv-tools rv-asset-dialog-actions');add(actions,btn('Cancel',cancel),submit);
 function validate(){let n=null,msg='Enter the symbol of your asset.';if(input.value.trim()){try{n=validSymbol(input.value);if(Object.hasOwn(r.assets,n)){n=null;msg='Asset already exists.';}else if(Object.hasOwn(r.removedAssets,n))msg='Previous charts and notes will be restored.';else msg='';}catch{msg='Use 1–40 letters, digits or . _ : / -';}}
 const invalid=!!input.value.trim()&&!n;input.setAttribute('aria-invalid',String(invalid));hint.classList.toggle('rv-danger',invalid);hint.textContent=msg;submit.disabled=!n;return n;}
 input.addEventListener('input',validate);
 form.addEventListener('submit',e=>{e.preventDefault();const n=validate();if(!n||overlay!==dialog||current()!==r)return;asset=addAsset(r,n);closeOverlay();changed();render();});
 dialog.addEventListener('cancel',e=>{e.preventDefault();cancel();});
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}});
 add(form,h,label,input,hint,actions);dialog.append(form);root.append(dialog);overlay=dialog;dialog.showModal();input.focus();
}
function closeOverlay(){if(overlay?.tagName==='DIALOG'&&overlay.open)overlay.close();overlay?.remove();overlay=null;}
function newOverlay(title){closeOverlay();overlay=$('div','rv-overlay');const h=$('div','rv-row rv-overlay-header');add(h,$('h3','rv-grow',title),btn('Close ×',closeOverlay));overlay.append(h);root.append(overlay);return overlay;}
function comparePicker(){const items=[];for(const x of Object.values(db.reviews).sort((a,b)=>b.day.localeCompare(a.day))){const prefix=x.type+' '+x.day+' · ';for(const [name,a] of Object.entries(x.assets))for(const [i,b] of a.charts.entries())items.push({id:b.image,label:prefix+name+' · '+chartLabel(name,b,i)});}
 const chosen=new Set(),p=newOverlay('Compare charts · select up to 3'),body=$('div','rv-compare-list');body.style.overflow='auto';const go=btn('Open selected charts',()=>showViewer([...chosen].map(i=>items[i])),'rv-primary');go.disabled=true;const search=$('input','rv-input');search.type='search';search.placeholder='Search date, asset or screenshot title…';const count=txt('0 selected');
 function draw(){body.replaceChildren();const q=search.value.toLowerCase().trim();for(const [i,x] of items.entries()){if(q&&!x.label.toLowerCase().includes(q))continue;const label=$('label','rv-row');const cb=$('input');cb.type='checkbox';cb.checked=chosen.has(i);cb.onchange=()=>{if(cb.checked&&chosen.size>=3){cb.checked=false;return;}if(cb.checked)chosen.add(i);else chosen.delete(i);go.disabled=!chosen.size;count.textContent=chosen.size+' selected';};add(label,cb,txt(x.label));body.append(label);}if(!body.children.length)body.append(txt('No matching charts'));}
 search.oninput=draw;const bar=$('div','rv-tools');add(bar,search,count,go);add(p,bar,body);draw();}
function showViewer(items){if(!items.length)return;const p=newOverlay('Chart viewer'),row=$('div','rv-compare');p.append(row);for(const x of items){const pane=$('div'),tools=$('div','rv-tools'),pic=image(x.id);let scale=1;const update=()=>{pic.style.width=scale*100+'%';};add(tools,txt(x.label,'rv-grow'),btn('−',()=>{scale=Math.max(.5,scale-.25);update();}),btn('+',()=>{scale=Math.min(5,scale+.25);update();}),btn('Fit',()=>{scale=1;update();}));update();let drag;pic.draggable=false;pic.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,l:pane.scrollLeft,t:pane.scrollTop};pic.setPointerCapture(e.pointerId);};pic.onpointermove=e=>{if(drag){pane.scrollLeft=drag.l+drag.x-e.clientX;pane.scrollTop=drag.t+drag.y-e.clientY;}};pic.onpointerup=pic.onpointercancel=()=>drag=null;add(pane,tools,pic);row.append(pane);}}

// Analytics V1 — independent research observations; stored in the existing Review backup.
const anLevels=['Daily','Weekly','Monthly'];
const anNorm=v=>String(v??'').trim().replace(/\s+/g,' ').toLocaleLowerCase();
const anClean=v=>String(v??'').trim().replace(/\s+/g,' ');
const anAnchor=(level,d)=>level==='Weekly'?monday(d):level==='Monthly'?d.slice(0,7)+'-01':d;
const anMonthEnd=d=>{const x=date(d);x.setUTCDate(1);x.setUTCMonth(x.getUTCMonth()+1);x.setUTCDate(0);return iso(x);};
const anEnd=(level,d)=>level==='Weekly'?plus(d,6):level==='Monthly'?anMonthEnd(d):d;
const anDayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const anMonths=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// Stage 03 — canonical Gregorian dates and ISO week metadata, derived without rewriting saved records.
function anValidDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=date(value);return Number.isFinite(d.getTime())&&iso(d)===value&&Number(value.slice(0,4))>=1;
}
function anCalendarInfo(value){
 if(!anValidDate(value))throw Error('Invalid calendar date.');
 const d=date(value),year=d.getUTCFullYear(),month=d.getUTCMonth()+1,day=d.getUTCDate(),weekday=d.getUTCDay(),weekStart=monday(value),weekEnd=plus(weekStart,6);
 const thursday=date(plus(weekStart,3)),isoYear=thursday.getUTCFullYear(),jan4=String(isoYear).padStart(4,'0')+'-01-04';
 const isoWeek=1+Math.round((date(weekStart)-date(monday(jan4)))/604800000);
 return {date:value,year,month,quarter:Math.ceil(month/3),day,dayOfYear:1+Math.round((d-date(value.slice(0,4)+'-01-01'))/86400000),weekday:anDayNames[weekday],weekdayIndex:(weekday+6)%7+1,weekdayOccurrence:Math.ceil(day/7),isoYear,isoWeek,isoWeekKey:String(isoYear).padStart(4,'0')+'-W'+String(isoWeek).padStart(2,'0'),weekStart,weekEnd,monthStart:value.slice(0,7)+'-01',monthEnd:anMonthEnd(value)};
}
function anCalendarShift(level,value,delta){
 if(level==='Monthly'){const d=date(anAnchor(level,value));d.setUTCMonth(d.getUTCMonth()+delta);return iso(d);}
 return plus(value,delta*(level==='Weekly'?7:1));
}
function anCalendarTitle(level,value){
 const info=anCalendarInfo(value),d=date(value);
 if(level==='Weekly')return info.isoWeekKey+' · '+fmt(info.weekStart)+(info.weekStart.slice(0,4)!==info.weekEnd.slice(0,4)?', '+info.weekStart.slice(0,4):'')+' – '+fmt(info.weekEnd)+', '+info.weekEnd.slice(0,4);
 if(level==='Monthly')return d.toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
 return d.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
}

function anStore(){
 if(db.analyticsV1===undefined)db.analyticsV1={version:1,keys:[],records:[],assets:[],sessions:[]};
 const a=db.analyticsV1;
 if(a?.version!==1||!['keys','records','assets','sessions'].every(k=>Array.isArray(a[k])))throw Error('Unsupported Analytics data. Your existing data was not changed.');
 return a;
}
// Stage 01: profile definitions are independent from assets and calendar periods.
function anProfileStore(){
 const legacy=anStore();
 if(db.analyticsProfilesV2===undefined)db.analyticsProfilesV2={version:1,activeId:null,profiles:[]};
 const store=db.analyticsProfilesV2;
 if(store?.version!==1||!Array.isArray(store.profiles))throw Error('Unsupported custom profile data. Existing records were not changed.');
 if(!store.profiles.some(p=>p.id==='legacy')&&['keys','records','assets','sessions'].some(k=>legacy[k].length)){
  let name='Existing Analytics',n=2;
  while(store.profiles.some(p=>anNorm(p.name)===anNorm(name)))name='Existing Analytics '+n++;
  store.profiles.unshift({id:'legacy',name,archived:false});
 }
 for(const p of store.profiles){
  if(p.id!=='legacy'&&(p.data?.version!==1||!['keys','records','assets','sessions'].every(k=>Array.isArray(p.data[k]))))throw Error('Unsupported custom profile records. Existing records were not changed.');
 }
 const profilesRestored=anRestoreArchivedProfiles(store);
 anInitAssets(store);
 anInitSharedWords(store);
 const migrationNeeded=store.profiles.some(p=>anProfileData(p).dynamicColumnsVersion!==1)||anRootMigrationNeeded(store),vocabularyNeeded=store.sharedWords.rootIsolationVersion!==1;
 if(migrationNeeded||vocabularyNeeded){const before=clone(store),legacyBefore=clone(legacy);try{const dynamic=migrationNeeded&&anMigrateDynamicColumns(store),roots=migrationNeeded&&anInitRootArchitecture(store),vocabulary=anMigrateRootVocabulary(store);if(dynamic||roots||vocabulary)changed();}catch(e){db.analyticsProfilesV2=before;db.analyticsV1=legacyBefore;throw e;}}
 if(anMigrateBehaviorDefinitions(store)||profilesRestored)changed();
 return store;
}
// Stage 02: shared asset definitions, independent profile memberships.
function anInitAssets(store){
 if(!Array.isArray(store.assetLibrary))store.assetLibrary=[];
 const register=name=>{
  const clean=anClean(name);if(!clean)return null;
  let entry=store.assetLibrary.find(x=>anNorm(x.name)===anNorm(clean));
  if(!entry){entry={id:uid(),name:clean};store.assetLibrary.push(entry);}
  return entry.id;
 };
 for(const pr of store.profiles){
  const d=anProfileData(pr);
  const known=anUnique([...d.assets,...d.records.map(r=>r.asset)]).map(register).filter(Boolean);
  if(!pr.assetState)pr.assetState={enabled:known,lastId:known[0]||null};
  // Never re-enable a hidden asset on startup.
  pr.assetState.enabled=pr.assetState.enabled.filter(id=>store.assetLibrary.some(x=>x.id===id));
  if(!pr.assetState.enabled.includes(pr.assetState.lastId))pr.assetState.lastId=pr.assetState.enabled[0]||null;
 }
}
function anCategoryName(value){
 const n=anClean(value);
 if(!n||n.length>100)throw Error('Enter a category name (1–100 characters).');
 return n;
}
function anRenameAsset(store,id,name){
 const entry=store.assetLibrary.find(x=>x.id===id);if(!entry)throw Error('Category not found.');
 const n=anCategoryName(name);
 if(store.assetLibrary.some(x=>x.id!==id&&anNorm(x.name)===anNorm(n)))throw Error('A category with this name already exists.');
 const old=anNorm(entry.name);
 for(const pr of store.profiles){
  const d=anProfileData(pr);
  d.assets=anUnique(d.assets.map(v=>anNorm(v)===old?n:v));
  for(const r of d.records)if(anNorm(r.asset)===old)r.asset=n;
 }
 entry.name=n;
}
function anProfileData(p){return p?.id==='legacy'?anStore():p?.data;}
function anNewProfileData(){return {version:1,keys:[],records:[],assets:[],sessions:[],dynamicColumnsVersion:1,rootArchitectureVersion:1,smartRoots:{}};}
// Archive is retired. Existing archived profiles are restored, not discarded.
function anRestoreArchivedProfiles(store){
 let updated=false;
 for(const profile of store.profiles){if(profile.archived){profile.archived=false;updated=true;}}
 if(!store.profiles.some(p=>p.id===store.activeId)){
  const next=store.profiles[0]?.id||null;if(store.activeId!==next){store.activeId=next;updated=true;}
 }
 return updated;
}
function anProfileCounts(profile){
 const data=anProfileData(profile);
 return {columns:Object.values(data.smartColumns||{}).reduce((n,cols)=>n+cols.length,0),records:data.records.reduce((n,r)=>n+(r.values||[]).length,0),analyses:(data.smartAnalyses||[]).length};
}
function anDeleteProfile(store,id){
 // Only called after explicit confirmation, inside the existing transactional save.
 const profile=store.profiles.find(p=>p.id===id);
 if(!profile)throw Error('Profile is no longer available.');
 const data=anProfileData(profile),remaining=store.profiles.filter(p=>p!==profile);
 if(remaining.some(p=>p.id===id))throw Error('Duplicate profile ID. No profile was deleted.');
 // Root input vocabulary is private. Shared linked suggestions, common categories
 // and other profiles (even if they use the same category) must be preserved.
 const usedIds=new Set(remaining.flatMap(p=>Object.values(anProfileData(p).smartColumns||{}).flatMap(cols=>cols.map(c=>c.id))));
 for(const rootId of new Set(Object.values(data.smartRoots||{}))){
  if(!usedIds.has(rootId)&&store.sharedWords?.fields)delete store.sharedWords.fields['root:'+rootId];
 }
 // Existing Analytics is backed by a separate legacy record store. Removing
 // only its profile entry would make the old data reappear at startup.
 if(id==='legacy')db.analyticsV1=anNewProfileData();
 store.profiles=remaining;
 if(!remaining.some(p=>p.id===store.activeId))store.activeId=remaining[0]?.id||null;
 return profile;
}
function anUnique(items){const seen=new Set();return items.filter(x=>{const n=anNorm(x);if(!n||seen.has(n))return false;seen.add(n);return true;});}
function anRecord(a,level,day,symbol,scope){
 return a.records.find(r=>r.level===level&&r.date===anAnchor(level,day)&&anNorm(r.asset)===anNorm(symbol)&&anNorm(r.scope)===(level==='Daily'?anNorm(scope):'full day'));
}
// Dynamic observation cells: user-defined fields containing one or more remembered tokens.
function anTokens(values){
 return anUnique((Array.isArray(values)?values:values===undefined||values===null?[]:[values]).map(anClean));
}
// Dynamic columns: stable IDs, scoped by profile data, category and observation period.
function anColumnScope(categoryId,level){return JSON.stringify([categoryId,level]);}
function anColumns(a,categoryId,level){return a.smartColumns?.[anColumnScope(categoryId,level)]||[];}
// Root Architecture v1. The role is stored separately from visual column order.
// Existing observations will never acquire a guessed root or invented branch relationships.
function anRootColumn(a,categoryId,level){
 const id=a.smartRoots?.[anColumnScope(categoryId,level)];
 return anColumns(a,categoryId,level).find(c=>c.id===id)||null;
}
function anIsRootColumn(a,id){return Object.values(a.smartRoots||{}).includes(id);}
function anRootScopeRows(a,level,asset){
 return a.records.filter(r=>r.level===level&&anNorm(r.asset)===anNorm(asset)&&anNorm(r.scope)==='full day').flatMap(r=>r.values||[]);
}
function anRootMissing(a,level,asset,id){
 return anRootScopeRows(a,level,asset).filter(item=>anTokens(item.columns?.[id]).length!==1).length;
}
function anRootMigrationNeeded(store){
 const seen=new Set();
 for(const profile of store.profiles){
  const a=anProfileData(profile);
  if(a.rootArchitectureVersion!==1||!a.smartRoots||typeof a.smartRoots!=='object'||Array.isArray(a.smartRoots))return true;
  for(const [scope,id] of Object.entries(a.smartRoots)){const c=(a.smartColumns?.[scope]||[]).find(c=>c.id===id);if(!c||c.mode!=='single'||c.hidden)return true;}
  for(const r of a.records)for(const item of r.values||[]){
   if(typeof item.treeId!=='string'||!item.treeId||seen.has(item.treeId))return true;
   seen.add(item.treeId);
  }
 }
 return false;
}
function anInitRootArchitecture(store){
 let changedData=false;const seen=new Set();
 for(const profile of store.profiles){
  const a=anProfileData(profile);
  if(a.rootArchitectureVersion!==undefined&&a.rootArchitectureVersion!==1)throw Error('Unsupported Root architecture. Existing records were not changed.');
  if(a.smartRoots===undefined){a.smartRoots={};changedData=true;}
  if(!a.smartRoots||typeof a.smartRoots!=='object'||Array.isArray(a.smartRoots))throw Error('Invalid Root settings. Existing records were not changed.');
  for(const [scope,id] of Object.entries(a.smartRoots)){
   const column=(a.smartColumns?.[scope]||[]).find(c=>c.id===id);
   if(!column||column.mode!=='single'||column.hidden)throw Error('Invalid Root column settings. Existing records were not changed.');
  }
  for(const record of a.records)for(const item of record.values||[]){
   if(typeof item.treeId!=='string'||!item.treeId||seen.has(item.treeId)){do{item.treeId=uid();}while(seen.has(item.treeId));changedData=true;}
   seen.add(item.treeId);
  }
  if(a.rootArchitectureVersion!==1){a.rootArchitectureVersion=1;changedData=true;}
 }
 return changedData;
}
function anSetRootColumn(a,categoryId,level,id){
 const cols=anColumns(a,categoryId,level),column=cols.find(c=>c.id===id);
 if(!column)throw Error('Choose an existing column as Root.');
 if(anRootColumn(a,categoryId,level)?.id===id)return column;
 const conflicts=a.records.flatMap(r=>r.values||[]).filter(item=>anTokens(item.columns?.[id]).length>1).length;
 if(conflicts)throw Error('Cannot set Root: '+conflicts+' saved row(s) contain multiple values in this column. Choose another column or reduce those cells to one value.');
 // No data is removed. Missing root cells are shown as incomplete until explicitly filled.
 column.mode='single';column.hidden=false;
 (a.smartRoots??={})[anColumnScope(categoryId,level)]=id;
 return column;
}
// Calendar Binding is independent of Root and of visual column order.
// Only Daily observations need date binding; Weekly/Monthly keep canonical period anchors.
function anCalendarBinding(a,categoryId,level){
 if(level!=='Daily')return null;
 const b=a.smartCalendarBindings?.[anColumnScope(categoryId,level)];
 if(!b)return null;
 const c=anColumns(a,categoryId,level).find(c=>c.id===b.columnId);
 if(!c||!['weekday','date'].includes(b.mode)||c.mode!=='single'||c.hidden)throw Error('Invalid Calendar Binding settings. Existing data was not changed.');
 return b;
}
function anIsCalendarColumn(a,id){return Object.values(a.smartCalendarBindings||{}).some(b=>b.columnId===id);}
function anSetCalendarBinding(a,categoryId,level,columnId,mode){
 if(level!=='Daily')throw Error('Calendar Binding is for Daily observations.');
 const scope=anColumnScope(categoryId,level);
 if(mode==='none'){if(a.smartCalendarBindings)delete a.smartCalendarBindings[scope];return null;}
 if(!['weekday','date'].includes(mode))throw Error('Choose Weekday or Date.');
 const c=anColumns(a,categoryId,level).find(c=>c.id===columnId);
 if(!c)throw Error('Choose a column for Calendar Binding.');
 if(a.records.some(r=>(r.values||[]).some(v=>anTokens(v.columns?.[columnId]).length>1)))throw Error('This column has multiple values in saved rows. Reduce them to one or choose another column.');
 c.mode='single';c.hidden=false;
 return (a.smartCalendarBindings??={})[scope]={columnId,mode};
}
function anCalendarToken(mode,value){
 const text=anClean(value);
 if(mode==='date')return anValidDate(text)?text:null;
 const names=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
 const ge=['ორშაბათი','სამშაბათი','ოთხშაბათი','ხუთშაბათი','პარასკევი','შაბათი','კვირა'];
 const n=anNorm(text).replace(/\.$/,'');
 const i=names.findIndex((v,i)=>[v.toLowerCase(),v.slice(0,3).toLowerCase(),ge[i]].includes(n));
 return i<0?null:names[i];
}
function anBoundDate(binding,anchor,cells){
 if(!binding)return null;
 const values=anTokens(cells?.[binding.columnId]);
 if(values.length!==1)return null;
 const token=anCalendarToken(binding.mode,values[0]);
 if(!token)return null;
 if(binding.mode==='date')return token;
 if(!anValidDate(anchor))return null;
 const offset=(anDayNames.indexOf(token)+6)%7,result=plus(monday(anchor),offset);
 return anValidDate(result)?result:null;
}
function anCalendarRowLocation(a,level,asset,day,rowId,treeId){
 const r=anRecord(a,level,day,asset,'Full Day');
 const item=r?.values.find(v=>treeId?v.treeId===treeId:v.keyId===rowId);
 return item?{r,item}:null;
}
// Move the full observation, including treeId and any future branch metadata. Never merge rows.
function anPlaceCalendarRow(a,source,targetDay,item){
 if(!anValidDate(targetDay))throw Error('Invalid observation date.');
 const r=source.r;
 if(r.date===targetDay){const i=r.values.indexOf(source.item);r.values[i]=item;return item;}
 let target=anRecord(a,r.level,targetDay,r.asset,'Full Day');
 if(!target){target={id:uid(),level:r.level,date:targetDay,asset:r.asset,scope:'Full Day',values:[]};a.records.push(target);}
 // Historic keyIds may repeat on different dates. treeId is the stable identity.
 if(target.values.some(v=>v.keyId===item.keyId))item={...item,keyId:uid()};
 target.values.push(item);r.values=r.values.filter(v=>v!==source.item);
 if(!r.values.length)a.records=a.records.filter(v=>v!==r);
 return item;
}
// A manually selected observation date is the source of truth. Keep any Calendar Binding in sync.
function anCalendarCellsForDate(binding,cells,targetDay){
 if(!anValidDate(targetDay))throw Error('Invalid observation date.');
 return binding?{...cells,[binding.columnId]:[binding.mode==='weekday'?anDayNames[date(targetDay).getUTCDay()]:targetDay]}:{...cells};
}
function anSetObservationDate(a,categoryId,level,asset,sourceDay,rowId,treeId,targetDay){
 if(level!=='Daily')throw Error('Only Daily rows have independent day dates.');
 if(!anValidDate(targetDay))throw Error('Choose a valid date.');
 const source=anCalendarRowLocation(a,level,asset,sourceDay,rowId,treeId);
 if(!source)throw Error('Observation is no longer available.');
 const binding=anCalendarBinding(a,categoryId,level);
 const item={...source.item,columns:anCalendarCellsForDate(binding,source.item.columns,targetDay)};
 const moved=anPlaceCalendarRow(a,source,targetDay,item);
 return {id:moved.keyId,treeId:moved.treeId,date:targetDay,...anColumnTokens(moved.columns)};
}
function anRepairCalendarRow(a,categoryId,level,asset,day,rowId,treeId,expected){
 const b=anCalendarBinding(a,categoryId,level),source=anCalendarRowLocation(a,level,asset,day,rowId,treeId);
 if(!source||!b)throw Error('Observation or binding is no longer available.');
 const target=anBoundDate(b,day,source.item.columns);
 if(!target||target!==expected)throw Error('Calendar value changed. Review the date again.');
 return anPlaceCalendarRow(a,source,target,source.item);
}
function anCanRemoveColumn(a,categoryId,level,id){
 if(anIsCalendarColumn(a,id))return false;
 if(!anIsRootColumn(a,id))return true;
 // Only an unused, sole Root can be removed outright; otherwise choose a replacement first.
 return anColumns(a,categoryId,level).length===1&&!a.records.some(r=>(r.values||[]).some(item=>anTokens(item.columns?.[id]).length))&&!Object.values(a.smartDrafts||{}).some(d=>anTokens(d[id]).length);
}
function anSetColumnHidden(a,column,hidden){
 if(!column)throw Error('Column not found.');
 if(hidden&&anIsRootColumn(a,column.id))throw Error('Root must stay visible. Choose a different Root first.');
 if(hidden&&anIsCalendarColumn(a,column.id))throw Error('Remove Calendar Binding before hiding this column.');
 column.hidden=!!hidden;
}
// The presentation order is independent of stable column IDs and stored values.
function anColumnOrder(a,categoryId,level){
 const all=anColumns(a,categoryId,level).map(c=>c.id);
 const saved=a.smartColumnOrder?.[anColumnScope(categoryId,level)]||[];
 return [...new Set([...saved.filter(f=>all.includes(f)),...all])];
}
function anMoveColumn(a,categoryId,level,from,to,after){
 const order=anColumnOrder(a,categoryId,level);if(from===to||!order.includes(from)||!order.includes(to))return;
 order.splice(order.indexOf(from),1);order.splice(order.indexOf(to)+(after?1:0),0,from);
 (a.smartColumnOrder??={})[anColumnScope(categoryId,level)]=order;
}
function anRemoveColumn(a,categoryId,level,id){
 const scope=anColumnScope(categoryId,level);
 if(!anColumns(a,categoryId,level).some(c=>c.id===id))throw Error('Column is no longer available.');
 if(!anCanRemoveColumn(a,categoryId,level,id))throw Error('Remove Calendar Binding or choose a different Root before deleting this column.');
 if(a.smartRoots?.[scope]===id)delete a.smartRoots[scope];
 a.smartColumns[scope]=a.smartColumns[scope].filter(c=>c.id!==id);
 if(a.smartColumnOrder?.[scope])a.smartColumnOrder[scope]=a.smartColumnOrder[scope].filter(f=>f!==id);
 for(const r of a.records)for(const item of r.values||[])if(item.columns)delete item.columns[id];
 for(const r of a.records)r.values=r.values.filter(item=>!item.dynamic||Object.keys(anColumnTokens(item.columns)).length);
 a.records=a.records.filter(r=>r.values.length);
 for(const k of a.keys)if(k.columnOptions)delete k.columnOptions[id];
 for(const draft of Object.values(a.smartDrafts||{}))delete draft[id];
}
function anAddColumn(a,categoryId,level,name,mode='multiple'){
 name=anClean(name);const columns=anColumns(a,categoryId,level);
 if(!name||name.length>100||columns.some(c=>anNorm(c.name)===anNorm(name)))throw Error('Enter a unique column name (1–100 characters).');
 if(!['single','multiple'].includes(mode))throw Error('Choose a value type.');
 const scope=anColumnScope(categoryId,level);
 (a.smartColumns??={})[scope]??=[];
 const firstRoot=a.dynamicColumnsVersion===1&&columns.length===0;
 const c={id:'c_'+uid(),name,mode:firstRoot?'single':mode,hidden:false};a.smartColumns[scope].push(c);
 if(firstRoot)(a.smartRoots??={})[scope]=c.id;
 return c;
}
function anSetColumnMode(a,column,mode){
 if(!column||!['single','multiple'].includes(mode))throw Error('Choose a valid value type.');
 if(mode!=='single'&&anIsRootColumn(a,column.id))throw Error('Root accepts exactly one value.');
 if(mode!=='single'&&anIsCalendarColumn(a,column.id))throw Error('Calendar Binding accepts exactly one value.');
 if(mode==='single'&&a.records.some(r=>r.values.some(v=>anTokens(v.columns?.[column.id]).length>1)))throw Error('This column contains multiple values. Reduce those cells to one value before switching.');
 column.mode=mode;
}
function anColumnTokens(row){const out={};for(const [k,v] of Object.entries(row||{}))if(k.startsWith('c_')&&Array.isArray(v)&&anTokens(v).length)out[k]=anTokens(v);return out;}
function anColumnFields(a,categoryId,level){return anColumnOrder(a,categoryId,level).map(id=>anColumns(a,categoryId,level).find(c=>c.id===id)).filter(Boolean).map(c=>({...c,name:c.name+(c.hidden?' (hidden)':'')}));}
// Shared vocabulary only: no observation, date, or category is copied.
// Stable-ID buckets preserve local preferences. Root buckets are private; linked buckets share only with other linked buckets.
function anSharedField(a,categoryId,level,field){
 if(['k','v','a'].includes(field))return field;
 const column=anColumns(a,categoryId,level).find(c=>c.id===field);
 return column?(anRootColumn(a,categoryId,level)?.id===column.id?'root:':'linked:')+column.id:null;
}
function anSharedBucket(store,field){
 if(!field)return null;
 const words=store.sharedWords.fields;
 return words[field]??={words:[],forgotten:[]};
}
function anImportWords(store,field,values){
 const b=anSharedBucket(store,field);if(!b)return;
 b.words=anTokens([...b.words,...anTokens(values)]).filter(x=>!b.forgotten.includes(anNorm(x)));
}
function anIsRootWordField(field){return typeof field==='string'&&field.startsWith('root:');}
function anIsLinkedWordField(field){return typeof field==='string'&&(field.startsWith('linked:')||field.startsWith('linked-legacy:'));}
function anGlobalWordSuppression(store,field){return anIsRootWordField(field)?new Set():new Set(anTokens(store.sharedWords.globalForgotten).map(anNorm));}
function anSharedWords(store,field){
 const b=field&&store.sharedWords.fields[field],global=anGlobalWordSuppression(store,field);
 const blocked=new Set(anTokens(b?.forgotten).map(anNorm));
 return b?anTokens(b.words).filter(x=>!blocked.has(anNorm(x))&&!global.has(anNorm(x))):[];
}
function anSharedVocabulary(store,field){
 if(!field)return [];
 const buckets=store.sharedWords.fields,local=buckets[field],global=anGlobalWordSuppression(store,field),blocked=new Set(anTokens(local?.forgotten).map(anNorm)),seen=new Set(),result=[];
 function addWords(bucket,isLocal){
  if(!bucket)return;
  const forgotten=new Set(anTokens(bucket.forgotten).map(anNorm));
  for(const word of anTokens(bucket.words)){
   const key=anNorm(word);
   if(seen.has(key)||global.has(key)||blocked.has(key)||forgotten.has(key))continue;
   seen.add(key);result.push({word,local:isLocal});
  }
 }
 addWords(local,true);
 // Never expose another Root's values or the old role-ambiguous per-name buckets.
 if(anIsLinkedWordField(field))for(const [name,bucket] of Object.entries(buckets))if(name!==field&&anIsLinkedWordField(name))addWords(bucket,false);
 return result;
}
function anChangeSharedWord(store,field,word,forget){
 const b=anSharedBucket(store,field),n=anNorm(word);if(!b||!n)return;
 b.forgotten=b.forgotten.filter(x=>anNorm(x)!==n);
 if(forget){b.forgotten.push(n);b.words=b.words.filter(x=>anNorm(x)!==n);}
 else{
  // Root entries cannot restore or suppress the linked-column catalog.
  if(!anIsRootWordField(field)&&Array.isArray(store.sharedWords.globalForgotten))store.sharedWords.globalForgotten=store.sharedWords.globalForgotten.filter(x=>anNorm(x)!==n);
  b.words=anTokens([...b.words,word]);
 }
}
function anForgetSharedWord(store,field,word){
 const n=anNorm(word);if(!field||!n)return;
 if(anIsRootWordField(field)){anChangeSharedWord(store,field,word,true);return;}
 store.sharedWords.globalForgotten=anUnique([...anTokens(store.sharedWords.globalForgotten).map(anNorm),n]);
}
function anWordDistance(a,b,limit){
 // Adjacent transpositions count as a single typo. Limit work for long strings.
 if(Math.abs(a.length-b.length)>limit||a.length>100||b.length>100)return limit+1;
 let before=null,prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const cur=[i];
  for(let j=1;j<=b.length;j++){
   let d=Math.min(cur[j-1]+1,prev[j]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));
   if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d=Math.min(d,before[j-2]+1);
   cur[j]=d;
  }
  before=prev;prev=cur;
 }
 return prev[b.length];
}
function anVocabularySuggestions(vocabulary,input,current=[]){
 const q=anNorm(input),used=new Set(anTokens(current).map(anNorm)),matches=[];
 for(const entry of vocabulary){
  const key=anNorm(entry.word);if(used.has(key))continue;
  let rank=0;
  if(q&&key!==q){
   if(key.startsWith(q))rank=1;
   else if(key.includes(q))rank=2;
   else{
    // Do not interpret distinct numeric labels/timeframes as spelling errors.
    if(q.length<4||key.length<4||/\d/.test(q+key))continue;
    const limit=Math.min(q.length,key.length)>=7?2:1,distance=anWordDistance(q,key,limit);
    if(distance>limit)continue;rank=2+distance;
   }
  }
  matches.push({...entry,rank});
 }
 return matches.sort((x,y)=>x.rank-y.rank||Number(y.local)-Number(x.local));
}
function anVocabularyInput(vocabulary,input,current=[],action='enter'){
 const typed=anClean(input),norm=anNorm(typed);
 if(!typed||anTokens(current).some(x=>anNorm(x)===norm))return {kind:'none'};
 const matches=anVocabularySuggestions(vocabulary,typed,current),exact=matches.find(x=>x.rank===0);
 if(exact)return {kind:'word',word:exact.word};
 if(matches.length){
  // A unique prefix is a visibly offered completion, accepted only by Enter.
  // Similar spellings/ambiguous prefixes require a deliberate suggestion or + new.
  if(action==='enter'&&matches.length===1&&matches[0].rank===1)return {kind:'word',word:matches[0].word};
  return {kind:'choose',matches};
 }
 return {kind:'word',word:typed};
}
function anImportColumnWords(store,a,categoryId,level,column){
 const field=anSharedField(a,categoryId,level,column.id);
 for(const k of a.keys)anImportWords(store,field,k.columnOptions?.[column.id]);
 for(const r of a.records)for(const item of r.values||[])anImportWords(store,field,item.columns?.[column.id]);
 for(const draft of Object.values(a.smartDrafts||{}))anImportWords(store,field,draft[column.id]);
}
function anMergeVocabularyBucket(store,field,source,extraForgotten=[]){
 const target=anSharedBucket(store,field);
 if(!target)return;
 target.forgotten=anUnique([...anTokens(target.forgotten),...anTokens(source?.forgotten),...anTokens(extraForgotten)].map(anNorm));
 anImportWords(store,field,source?.words);
}
function anMigrateRootVocabulary(store){
 const memory=store.sharedWords;if(memory.rootIsolationVersion===1)return false;
 const targets=new Map();
 for(const pr of store.profiles){
  const a=anProfileData(pr);
  for(const [scope,columns] of Object.entries(a.smartColumns||{})){
   let pair;try{pair=JSON.parse(scope);}catch{continue;}
   if(!Array.isArray(pair)||!Array.isArray(columns))continue;
   const [categoryId,level]=pair;
   for(const column of columns){
    const oldKey='column:'+anNorm(column.name),field=anSharedField(a,categoryId,level,column.id);
    if(!field)continue;
    if(!targets.has(oldKey))targets.set(oldKey,[]);
    targets.get(oldKey).push({a,categoryId,level,column,field});
   }
  }
 }
 const priorGlobal=anTokens(memory.globalForgotten).map(anNorm);
 for(const [oldKey,owners] of targets){
  const previous=memory.fields[oldKey];
  for(const target of owners){
   const root=anIsRootWordField(target.field);
   // Same-name buckets in earlier versions could have multiple owners. Only
   // unambiguous old words can be assigned to a specific column; actual cells
   // and explicitly recorded options always provide reliable provenance.
   const remembered=owners.length===1?previous:{forgotten:previous?.forgotten};
   if(remembered||root&&priorGlobal.length)anMergeVocabularyBucket(store,target.field,remembered,root?priorGlobal:[]);
   anImportColumnWords(store,target.a,target.categoryId,target.level,target.column);
  }
  // Multiple ordinary columns previously shared a name. Preserve their
  // unattributed words in the linked-only catalog, never in a Root bucket.
  if(previous&&owners.length>1&&owners.every(x=>anIsLinkedWordField(x.field))){
   anMergeVocabularyBucket(store,'linked-legacy:'+oldKey.slice(7),previous);
  }
 }
 // Keep legacy per-name buckets for recovery, but never read them as active
 // suggestions. This also protects renamed/deleted columns of unknown role.
 memory.rootIsolationVersion=1;
 return true;
}
function anMoveVocabularyRole(store,from,to,intoRoot){
 if(from===to)return;
 const fields=store.sharedWords.fields,prior=fields[from];
 if(prior||intoRoot)anMergeVocabularyBucket(store,to,prior,intoRoot?store.sharedWords.globalForgotten:[]);
 delete fields[from];
}
function anSetRootWithVocabulary(store,a,categoryId,level,id){
 const old=anRootColumn(a,categoryId,level);
 if(old?.id===id)return old;
 // Validate and change the Root before moving memory. The caller commits the
 // profile and vocabulary together; failures roll both back.
 const column=anSetRootColumn(a,categoryId,level,id);
 if(old){
  anMoveVocabularyRole(store,'root:'+old.id,'linked:'+old.id,false);
  anImportColumnWords(store,a,categoryId,level,old);
 }
 anMoveVocabularyRole(store,'linked:'+id,'root:'+id,true);
 // A legacy same-name pool can no longer be attributed only to linked columns.
 // The original legacy bucket remains stored; deactivate its ambiguous copy.
 delete store.sharedWords.fields['linked-legacy:'+anNorm(column.name)];
 anImportColumnWords(store,a,categoryId,level,column);
 return column;
}
function anRenameColumn(store,a,categoryId,level,id,name){
 const cols=anColumns(a,categoryId,level),c=cols.find(x=>x.id===id),n=anClean(name);
 if(!c||!n||n.length>100||cols.some(x=>x.id!==id&&anNorm(x.name)===anNorm(n)))throw Error('Enter a unique column name.');
 const before=anSharedField(a,categoryId,level,id),old=store.sharedWords.fields[before];
 c.name=n;const after=anSharedField(a,categoryId,level,id);
 if(old&&before!==after){const bucket=anSharedBucket(store,after);bucket.forgotten=anTokens([...bucket.forgotten,...old.forgotten]).map(anNorm);anImportWords(store,after,old.words);}
 anImportColumnWords(store,a,categoryId,level,c);
}
function anInitSharedWords(store){
 if(store.sharedWords!==undefined){if(store.sharedWords?.version!==1||!store.sharedWords.fields||typeof store.sharedWords.fields!=='object'||Array.isArray(store.sharedWords.fields))throw Error('Unsupported shared vocabulary. Existing observations were not changed.');return;}
 store.sharedWords={version:1,fields:{}};
 // One-time migration: respect all previously forgotten terms before collecting old vocabulary.
 for(const pr of store.profiles){const a=anProfileData(pr);
  for(const [scope,words] of Object.entries(a.smartForgotten||{})){
   let parts;try{parts=JSON.parse(scope);}catch{continue;}
   if(!Array.isArray(parts))continue;
   const [categoryId,level,field]=parts;
   for(const word of anTokens(words))anChangeSharedWord(store,anSharedField(a,categoryId,level,field),word,true);
  }
 }
 for(const pr of store.profiles){const a=anProfileData(pr);
  for(const k of a.keys){anImportWords(store,'k',k.name);if(k.smartScope){anImportWords(store,'v',k.options);anImportWords(store,'a',k.infoOptions);}}
  for(const r of a.records){if(anNorm(r.scope)!=='full day')continue;
   for(const item of r.values||[]){anImportWords(store,'v',item.value);anImportWords(store,'a',item.additionalInfo);}
  }
  for(const draft of Object.values(a.smartDrafts||{})){anImportWords(store,'k',draft.k);anImportWords(store,'v',draft.v);anImportWords(store,'a',draft.a);}
  for(const [scope,cols] of Object.entries(a.smartColumns||{})){
   let parts;try{parts=JSON.parse(scope);}catch{continue;}
   if(!Array.isArray(parts)||!Array.isArray(cols))continue;
   for(const c of cols)anImportColumnWords(store,a,parts[0],parts[1],c);
  }
 }
}
function anDraftScope(categoryId,level,day){return JSON.stringify([categoryId,level,anAnchor(level,day)]);}
function anMigrateDynamicColumns(store){
 let migrated=false;
 const legacyFields=[['k','Key','single'],['v','Value','multiple'],['a','Additional Info','multiple']];
 for(const pr of store.profiles){
  const a=anProfileData(pr);if(a.dynamicColumnsVersion===1)continue;
  const scopes=new Map();
  const get=(id,level)=>{
   if(!id||!anLevels.includes(level))return null;
   const scope=anColumnScope(id,level);
   if(!scopes.has(scope))scopes.set(scope,{id,level,records:[],drafts:[],keys:[]});
   return scopes.get(scope);
  };
  for(const [scope,cols] of Object.entries(a.smartColumns||{})){
   const [id,level]=JSON.parse(scope);get(id,level);for(const c of cols)c.mode??='multiple';
  }
  for(const r of a.records){const cat=store.assetLibrary.find(x=>anNorm(x.name)===anNorm(r.asset));const scope=get(cat?.id,r.level);if(!scope)throw Error('An old observation has an unknown category or period. Existing records were not saved over.');scope.records.push(r);}
  for(const k of a.keys){const sc=k.smartScope;if(sc)get(sc.categoryId,sc.level)?.keys.push(k);}
  for(const [scope,row] of Object.entries(a.smartDrafts||{})){
   const [id,level,day]=JSON.parse(scope),target=get(id,level);if(!target||!anValidDate(day)||!store.assetLibrary.some(x=>x.id===id))throw Error('An old draft has an unknown category or date. Existing records were not saved over.');target.drafts.push({day,row});
  }
  for(const scope of scopes.values()){
   const {id,level,records,drafts,keys}=scope;
   const scopeId=anColumnScope(id,level),oldOrder=a.smartColumnOrder?.[scopeId]||['k','v','a',...anColumns(a,id,level).map(c=>c.id)];
   const oldItems=records.flatMap(r=>r.values).filter(item=>!item.dynamic);
   const needed={k:oldItems.length||drafts.some(d=>d.row.k)||keys.length,
    v:oldItems.some(v=>anTokens(v.value).length)||drafts.some(d=>anTokens(d.row.v).length)||keys.some(k=>anTokens(k.options).length),
    a:oldItems.some(v=>anTokens(v.additionalInfo).length)||drafts.some(d=>anTokens(d.row.a).length)||keys.some(k=>anTokens(k.infoOptions).length)};
   const map={};
   for(const [f,name,mode] of legacyFields){
    if(!needed[f])continue;
    let label=name,n=2;
    while(anColumns(a,id,level).some(c=>anNorm(c.name)===anNorm(label)))label=name+' '+n++;
    const col=anAddColumn(a,id,level,label,mode);map[f]=col.id;
    const old=store.sharedWords.fields[f],bucket=anSharedBucket(store,anSharedField(a,id,level,col.id));
    if(old){bucket.forgotten=anTokens([...bucket.forgotten,...old.forgotten]).map(anNorm);anImportWords(store,anSharedField(a,id,level,col.id),old.words);}
   }
   const ids=anColumns(a,id,level).map(c=>c.id);
   (a.smartColumnOrder??={})[scopeId]=[...new Set([...oldOrder.map(f=>map[f]||f).filter(f=>ids.includes(f)),...Object.values(map),...ids])];
   const convert=(old,extra)=>{
    const out=anColumnTokens(extra);
    for(const [f,values] of Object.entries(old))if(map[f]&&anTokens(values).length)out[map[f]]=anTokens(values);
    for(const [field,values] of Object.entries(out))anImportWords(store,anSharedField(a,id,level,field),values);
    return out;
   };
   for(const r of records)r.values=r.values.map(item=>item.dynamic?item:({keyId:item.keyId,dynamic:true,columns:convert({k:a.keys.find(k=>k.id===item.keyId)?.name||item.keyId,v:item.value,a:item.additionalInfo},item.columns)}));
   const category=store.assetLibrary.find(c=>c.id===id);
   if(category)for(const {day,row} of drafts){
    const cells=convert({k:row.k,v:row.v,a:row.a},row);
    if(Object.keys(cells).length)anWriteDynamicRow(a,id,level,day,category.name,null,cells,{legacyImport:true});
    delete a.smartDrafts[anDraftScope(id,level,day)];
   }
  }
  a.dynamicColumnsVersion=1;migrated=true;
 }
 return migrated;
}
function anWriteDynamicRow(a,categoryId,level,day,asset,rowId,cells,{legacyImport=false,treeId=null,bindingEdit=false,returnLocation=false}={}){
 const columns=anColumns(a,categoryId,level),rootColumn=anRootColumn(a,categoryId,level),binding=legacyImport?null:anCalendarBinding(a,categoryId,level),values={};
 const source=rowId?anCalendarRowLocation(a,level,asset,day,rowId,treeId):null,previous=source?.item;
 if(rowId&&!previous)throw Error('Observation is no longer available.');
 if(!legacyImport&&!previous&&!rootColumn)throw Error('Choose a Root column before adding a row.');
 for(const col of columns){
  const tokens=anTokens(cells[col.id]);if((col.mode==='single'||col.id===rootColumn?.id)&&tokens.length>1)throw Error('Only one value is allowed in '+col.name+'.');
  if(tokens.length)values[col.id]=tokens;
 }
 if(!legacyImport&&rootColumn&&anTokens(values[rootColumn.id]).length!==1)throw Error('Enter one value in '+rootColumn.name+' (Root). To remove a tree, delete its entire row.');
 let targetDay=anAnchor(level,day);
 if(binding&&(!previous||bindingEdit)){
  const token=anCalendarToken(binding.mode,values[binding.columnId]?.[0]);
  if(!token)throw Error(binding.mode==='weekday'?'Choose a valid weekday (Monday – Sunday).':'Enter a valid date (YYYY-MM-DD).');
  values[binding.columnId]=[token];
  targetDay=anBoundDate(binding,day,values);
  if(!targetDay)throw Error('Choose a valid observation date.');
 }else if(binding&&previous){
  // Never let an unrelated edit silently rewrite dates or the bound value.
  if(JSON.stringify(anTokens(values[binding.columnId]))!==JSON.stringify(anTokens(previous.columns?.[binding.columnId])))throw Error('Edit the calendar field directly to change its date.');
 }
 if(!Object.keys(values).length){
  if(source){source.r.values=source.r.values.filter(x=>x!==previous);if(!source.r.values.length)a.records=a.records.filter(x=>x!==source.r);}
  return null;
 }
 let item={...previous,keyId:rowId||uid(),dynamic:true,treeId:previous?.treeId||uid(),columns:values};
 if(source)item=anPlaceCalendarRow(a,source,targetDay,item);
 else{
  let r=anRecord(a,level,targetDay,asset,'Full Day');
  if(!r){r={id:uid(),level,date:targetDay,asset,scope:'Full Day',values:[]};a.records.push(r);}
  r.values.push(item);
 }
 return returnLocation?{id:item.keyId,treeId:item.treeId,date:targetDay,...anColumnTokens(item.columns)}:item.keyId;
}
function anGet(r,k){return r?.item?.columns?.[k.id];}
function anHas(r,k){return anTokens(anGet(r,k)).length>0;}
function anStats(rows,k){
 const vals=rows.filter(r=>anHas(r,k)).map(r=>anGet(r,k)),n=vals.length;
 if(k.type==='Number'){const numbers=vals.filter(v=>typeof v==='number'&&Number.isFinite(v));let min=null,max=null,sum=0;for(const v of numbers){min=min===null?v:Math.min(min,v);max=max===null?v:Math.max(max,v);sum+=v;}return {n:numbers.length,mean:numbers.length?sum/numbers.length:null,min,max};}
 if(k.type==='Text')return {n,text:vals};
 const counts=new Map();
 for(const v of vals)for(const item of anUnique(Array.isArray(v)?v:[v])){const norm=anNorm(item),old=counts.get(norm);counts.set(norm,{label:old?.label||item,count:(old?.count||0)+1});}
 return {n,items:[...counts.values()].sort((x,y)=>y.count-x.count||x.label.localeCompare(y.label))};
}
function anGroup(r,group){
 if(group==='Calendar week')return monday(r.date);
 if(group==='ISO week')return anCalendarInfo(r.date).isoWeekKey;
 if(group==='Weekday occurrence'){const x=anCalendarInfo(r.date);return x.weekday+' #'+x.weekdayOccurrence;}
 if(group==='Quarter')return r.date.slice(0,4)+'-Q'+anCalendarInfo(r.date).quarter;
 if(group==='Calendar month')return r.date.slice(0,7);
 if(group==='Weekday')return anDayNames[date(r.date).getUTCDay()];
 if(group==='Week of month')return 'Week '+Math.ceil(Number(r.date.slice(8,10))/7);
 if(group==='Month')return anMonths[Number(r.date.slice(5,7))-1];
 return r.date.slice(0,4);
}
function anGroupNames(g){
 return g==='Weekday'?['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']:g==='Week of month'?['Week 1','Week 2','Week 3','Week 4','Week 5']:g==='Month'?anMonths:null;
}
// Individual analytics: read-only aggregation of exactly one observation schema.
function anStatsRange(range,now){
 if(range==='This Week')return [monday(now),plus(monday(now),6)];
 if(range==='This Month')return [now.slice(0,7)+'-01',anEnd('Monthly',now)];
 if(range==='This Year')return [now.slice(0,4)+'-01-01',now.slice(0,4)+'-12-31'];
 return ['',''];
}
function anStatsRows(data,{asset,level,weekday='All days',from='',to=''}){
 if((from&&!anValidDate(from))||(to&&!anValidDate(to))||(from&&to&&from>to))return [];
 return data.records.filter(r=>r.level===level&&anNorm(r.asset)===anNorm(asset)&&anNorm(r.scope)==='full day'&&anValidDate(r.date)&&(r.level!=='Daily'||weekday==='All days'||anGroup(r,'Weekday')===weekday)&&(!from||anEnd(r.level,r.date)>=from)&&(!to||r.date<=to)).flatMap(r=>r.values.map(item=>({...r,item})));
}
// Comparison builder v1. Definitions contain field IDs; results are always derived from saved rows.
const anComparisonRanges=['All Time','This Week','This Month','This Year'];
const anComparisonCharts=[{label:'Automatic',value:'auto'},{label:'Stacked bar',value:'stacked'},{label:'Heatmap',value:'heatmap'},{label:'Grouped bar',value:'grouped'}];
const anOverviewTemplates=[
 {label:'Distribution donut',value:'donut',summary:true},
 {label:'Time Behavior',value:'time-behavior',behavior:true},
 {label:'Statistics card',value:'statistics-card',summary:true}
];
function anRootChartTemplates(type,level){
 const templates=anOverviewTemplates;
 if(type==='root-linked')return [...anComparisonCharts,...templates];
 if(type==='root-conditional')return [...anComparisonCharts,{label:'Relationship',value:'relationship'},...templates];
 return anComparisonCharts;
}
// Legacy monthly charts plotted chronological calendar months, which is now
// Yearly. Preserve their aggregation rather than silently changing it.
const anBehaviorPeriods=[{value:'weekly',label:'Weekly',calendar:'Weekday',hint:'Day of week'},{value:'monthly',label:'Monthly',calendar:'Week of month',hint:'Days 1–7, 8–14, 15–21, 22–28, 29–31'},{value:'yearly',label:'Yearly',calendar:'Calendar month',hint:'Calendar months, separated by year'}];
function anBehaviorOptions(level){return anBehaviorPeriods.filter(t=>t.value==='yearly'||t.value==='monthly'&&level!=='Monthly'||t.value==='weekly'&&level==='Daily');}
function anNormalizeBehavior(c){
 if(!['time-behavior','weekly-behavior','monthly-behavior'].includes(c.chart))return c;
 const options=anBehaviorOptions(c.level),requested=c.chart==='weekly-behavior'?'weekly':c.chart==='monthly-behavior'?'yearly':c.behaviorPeriod;
 return {...c,chart:'time-behavior',behaviorPeriod:options.some(t=>t.value===requested)?requested:options[0].value};
}
function anMigrateBehaviorDefinitions(store){
 let changedDefinitions=false;
 for(const profile of store.profiles){
  const list=anProfileData(profile)?.smartAnalyses;if(!Array.isArray(list))continue;
  for(const config of list){
   if(!config||!anIsRootLinked(config)||anRootAnalysisType(config)==='root-sequence'||!anLevels.includes(config.level))continue;
   const next=anNormalizeBehavior(config);
   if(next.chart!==config.chart||next.behaviorPeriod!==config.behaviorPeriod){config.chart=next.chart;config.behaviorPeriod=next.behaviorPeriod;changedDefinitions=true;}
  }
 }
 return changedDefinitions;
}
function anRootTemplate(chart,level='Daily',period){
 const c=anNormalizeBehavior({chart,level,behaviorPeriod:period}),template=anOverviewTemplates.find(t=>t.value===c.chart);
 if(!template?.behavior)return template;
 const detail=anBehaviorPeriods.find(t=>t.value===c.behaviorPeriod);
 return {...template,period:detail.value,calendar:detail.calendar,hint:detail.hint};
}
function anBehaviorYears(rows,range,now){
 const years=new Set(rows.map(r=>r.date.slice(0,4)));
 if(range!=='All Time'){const [from,to]=anStatsRange(range,now);if(from)years.add(from.slice(0,4));if(to)years.add(to.slice(0,4));}
 return [...years].sort().flatMap(y=>Array.from({length:12},(_,i)=>y+'-'+String(i+1).padStart(2,'0')));
}
function anSortCalendarBuckets(buckets,calendar){
 const names=anGroupNames(calendar);
 if(names){const order=new Map(names.map((name,i)=>[name,i]));buckets.sort((a,b)=>(order.get(a.label)??Infinity)-(order.get(b.label)??Infinity)||a.label.localeCompare(b.label));}
 else if(calendar==='Calendar month')buckets.sort((a,b)=>a.label.localeCompare(b.label));
 return buckets;
}
function anCalendarBucketLabel(label,calendar){
 if(calendar==='Weekday')return label.slice(0,3);
 if(calendar==='Calendar month'&&/^\d{4}-\d{2}$/.test(label))return anMonths[Number(label.slice(5))-1]+' '+label.slice(0,4);
 return label;
}
function anComparisonFields(a,categoryId,level,group=false){
 const fields=anColumnFields(a,categoryId,level).map(c=>({value:c.id,label:c.name,name:anColumns(a,categoryId,level).find(x=>x.id===c.id).name}));
 if(group){
  const calendar=[{value:'calendar:month',label:'Calendar month (date)',name:'Calendar month',calendar:'Calendar month'},{value:'calendar:year',label:'Calendar year (date)',name:'Year',calendar:'Year'},{value:'calendar:date',label:'Record date (period start)',name:'Record date',calendar:'Record date'}];
  if(level!=='Monthly')calendar.unshift({value:'calendar:week',label:'ISO week (date)',name:'ISO week',calendar:'ISO week'});
  if(level==='Daily')calendar.unshift({value:'calendar:weekday',label:'Weekday (date)',name:'Weekday',calendar:'Weekday'});
  return [{value:'all:rows',label:'None · distribution',name:'All matching rows',all:true},...calendar,...fields];
 }
 return fields;
}
// Search only observations within the selected profile, category, period and date range.
// Values and conditions are row-level memberships; no cross-row matching.
function anExplorerFilterFields(a,categoryId,level){
 const rootId=anRootColumn(a,categoryId,level)?.id;
 const fields=anComparisonFields(a,categoryId,level,true).filter(f=>!f.all);
 return fields.map(f=>({...f,root:f.value===rootId,analyzable:!f.calendar})).sort((x,y)=>Number(y.root)-Number(x.root)||Number(!!x.calendar)-Number(!!y.calendar));
}
function anExplorerTokens(row,field){
 return field.calendar?[field.calendar==='Record date'?row.date:anGroup(row,field.calendar)]:anTokens(row.item.columns?.[field.value]);
}
function anExplorerConditions(a,categoryId,level,filters){
 if(filters===undefined)return [];
 if(!Array.isArray(filters))throw Error('Invalid analysis filters.');
 const fields=anExplorerFilterFields(a,categoryId,level),seen=new Set(),out=[];
 for(const f of filters){
  const field=fields.find(x=>x.value===f?.field),value=typeof f?.value==='string'?anClean(f.value):'';
  if(!field)throw Error('A filter references a missing column.');
  if(!value)throw Error('A filter value is missing.');
  const key=JSON.stringify([field.value,anNorm(value)]);
  if(!seen.has(key)){seen.add(key);out.push({field:field.value,value,label:field.calendar?field.label:field.name});}
 }
 return out;
}
function anExplorerMatching(rows,fields,conditions){
 const byId=new Map(fields.map(f=>[f.value,f])),tests=conditions.map(c=>({field:byId.get(c.field),value:anNorm(c.value)}));
 if(tests.some(t=>!t.field))throw Error('A filter references a missing column.');
 return rows.filter(row=>tests.every(test=>anExplorerTokens(row,test.field).some(v=>anNorm(v)===test.value)));
}
function anExplorerIndex(rows,fields){
 return fields.map(field=>{
  const counts=new Map();
  for(const row of rows)for(const value of anExplorerTokens(row,field)){
   const key=anNorm(value),old=counts.get(key);if(old)old.count++;else counts.set(key,{value,count:1});
  }
  return {field,values:[...counts.values()].sort((x,y)=>y.count-x.count||x.value.localeCompare(y.value,undefined,{numeric:true}))};
 });
}
function anExplorerSuggestions(index,query,conditions=[]){
 const words=anNorm(query).split(' ').filter(Boolean),selected=new Set(conditions.map(c=>JSON.stringify([c.field,anNorm(c.value)])));
 const matches=s=>words.every(w=>anNorm(s).includes(w)),fields=[],values=[];
 for(const item of index){
  const f=item.field,searchName=f.name+(f.root?' root':'')+(f.calendar?' calendar date':'');
  if(f.analyzable&&matches(searchName))fields.push({kind:'analyze',field:f.value,label:f.name,root:f.root});
  for(const v of item.values){
   if(selected.has(JSON.stringify([f.value,anNorm(v.value)]))||!matches(searchName+' '+v.value))continue;
   values.push({kind:'filter',field:f.value,label:f.calendar?f.label:f.name,value:v.value,count:v.count,root:f.root});
  }
 }
 // Root is prominent but ordinary column values remain searchable.
 return {fields,values};
}

function anComparisonDefinition(a,categoryId,c){
 if(c.version!==1||c.type!=='comparison'||c.categoryId!==categoryId||!anLevels.includes(c.level))throw Error('Unsupported analysis definition.');
 const group=anComparisonFields(a,categoryId,c.level,true).find(f=>f.value===c.group),measure=anComparisonFields(a,categoryId,c.level).find(f=>f.value===c.measure);
 if(!group||!measure)throw Error('A referenced column is missing. Choose existing columns.');
 if(c.group===c.measure)throw Error('Choose different fields for Group by and Analyze.');
 if(!['percent','count'].includes(c.metric)||!anComparisonCharts.some(x=>x.value===c.chart)||!anComparisonRanges.includes(c.range))throw Error('Choose a valid calculation, chart and date range.');
 const filters=anExplorerConditions(a,categoryId,c.level,c.filters);
 return {group,measure,filters,title:group.all?measure.name+' distribution':measure.name+' by '+group.name};
}
function anSaveComparison(a,categoryId,config,existingId=null){
 const c={version:1,type:'comparison',categoryId,level:config.level,group:config.group,measure:config.measure,metric:config.metric,chart:config.chart,range:config.range,filters:anExplorerConditions(a,categoryId,config.level,config.filters).map(({field,value})=>({field,value})),id:existingId||uid()};
 anComparisonDefinition(a,categoryId,c);
 const list=a.smartAnalyses??=[];
 if(existingId){const index=list.findIndex(x=>x.id===existingId&&x.categoryId===categoryId&&x.level===c.level);if(index<0)throw Error('Analysis not found.');list[index]=c;}
 else list.push(c);
 return c;
}
function anRemoveComparison(a,categoryId,id){
 const list=a.smartAnalyses||[],index=list.findIndex(c=>c.id===id&&c.categoryId===categoryId);
 if(index<0)throw Error('Analysis not found.');
 list.splice(index,1);
}
// Data Period uses unique dates of populated observations, not the selected range.
function anDataPeriod(dates){
 const days=[...new Set(dates.filter(anValidDate))].sort();
 if(!days.length)return null;
 const first=days[0],last=days.at(-1),start=date(first),end=date(last);
 let months=(end.getUTCFullYear()-start.getUTCFullYear())*12+end.getUTCMonth()-start.getUTCMonth();
 function anniversary(n){const d=new Date(start);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);const limit=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(start.getUTCDate(),limit));return d;}
 if(anniversary(months)>end)months--;
 const remaining=Math.round((end-anniversary(months))/86400000),parts=[];
 for(const [n,label] of [[Math.floor(months/12),'year'],[months%12,'month'],[remaining,'day']])if(n)parts.push(n+' '+label+(n===1?'':'s'));
 return {first,last,duration:parts.join(', ')||'0 days',count:days.length};
}
function anRenderDataPeriod(parent,dates=[]){
 const period=anDataPeriod(dates),box=$('div','rv-data-period');
 const format=s=>date(s).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
 add(box,txt('Data Period','rv-data-period-label'),$('strong','rv-data-period-range',period?format(period.first)+' — '+format(period.last):'No data'));
 if(period)box.append(txt(period.duration+' · '+period.count+' recorded day'+(period.count===1?'':'s'),'rv-data-period-detail'));
 parent.append(box);
}
function anComputeComparison(a,categoryId,asset,c,now=today()){
 const definition=anComparisonDefinition(a,categoryId,c),[from,to]=anStatsRange(c.range,now);
 const sourceRows=anStatsRows(a,{asset,level:c.level,from,to});
 const rows=definition.filters.length?anExplorerMatching(sourceRows,anExplorerFilterFields(a,categoryId,c.level),definition.filters):sourceRows;
 const buckets=new Map(),series=new Map(),dataDates=new Set();let eligible=0,missingGroup=0,missingMeasure=0,multiMeasure=false,multiGroup=false;
 for(const row of rows){
  const groups=definition.group.all?['All matching rows']:anExplorerTokens(row,definition.group);
  const values=anTokens(row.item.columns?.[c.measure]);
  if(!groups.length){missingGroup++;continue;}
  if(groups.length>1)multiGroup=true;
  if(!values.length)missingMeasure++;
  else {eligible++;dataDates.add(row.date);if(values.length>1)multiMeasure=true;}
  for(const g of groups){
   const key=anNorm(g);
   if(!buckets.has(key))buckets.set(key,{key,label:g,total:0,n:0,counts:new Map()});
   const b=buckets.get(key);b.total++;
   if(!values.length)continue;
   b.n++;
   for(const value of values){const v=anNorm(value);if(!series.has(v))series.set(v,{key:v,label:value});b.counts.set(v,(b.counts.get(v)||0)+1);}
  }
 }
 let groups=[...buckets.values()];
 const weekday=definition.group.calendar==='Weekday'?anGroupNames('Weekday'):null;
 groups.sort((x,y)=>weekday?weekday.indexOf(x.label)-weekday.indexOf(y.label):x.label.localeCompare(y.label,undefined,{numeric:true}));
 const values=[...series.values()].sort((x,y)=>x.label.localeCompare(y.label,undefined,{numeric:true}));
 const canStack=!multiMeasure&&values.length<=12;
 const effective=definition.group.all&&(c.chart==='auto'||c.chart==='grouped')?'distribution':c.chart==='auto'?(canStack?'stacked':'heatmap'):c.chart==='stacked'&&!canStack?'heatmap':c.chart;
 return {...definition,colors:anSeriesColors(a,asset,c.level,[c.measure]),dataDates:[...dataDates],sourceRows:sourceRows.length,rows:rows.length,groups,series:values,eligible,missingGroup,missingMeasure,multiMeasure,multiGroup,canStack,effective,metric:c.metric,range:c.range};
}
// Root-linked analysis: each selected field is measured independently on the same dated observations.
function anRootLinkedFields(a,categoryId,level){
 const root=anRootColumn(a,categoryId,level);
 return {root,branches:anComparisonFields(a,categoryId,level).filter(f=>f.value!==root?.id)};
}
function anRootLinkedScope(a,categoryId,asset,c,now=today()){
 const {root,branches}=anRootLinkedFields(a,categoryId,c.level),[from,to]=anStatsRange(c.range,now);
 const sourceRows=anStatsRows(a,{asset,level:c.level,from,to});
 const valid=root?sourceRows.filter(r=>anTokens(r.item.columns?.[root.id]).length===1):[];
 const roots=root?anExplorerIndex(valid,[{value:root.id}])[0].values:[];
 const weekdays=anGroupNames('Weekday');
 if(roots.length&&roots.every(v=>weekdays.some(w=>anNorm(w)===anNorm(v.value))))roots.sort((x,y)=>weekdays.findIndex(w=>anNorm(w)===anNorm(x.value))-weekdays.findIndex(w=>anNorm(w)===anNorm(y.value)));
 else roots.sort((x,y)=>x.value.localeCompare(y.value,undefined,{numeric:true}));
 const selected=c.rootMode==='all'?valid:c.rootMode==='one'?valid.filter(r=>anNorm(anTokens(r.item.columns?.[root?.id])[0])===anNorm(c.rootValue)):[];
 return {root,branches,sourceRows,valid,roots,selected,excluded:sourceRows.length-valid.length};
}
function anRootLinkedFilters(a,categoryId,level,filters){
 const {root,branches}=anRootLinkedFields(a,categoryId,level);
 const checked=anExplorerConditions(a,categoryId,level,filters);
 if(!root||checked.some(f=>!branches.some(b=>b.value===f.field)))throw Error('Filters must reference a linked column, not Root or a calendar field.');
 return checked;
}
// Only actively supported modes are exposed. Keep legacy Sequence definitions
// and their calculation compatible; do not delete or migrate user data.
const anRootAnalysisModes=[{type:'root-linked',label:'Independent'},{type:'root-conditional',label:'Conditional'}];
function anIsRootLinked(c){return ['root-combination','root-sequence'].includes(c.type)||anRootAnalysisModes.some(m=>m.type===c.type);}
function anIsVisibleAnalysis(c){return c?.type!=='root-sequence';}
function anRootAnalysisType(c){return c.type==='root-combination'?'root-linked':c.type;}
function anRootAnalysisLabel(c){return anRootAnalysisType(c)==='root-sequence'?'Sequence':anRootAnalysisModes.find(m=>m.type===anRootAnalysisType(c))?.label||'Independent';}
function anSequenceRelations(level){
 const unit=level==='Daily'?'days':level==='Weekly'?'weeks':'months';
 return [{value:'same',label:'Same row'},{value:'before',label:unit[0].toUpperCase()+unit.slice(1)+' before target'},...(level==='Daily'?[{value:'weekday',label:'Earlier weekday in same week'}]:[])];
}
function anSequenceRelationLabel(condition,level){
 if(condition.relation==='same')return 'Same row';
 if(condition.relation==='weekday')return condition.weekday+' · same week';
 const unit=level==='Daily'?'day':level==='Weekly'?'week':'month';
 return condition.offset+' '+unit+(condition.offset===1?'':'s')+' before';
}
function anSequenceConditions(a,categoryId,level,conditions){
 if(!Array.isArray(conditions)||!conditions.length)throw Error('Add at least one sequence condition.');
 const fields=anComparisonFields(a,categoryId,level),out=[],seen=new Set();
 for(const c of conditions){
  const field=fields.find(f=>f.value===c?.field),value=typeof c?.value==='string'?anClean(c.value):'';
  if(!field||!value)throw Error('Complete each condition: choose a column and a saved value.');
  if(!anSequenceRelations(level).some(r=>r.value===c.relation))throw Error('Choose a valid date relationship.');
  const q={relation:c.relation,field:field.value,value,label:field.name};
  if(c.relation==='before'){
   if(!Number.isInteger(c.offset)||c.offset<1||c.offset>3660)throw Error('Enter a whole-number lookback from 1 to 3660.');
   q.offset=c.offset;
  }else if(c.relation==='weekday'){
   if(!anGroupNames('Weekday').includes(c.weekday))throw Error('Choose an earlier weekday.');
   q.weekday=c.weekday;
  }
  const key=JSON.stringify([q.relation,q.offset,q.weekday,q.field,anNorm(q.value)]);
  if(!seen.has(key)){seen.add(key);out.push(q);}
 }
 if(!out.some(q=>q.relation!=='same'))throw Error('Sequence needs at least one earlier date condition.');
 return out;
}
function anSequenceDate(q,level,targetDate){
 if(q.relation==='same')return targetDate;
 if(q.relation==='weekday'){
  const ix=anGroupNames('Weekday').indexOf(q.weekday);
  if(ix<0)return null;
  const d=plus(monday(targetDate),ix);
  return d<targetDate?d:null; // Never substitute a later day or a different week.
 }
 const d=anCalendarShift(level,targetDate,-q.offset);
 return anValidDate(d)&&d<targetDate?d:null;
}
function anSequenceMatchRows(rows,history,conditions,level){
 const byDate=new Map();
 for(const row of history){if(!byDate.has(row.date))byDate.set(row.date,[]);byDate.get(row.date).push(row);}
 const has=(row,q)=>anTokens(row.item.columns?.[q.field]).some(v=>anNorm(v)===anNorm(q.value));
 let missingHistory=0,notMatched=0,notEarlier=0;
 const matched=[];
 for(const row of rows){
  const historical=new Map();let invalid=false;
  for(const q of conditions){
   if(q.relation==='same')continue;
   const date=anSequenceDate(q,level,row.date);
   if(!date){invalid=true;break;}
   if(!historical.has(date))historical.set(date,[]);
   historical.get(date).push(q);
  }
  if(invalid){notEarlier++;continue;}
  // All conditions for a particular date must match one real observation on
  // that date. Do not join unrelated rows or multiply the target by matches.
  if([...historical.keys()].some(d=>!byDate.has(d))){missingHistory++;continue;}
  if(!conditions.filter(q=>q.relation==='same').every(q=>has(row,q))||[...historical].some(([d,qs])=>!byDate.get(d).some(r=>qs.every(q=>has(r,q))))){notMatched++;continue;}
  matched.push(row);
 }
 return {matched,missingHistory,notMatched,notEarlier};
}
function anCompareIds(value){
 return [...new Set((Array.isArray(value)?value:typeof value==='string'?[value]:[]).filter(v=>typeof v==='string'&&v))];
}
// Definitions saved before rootGrouping existed retain the original per-Root meaning.
function anConditionalGrouping(c){return c.rootGrouping==='combined'?'combined':'grouped';}
function anRootScopeLabel(stats){
 if(stats.rootMode==='one')return stats.rootValue;
 return ['root-conditional','root-sequence'].includes(stats.type)?(stats.rootGrouping==='combined'?'All combined':'By Root'):'All Root values';
}
function anRootLinkedDefinition(a,categoryId,c){
 c=anNormalizeBehavior(c);
 if(c.version!==1||!anIsRootLinked(c)||c.categoryId!==categoryId||!anLevels.includes(c.level))throw Error('Unsupported linked analysis definition.');
 const {root,branches}=anRootLinkedFields(a,categoryId,c.level),type=anRootAnalysisType(c);
 if(!root||root.id!==c.rootId)throw Error('The Root column has changed or is missing. Select the current Root again.');
 if(!['one','all'].includes(c.rootMode)||(c.rootMode==='one'&&!anClean(c.rootValue)))throw Error('Choose a Root value.');
 if(!Array.isArray(c.dimensions)||!c.dimensions.length||new Set(c.dimensions).size!==c.dimensions.length)throw Error('Choose linked columns to analyze.');
 const dimensions=c.dimensions.map(id=>branches.find(b=>b.value===id));
 if(dimensions.some(f=>!f))throw Error('A linked column is missing. Remove it or choose an existing column.');
 if(!['percent','count'].includes(c.metric)||!anRootChartTemplates(type,c.level).some(x=>x.value===c.chart)||!anComparisonRanges.includes(c.range))throw Error('Choose a valid calculation, chart and range.');
 const filters=anRootLinkedFilters(a,categoryId,c.level,c.filters);
 const whenValues=type==='root-conditional'?anRootLinkedFilters(a,categoryId,c.level,c.whenValues||[]):[];
 const rootValue=c.rootMode==='one'?anClean(c.rootValue):'';
 let title=dimensions.length===1?(rootValue?rootValue+' — '+dimensions[0].name:dimensions[0].name+' by '+root.name):(rootValue||root.name)+' — Linked analysis';
 const template=['root-linked','root-conditional'].includes(type)?anRootTemplate(c.chart,c.level,c.behaviorPeriod):null;
 if(template&&type==='root-linked'){
  const names=dimensions.map(f=>f.name).join(' + ');
  title=(rootValue?rootValue+' · ':'')+names+(template.behavior?' · Time Behavior':template.value==='donut'?' distribution':' statistics');
 }
 const rootGrouping=['root-conditional','root-sequence'].includes(type)?anConditionalGrouping(c):'grouped';
 const combined=['root-conditional','root-sequence'].includes(type)&&c.rootMode==='all'&&rootGrouping==='combined';
 const targetWeekday=type==='root-sequence'&&c.level==='Daily'?(c.targetWeekday||'Any day'):'Any day';
 if(targetWeekday!=='Any day'&&!anGroupNames('Weekday').includes(targetWeekday))throw Error('Choose a valid target weekday.');
 let compare=null,compares=[],conditions=[],group=template?.calendar?{value:'calendar:'+template.calendar,name:template.calendar,all:false}:template?.summary?{value:'all:rows',name:rootValue||'All selected roots',all:true}:{value:root.id,name:root.name,all:c.rootMode==='one'||combined};
 if(type==='root-conditional'){
  compares=anCompareIds(c.compareBy).map(id=>branches.find(f=>f.value===id));
  if(compares.some(f=>!f))throw Error('A comparison column is missing. Remove it or choose an existing column.');
  if(whenValues.some(v=>!compares.some(f=>f.value===v.field))||new Set(whenValues.map(v=>v.field)).size!==whenValues.length)throw Error('Choose one recorded value per When column.');
  for(const v of whenValues)if(!filters.some(f=>f.field===v.field&&anNorm(f.value)===anNorm(v.value)))filters.push(v);
  if(!compares.length&&!filters.length)throw Error('Choose a When column or add a filter condition.');
  const pairs=dimensions.flatMap(field=>compares.filter(f=>f.value!==field.value).map(f=>({field,compare:f})));
  if(compares.length&&!pairs.length)throw Error('Choose at least two different columns.');
  compares=compares.filter(f=>pairs.some(p=>p.compare.value===f.value));
  compare=compares.length===1?compares[0]:null;
  const measured=dimensions.filter(f=>!compares.length||pairs.some(p=>p.field.value===f.value)).map(f=>f.name).join(' + ');
  title=compares.length?(rootValue?rootValue+' · ':'')+compares.map(f=>f.name).join(' + ')+' → '+measured+(rootValue||combined?'':' / '+root.name):(rootValue||(combined?'All combined':root.name))+' · '+measured+' under conditions';
  if(compare)group={value:compare.value,name:rootValue||combined?compare.name:root.name+' / '+compare.name,all:false};
  if(template)title+=' · '+template.label;
 }else if(type==='root-sequence'){
  conditions=anSequenceConditions(a,categoryId,c.level,c.conditions);
  if(targetWeekday!=='Any day'&&conditions.some(q=>q.relation==='weekday'&&anGroupNames('Weekday').indexOf(q.weekday)>=anGroupNames('Weekday').indexOf(targetWeekday)))throw Error('A When weekday must be earlier than the Then weekday in the same week. Choose an earlier day or a previous-period offset.');
  title=(targetWeekday!=='Any day'?targetWeekday:rootValue||(combined?'All combined':root.name))+' · '+dimensions.map(f=>f.name).join(' + ')+' after conditions';
 }
 return {linked:true,type,root,branches,dimensions,filters,rootMode:c.rootMode,rootValue,rootGrouping,combined,title,group,compare,compares,conditions,whenValues,targetWeekday,level:c.level,template};
}
// View preferences are presentation only; they never change an analysis filter.
function anCompactViewState(value){
 const v=value&&typeof value==='object'?value:{},str=x=>typeof x==='string'?x:'';
 return {mode:v.mode==='compare'?'compare':'single',then:str(v.then),when:str(v.when),single:str(v.single),cases:[...new Set((Array.isArray(v.cases)?v.cases:[]).filter(x=>typeof x==='string'&&x))].slice(0,4),outcome:str(v.outcome)};
}
// Preserve explicit saved outcomes. Empty means All; the special mode is
// structured so it cannot collide with a user-entered value of the same name.
function anStoredCalendarFocus(value){
 if(value&&typeof value==='object'&&value.mode==='frequent')return {mode:'frequent'};
 return typeof value==='string'?anClean(value):'';
}
function anCalendarFocusInfo(value){
 const saved=anStoredCalendarFocus(value);
 return {focusMode:saved?.mode==='frequent'?'frequent':saved?'value':'all',focusValue:typeof saved==='string'?anNorm(saved):''};
}
function anOutcomeMenu(series,allowFrequent=true){
 const used=new Set(series.map(v=>v.key)),reserve=base=>{let id=base;while(used.has(id))id+='-';used.add(id);return id;};
 const all=reserve('__all_values__'),frequent=reserve('__most_frequent__');
 return {all,frequent,options:[{label:'All Values',value:all},...(allowFrequent?[{label:'Most Frequent',value:frequent}]:[]),...series.map(v=>({label:['all values','most frequent'].includes(anNorm(v.label))?v.label+' (recorded value)':v.label,value:v.key}))]};
}
function anSaveRootLinked(a,categoryId,config,existingId=null){
 config=anNormalizeBehavior(config);
 const type=anRootAnalysisType(config);
 const c={version:1,type,categoryId,level:config.level,rootId:config.rootId,rootMode:config.rootMode,rootValue:config.rootMode==='one'?anClean(config.rootValue):'',dimensions:[...(config.dimensions||[])],filters:anRootLinkedFilters(a,categoryId,config.level,config.filters).map(({field,value})=>({field,value})),metric:config.metric,chart:config.chart,range:config.range,id:existingId||uid()};
 if(config.chart==='time-behavior')c.behaviorPeriod=config.behaviorPeriod;
 if(['root-linked','root-conditional'].includes(type)&&config.viewState)c.viewState=anCompactViewState(config.viewState);
 if(type==='root-linked'&&anRootTemplate(c.chart)?.calendar)c.focusValues=Object.fromEntries(c.dimensions.map(id=>[id,anStoredCalendarFocus(config.focusValues?.[id])]).filter(([,value])=>value));
 if(type==='root-conditional'){
  c.compareBy=anCompareIds(config.compareBy);c.rootGrouping=anConditionalGrouping(config);c.whenValues=anRootLinkedFilters(a,categoryId,c.level,config.whenValues||[]).map(({field,value})=>({field,value}));
  if(anRootTemplate(c.chart)?.calendar){
   // A distinct saved chart value per Then column, When column and condition group.
   const entries=[];
   for(const [key,value] of Object.entries(config.focusValues||{})){
    let parts;try{parts=JSON.parse(key);}catch{continue;}
    if(Array.isArray(parts)&&parts.length===3&&c.dimensions.includes(parts[0])&&(parts[1]===''||c.compareBy.includes(parts[1]))&&typeof parts[2]==='string'&&anStoredCalendarFocus(value))entries.push([key,anStoredCalendarFocus(value)]);
   }
   c.focusValues=Object.fromEntries(entries);
  }
 }
 if(type==='root-sequence'){
  c.conditions=anSequenceConditions(a,categoryId,c.level,config.conditions).map(({label,...q})=>q);
  c.rootGrouping=anConditionalGrouping(config);
  if(c.level==='Daily')c.targetWeekday=config.targetWeekday||'Any day';
 }
 anRootLinkedDefinition(a,categoryId,c);
 const list=a.smartAnalyses??=[];
 if(existingId){const i=list.findIndex(x=>x.id===existingId&&x.categoryId===categoryId&&x.level===c.level&&anIsRootLinked(x));if(i<0)throw Error('Analysis not found.');list[i]=c;}
 else list.push(c);
 return c;
}
// Assign from the full source before applying date and condition filters.
function anSeriesColors(data,asset,level,fields){
 const keys=new Set(),map=new Map();
 for(const {item} of anStatsRows(data,{asset,level}))
  for(const id of fields)for(const value of anTokens(item.columns?.[id]))keys.add(anNorm(value));
 const palette=['#38a3ff','#ffb323','#d088ff','#23dc99','#ff607a','#49e4ef','#f5ed52','#ff80d5','#a2e657','#ff8547','#948bff','#e1e9f5'];
 let i=0;
 for(const key of [...keys].sort()){
  const fixed=new Map([['bull','#23dc99'],['bullish','#23dc99'],['bear','#ff607a'],['bearish','#ff607a'],['neutral','#b3bbc8'],['no bias','#b3bbc8'],['non bias','#b3bbc8']]).get(key.replace(/[-_]+/g,' '));
  if(fixed)map.set(key,fixed);
 }
 const available=palette.filter(c=>![...map.values()].includes(c));
 for(const key of [...keys].sort())if(!map.has(key)){
  map.set(key,available[i]||'hsl('+Math.round(i*137.508%360)+' 88% '+(i%2?72:57)+'%)');i++;
 }
 return map;
}
function anBarHover(scope,node,series,period='',count=0,n=0){
 node.dataset.rvSeries=series.key;
 const summary=n?anPct(100*count/n)+' · '+count+' / '+n+' observations':'No data';
 node.setAttribute('aria-label',[series.label,period,period?summary:''].filter(Boolean).join(' · '));
 node.removeAttribute('title');
 let tip;
 function clear(){
  tip?.remove();tip=null;
  scope.querySelectorAll('.rv-series-muted,.rv-series-active').forEach(el=>el.classList.remove('rv-series-muted','rv-series-active'));
 }
 function move(e){
  if(!tip)return;
  const w=tip.offsetWidth,h=tip.offsetHeight;
  tip.style.left=Math.max(6,Math.min(innerWidth-w-6,e.clientX+14))+'px';
  tip.style.top=Math.max(6,e.clientY+h+20<innerHeight?e.clientY+14:e.clientY-h-12)+'px';
 }
 node.onpointerenter=e=>{
  clear();
  for(const el of scope.querySelectorAll('[data-rv-series]'))el.classList.add(el.dataset.rvSeries===series.key?'rv-series-active':'rv-series-muted');
  if(!period)return;
  tip=$('div','rv-series-tip');tip.popover='manual';tip.setAttribute('role','tooltip');
  add(tip,$('strong','',series.label),$('span','',period),$('span','',summary));
  node.append(tip);tip.showPopover();move(e);
 };
 node.onpointermove=move;node.onpointerleave=node.onpointercancel=clear;
}
// Shared template grouping: aggregate only the rows passed in by the caller.
function anTemplatePartitions(template,members,label){
 if(template.summary)return [{key:'all',label,members}];
 const calendar=template.calendar,buckets=new Map();
 for(const row of members){const dateLabel=anGroup(row,calendar);if(!buckets.has(dateLabel))buckets.set(dateLabel,[]);buckets.get(dateLabel).push(row);}
 const names=template.calendarKeys||anGroupNames(calendar)||[...buckets.keys()].sort();
 return names.map(dateLabel=>({key:dateLabel,label:dateLabel,members:buckets.get(dateLabel)||[]}));
}
function anComputeRootLinked(a,categoryId,asset,c,now=today()){
 c=anNormalizeBehavior(c);
 const definition=anRootLinkedDefinition(a,categoryId,c),scope=anRootLinkedScope(a,categoryId,asset,c,now);
 let rows=definition.filters.length?anExplorerMatching(scope.selected,scope.branches,definition.filters):scope.selected;
 if(definition.targetWeekday!=='Any day')rows=rows.filter(row=>anGroup(row,'Weekday')===definition.targetWeekday);
 if(definition.template?.calendar==='Calendar month')definition.template.calendarKeys=anBehaviorYears(scope.selected,c.range,now);
 const candidateRows=rows.length;
 let sequence=null;
 if(definition.conditions.length){
  // Date range selects targets, not the historical lookback. Keep history
  // isolated to this profile, category and observation period.
  const history=anStatsRows(a,{asset,level:c.level}).filter(r=>anTokens(r.item.columns?.[c.rootId]).length===1);
  sequence=anSequenceMatchRows(rows,history,definition.conditions,c.level);rows=sequence.matched;
 }
 const rootGroups=new Map();
 for(const row of rows){
  const label=anTokens(row.item.columns?.[c.rootId])[0],key=anNorm(label);
  if(!rootGroups.has(key))rootGroups.set(key,[]);
  rootGroups.get(key).push(row);
 }
 let rootPartitions=definition.combined?[{key:'all',label:'All combined',members:rows}]:scope.roots.map(entry=>({key:anNorm(entry.value),label:entry.value,members:rootGroups.get(anNorm(entry.value))})).filter(entry=>entry.members);
 // Independent templates aggregate selected roots. Conditional templates first
 // partition by actual When values and Root grouping, then calculate each partition.
 const conditionalTemplate=definition.type==='root-conditional'&&definition.template;
 if(definition.template&&!conditionalTemplate)rootPartitions=anTemplatePartitions(definition.template,rows,definition.rootValue||'All selected roots');
 const groupings=(definition.compares.length?definition.compares:[null]).map(compare=>{
  const ordered=[];let missingCompare=0,multiGroup=false;
  const group=compare?{value:compare.value,name:definition.rootMode==='one'||definition.combined?compare.name:definition.root.name+' / '+compare.name,all:false}:definition.group;
  for(const entry of rootPartitions){
   const {key,label,members}=entry;
   if(!compare){ordered.push({key,label,members});continue;}
   const groups=new Map();
   for(const row of members){
    const restriction=definition.whenValues.find(v=>v.field===compare.value);
    const values=anTokens(row.item.columns?.[compare.value]).filter(v=>!restriction||anNorm(v)===anNorm(restriction.value));
    if(!values.length){missingCompare++;continue;}
    if(values.length>1)multiGroup=true;
    for(const value of values){
     const id=anNorm(value);
     if(!groups.has(id))groups.set(id,{key:JSON.stringify([key,id]),label:definition.rootMode==='one'||definition.combined?value:label+' · '+value,rootLabel:definition.rootMode==='all'&&!definition.combined?label:'',whenValue:value,members:[]});
     groups.get(id).members.push(row);
    }
   }
   ordered.push(...[...groups.values()].sort((x,y)=>x.label.localeCompare(y.label,undefined,{numeric:true})));
  }
  return {compare,group,ordered,matchedRows:rows.length-missingCompare,missingCompare,multiGroup};
 });
 const matchedRows=definition.compares.length?rows.filter(row=>definition.compares.some(f=>anTokens(row.item.columns?.[f.value]).length)).length:rows.length;
 const missingCompare=rows.length-matchedRows,multiGroup=groupings.some(g=>g.multiGroup);
 // Each pair has its own denominator; never combine values from different comparison columns.
 function sectionFor(field,{compare,group,ordered,matchedRows,missingCompare,multiGroup},condition=null){
  let title=compare?compare.name+' → '+field.name:field.name,focusKey=field.value;
  if(condition){
   const template=definition.template,conditionTitle=compare?'When '+compare.name+' = '+(condition.whenValue||'No matching values'):condition.label;
   const rootPrefix=compare&&condition.rootLabel?condition.rootLabel+' · ':'';
   title=rootPrefix+conditionTitle+' → '+field.name;
   focusKey=JSON.stringify([field.value,compare?.value||'',condition.key]);
   matchedRows=condition.members.length;missingCompare=0;
   group=template.calendar?{value:'calendar:'+template.calendar,name:template.calendar,all:false}:{value:'all:rows',name:condition.label,all:true};
   ordered=anTemplatePartitions(template,condition.members,condition.label);
  }
  const series=new Map(),groups=[],dataDates=new Set();let eligible=0,missingMeasure=0,multiMeasure=false;
  for(const entry of ordered){
   const g={key:entry.key,label:entry.label,rootLabel:entry.rootLabel,whenValue:entry.whenValue,total:entry.members.length,n:0,counts:new Map(),dataDates:[]};
   for(const row of entry.members){
    const values=anTokens(row.item.columns?.[field.value]);
    if(!values.length){missingMeasure++;continue;}
    eligible++;g.n++;dataDates.add(row.date);g.dataDates.push(row.date);if(values.length>1)multiMeasure=true;
    for(const label of values){
     const v=anNorm(label);
     if(!series.has(v))series.set(v,{key:v,label,count:0});
     series.get(v).count++;g.counts.set(v,(g.counts.get(v)||0)+1);
    }
   }
   groups.push(g);
  }
  // Coverage counts unique target observations even when a comparison cell
  // has multiple values and the same row belongs to more than one group.
  if(compare&&!condition){
   eligible=0;missingMeasure=0;
   for(const row of rows){
    if(!anTokens(row.item.columns?.[compare.value]).length)continue;
    if(anTokens(row.item.columns?.[field.value]).length)eligible++;else missingMeasure++;
   }
  }
  const values=[...series.values()].sort((x,y)=>x.label.localeCompare(y.label,undefined,{numeric:true}));
  const canStack=!multiMeasure&&values.length<=12;
  const effective=definition.template?.value==='donut'?(canStack?'donut':'distribution'):definition.template?.value==='statistics-card'?'statistics-card':definition.template?.calendar?'behavior':definition.type==='root-conditional'&&compare&&(c.chart==='relationship'||(c.chart==='auto'&&c.rootGrouping!==undefined))?'outcomes':c.chart==='relationship'?(group.all?'distribution':'grouped'):group.all&&(c.chart==='auto'||c.chart==='grouped')?'distribution':c.chart==='auto'?(canStack?'stacked':'heatmap'):c.chart==='stacked'&&!canStack?'heatmap':c.chart;
  return {linkedColumn:true,dataDates:[...dataDates],sequenceOutcome:definition.type==='root-sequence',field,group,compare,missingCompare,measure:field,title,sourceRows:scope.sourceRows.length,rows:matchedRows,groups,series:values,eligible,missingGroup:0,missingMeasure,multiMeasure,multiGroup,canStack,effective,template:definition.template,conditionKey:condition?.key,conditionLabel:condition?.label,focusKey,...anCalendarFocusInfo(c.focusValues?.[focusKey]),metric:c.metric,range:c.range};
 }
 const sections=definition.dimensions.flatMap(field=>groupings.filter(g=>g.compare?.value!==field.value).flatMap(g=>{
  if(!conditionalTemplate)return [sectionFor(field,g)];
  // One chart per actual eligible When-value / Then-column / Root group.
  // Keep an explicit no-data section for a pair even when its filters match nothing.
  const conditions=g.ordered.length?g.ordered:[{key:'empty',label:'No matching rows',whenValue:definition.whenValues.find(v=>v.field===g.compare?.value)?.value||'',members:[]}];
  return conditions.map(condition=>sectionFor(field,g,condition));
 }));
 const colors=anSeriesColors(a,asset,c.level,c.dimensions);for(const section of sections)section.colors=colors;
 return {...definition,rootExcluded:scope.excluded,rootRows:scope.selected.length,sourceRows:scope.sourceRows.length,candidateRows,rows:matchedRows,sections,metric:c.metric,chart:c.chart,range:c.range,missingCompare,multiGroup,viewState:anCompactViewState(c.viewState),comparisons:groupings.filter(g=>g.compare).map(({compare,missingCompare,multiGroup})=>({compare,missingCompare,multiGroup})),sequence};
}
function anComputeSavedAnalysis(a,categoryId,asset,c,now=today()){
 // Old root-combination definitions have the same stable field IDs. Display
 // them with the independent calculation; retain the original ID on edit.
 return anIsRootLinked(c)?anComputeRootLinked(a,categoryId,asset,c,now):anComputeComparison(a,categoryId,asset,c,now);
}

function anComparisonChartLabel(chart){if(chart==='outcomes')return 'Outcome distribution';if(chart==='distribution')return 'Distribution bars';if(chart==='behavior')return 'Calendar behavior';if(chart==='relationship')return 'Relationship';if(anRootTemplate(chart))return anRootTemplate(chart).label;return anComparisonCharts.find(x=>x.value===chart)?.label||chart;}
function anTemplateIcon(type){
 // Stylized chart-type swatches only, never sample observations or percentages.
 const icon=$('span','rv-template-icon rv-template-icon-'+type);icon.setAttribute('aria-hidden','true');
 if(type==='heatmap'){for(let i=0;i<9;i++)icon.append($('i'));return icon;}
 if(type==='donut'||type==='statistics-card'){icon.append($('i'));return icon;}
 if(['auto','time-behavior','weekly-behavior','monthly-behavior'].includes(type)){icon.classList.add('rv-template-icon-auto');for(let i=0;i<4;i++)icon.append($('i'));return icon;}
 for(let r=0;r<3;r++){const line=$('span','rv-template-mini-line');const widths=type==='stacked'?[35+r*7,38-r*6,27-r]:[70-r*13,35+r*12];for(let i=0;i<widths.length;i++){const piece=$('i');piece.style.width=widths[i]+'%';line.append(piece);}icon.append(line);}
 return icon;
}
function anVisualChartLabel(stats){
 if(stats.linked)return stats.sections.length===1?anVisualChartLabel(stats.sections[0]):stats.template?stats.template.label:anComparisonChartLabel(stats.chart||'auto');
 if(stats.effective==='behavior')return stats.template.label;
 if(stats.effective==='stacked'&&stats.metric==='percent')return '100% stacked bar';
 return anComparisonChartLabel(stats.effective);
}

function anComparisonValue(stats,g,s){
 const count=g.counts.get(s.key)||0;
 return {count,value:g.n?(stats.metric==='percent'?100*count/g.n:count):null};
}
function anRenderComparison(parent,stats,onFocusChange=null){
 anRenderDataPeriod(parent,stats.dataDates);
 const format=v=>v===null?'—':stats.metric==='percent'?anPct(v):String(v);
 const plot=$('div','rv-comparison-plot'),notes=$('div','rv-comparison-notes');
 const coverage=$('div','rv-comparison-coverage');
 const samples=stats.linkedColumn?[['Populated',stats.eligible],['Empty',stats.missingMeasure]]:[['Analyzed rows',stats.eligible],['Matching rows',stats.rows],['Source rows',stats.sourceRows]];
 for(const [label,value] of samples){const item=$('span');add(item,$('strong','',String(value)),txt(label,'rv-comparison-coverage-label'));coverage.append(item);}
 notes.append(coverage);
 if(stats.linkedColumn){
  if(stats.multiMeasure)notes.append(txt(stats.metric==='percent'?'Multiple values per row: percentages may total more than 100%.':'Multiple values per row: counts may overlap.'));
 }else{
  if(stats.missingGroup||stats.missingMeasure)notes.append(txt(stats.missingGroup+' without group · '+stats.missingMeasure+' with group but no analyzed value'));
  if(stats.multiMeasure&&stats.metric==='percent')notes.append(txt('Multiple values per row: percentages can total more than 100%.'));
  if(stats.multiGroup)notes.append(txt('A row can belong to multiple groups; group totals may overlap.'));
  add(notes,txt(stats.metric==='percent'?'Frequency = rows containing value ÷ populated rows in group.':'Count = rows containing value, once per distinct value.'),txt('n = populated rows in each group.'));
 }
 if(!stats.eligible){add(parent,txt('No matching populated observations for this analysis.','rv-visual-empty'),notes);return;}
 if(['donut','statistics-card','behavior'].includes(stats.effective)){
  anRenderOverviewTemplate(plot,stats,onFocusChange);add(parent,plot,notes);return;
 }
 const groupSize=12,seriesSize=['stacked','outcomes'].includes(stats.effective)?Math.max(1,stats.series.length):8;
 let gp=0,sp=0;
 const nGroups=Math.ceil(stats.groups.length/groupSize),nSeries=Math.ceil(stats.series.length/seriesSize);
 const maxCount=stats.metric==='percent'?100:stats.groups.reduce((m,g)=>Math.max(m,g.n),1);
 function render(){
  plot.replaceChildren();
  const groupPage=stats.groups.slice(gp*groupSize,(gp+1)*groupSize),seriesPage=stats.series.slice(sp*seriesSize,(sp+1)*seriesSize);
  const colors=['#50c993','#ad9be4','#6ca8e1','#dfb876','#cf90ab','#74bfc0','#a6b684','#d39173','#8b95dc','#b9b2d0','#8bb195','#ccad99'];
  const color=s=>stats.colors?.get(s.key)||colors[stats.series.indexOf(s)%colors.length];
  if(stats.effective==='outcomes'){
   const cards=$('div','rv-outcome-groups');
   for(const g of groupPage){
    const card=$('section','rv-outcome-group'),head=$('div','rv-outcome-group-head'),when=$('div','rv-outcome-when'),sample=$('span','rv-outcome-sample',g.n+' '+(g.n===1?'row':'rows'));
    if(g.rootLabel)when.append(txt(g.rootLabel,'rv-outcome-root'));
    add(when,txt('When '+stats.compare.name+' =','rv-outcome-label'),$('strong','',g.whenValue||g.label));add(head,when,sample);card.append(head);
    if(!g.n)card.append(txt('No recorded '+stats.field.name+' values','rv-root-muted'));
    else{
     const outcomes=seriesPage.filter(s=>g.counts.get(s.key)).sort((a,b)=>g.counts.get(b.key)-g.counts.get(a.key)||a.label.localeCompare(b.label));
     for(const s of outcomes){
      const {count,value}=anComparisonValue(stats,g,s),line=$('div','rv-outcome-line'),labels=$('div','rv-outcome-line-labels'),label=$('div','rv-outcome-result'),number=$('div','rv-outcome-number'),track=$('div','rv-outcome-track'),fill=$('i');
      const pct=100*count/g.n;add(label,txt(stats.field.name,'rv-outcome-label'),$('strong','',s.label));add(number,$('strong','',format(value)),txt(count+' / '+g.n,'rv-outcome-sample'));add(labels,label,number);
      fill.style.width=100*value/maxCount+'%';fill.style.background=color(s);track.append(fill);track.setAttribute('role','img');track.setAttribute('aria-label',g.label+' → '+s.label+': '+count+' of '+g.n+' ('+anPct(pct)+')');add(line,labels,track);card.append(line);
     }
     if(!outcomes.length)card.append(txt('No outcomes on this values page.','rv-root-muted'));
    }
    if(g.total>g.n)card.append(txt((g.total-g.n)+' missing '+stats.field.name+' values excluded.','rv-root-muted'));
    cards.append(card);
   }
   plot.append(cards);
  }else if(stats.effective==='distribution'){
   const g=groupPage[0],bars=$('div','rv-explorer-distribution');
   if(stats.linkedColumn)bars.append(txt('n = '+g.n,'rv-linked-sample'));
   for(const series of seriesPage){const {value,count}=anComparisonValue(stats,g,series),line=$('div','rv-explorer-dist-row'),head=$('div','rv-explorer-dist-head'),track=$('div','rv-explorer-dist-track'),fill=$('i');fill.style.width=100*value/maxCount+'%';fill.style.background=color(series);
    if(stats.sequenceOutcome){const number=$('div','rv-outcome-number');add(number,$('strong','',format(value)),txt(count+' / '+g.n,'rv-outcome-sample'));add(head,$('span','',series.label),number);}
    else add(head,$('span','',series.label),$('strong','',format(value)));track.append(fill);track.title=(series.detail?series.detail+' · ':'')+count+'/'+g.n+' · '+anPct(100*count/g.n);track.removeAttribute("title");anBarHover(plot,line,series,g.label,count,g.n);add(line,head,track);bars.append(line);}
   plot.append(bars);
  }else if(stats.effective==='heatmap'){
   const scroll=$('div','rv-comparison-scroll'),table=$('table','rv-comparison-heatmap'),thead=$('thead'),head=$('tr'),tbody=$('tbody');
   add(head,$('th','',stats.group.name),$('th','','n'));
   for(const s of seriesPage){const th=$('th','',s.label);th.title=s.label;head.append(th);}
   thead.append(head);table.append(thead);
   for(const g of groupPage){const row=$('tr');const name=$('th','',g.label);name.scope='row';name.title=g.label;add(row,name,$('td','rv-comparison-sample',String(g.n)));
    for(const s of seriesPage){const {value,count}=anComparisonValue(stats,g,s),cell=$('td','',format(value));if(value!==null)cell.style.background='rgba(39,193,130,'+(0.035+0.42*value/maxCount)+')';else cell.classList.add('rv-comparison-no-data');cell.title=g.label+' · '+(s.detail||s.label)+': '+(value===null?'No data':count+'/'+g.n+' · '+anPct(100*count/g.n));row.append(cell);}tbody.append(row);}
   table.append(tbody);scroll.append(table);plot.append(scroll);
  }else{
   const legend=$('div','rv-comparison-legend');
   for(const s of seriesPage){const item=$('span','rv-comparison-legend-item'),dot=$('i');dot.style.background=color(s);add(item,dot,$('span','',s.label));anBarHover(plot,item,s);legend.append(item);}
   plot.append(legend);
   const axis=$('div','rv-comparison-axis'+(stats.effective==='grouped'?' rv-comparison-axis-grouped':''));const tickCount=stats.metric==='percent'?2:Math.min(4,maxCount);for(let i=0;i<=tickCount;i++){const v=i*maxCount/tickCount;axis.append($('span','',stats.metric==='percent'?v+'%':String(Number(v.toFixed(1)))));}plot.append(axis);
   const bars=$('div','rv-comparison-bars');
   for(const g of groupPage){
    const line=$('div','rv-comparison-line'),head=$('div','rv-comparison-group');add(head,$('span','',g.label),txt('n = '+g.n));head.title=g.label;line.append(head);
    const tracks=$('div','rv-comparison-tracks');
    if(!g.n)tracks.append(txt('No populated values','rv-comparison-no-data'));
    else if(stats.effective==='stacked'){
     const track=$('div','rv-comparison-stack');track.setAttribute('role','img');
     track.setAttribute('aria-label',g.label+': '+seriesPage.map(s=>s.label+' '+format(anComparisonValue(stats,g,s).value)).join(', '));
     for(const s of seriesPage){const {value,count}=anComparisonValue(stats,g,s);if(!count)continue;const segment=$('div','rv-comparison-segment');segment.style.width=(100*value/maxCount)+'%';segment.style.background=color(s);segment.title=(s.detail||s.label)+' · '+count+'/'+g.n+' · '+anPct(100*count/g.n);if(value/maxCount>=0.15)segment.textContent=format(value);anBarHover(plot,segment,s,g.label,count,g.n);track.append(segment);}
     tracks.append(track);
    }else{
     for(const s of seriesPage){const {value,count}=anComparisonValue(stats,g,s),row=$('div','rv-comparison-mini'),track=$('div','rv-comparison-minitrack'),fill=$('i'),label=$('span','rv-comparison-num',format(value));fill.style.width=(100*value/maxCount)+'%';fill.style.background=color(s);track.title=(s.detail||s.label)+' · '+count+'/'+g.n+' · '+anPct(100*count/g.n);track.append(fill);add(row,track,label);row.setAttribute('aria-label',g.label+' · '+s.label+' · '+format(value));track.removeAttribute("title");anBarHover(plot,row,s,g.label,count,g.n);tracks.append(row);}
    }
    add(line,tracks);bars.append(line);
   }
   plot.append(bars);
  }
  if(nGroups>1||nSeries>1){const paging=$('div','rv-comparison-paging');
   for(const [label,index,pages,move] of [['Groups',gp,nGroups,d=>gp+=d],['Values',sp,nSeries,d=>sp+=d]]){
    if(pages<=1)continue;const prev=btn('‹',()=>{move(-1);render();}),next=btn('›',()=>{move(1);render();});prev.disabled=index===0;next.disabled=index>=pages-1;prev.setAttribute('aria-label','Previous '+label.toLowerCase());next.setAttribute('aria-label','Next '+label.toLowerCase());add(paging,prev,txt(label+' '+(index+1)+' / '+pages),next);
   }plot.append(paging);
  }
 }
 render();add(parent,plot,notes);
}

function anDistributionCanStack(lanes,series){
 return series.length<=12&&lanes.every(lane=>lane.groups.every(g=>series.reduce((sum,v)=>sum+(g.counts.get(v.key)||0),0)===g.n));
}
function anMostFrequentSeries(series){
 const max=Math.max(0,...series.map(v=>v.count));
 return max?series.filter(v=>v.count===max):[];
}
function anRenderCalendarDistribution(parent,lanes,series,metric,calendar,colors,complete=true,grouped=true){
 // Each lane/bucket uses its own denominator. Never stack overlapping outcomes.
 const stacked=complete&&anDistributionCanStack(lanes,series),format=v=>v===null?'—':metric==='percent'?anPct(v):String(v);
 const bucketMap=new Map();
 if(grouped){for(const lane of lanes)for(const g of lane.groups)if(!bucketMap.has(g.key))bucketMap.set(g.key,g.label);}
 else bucketMap.set('all','All matching rows');
 let buckets=[...bucketMap].map(([key,label])=>({key,label}));
 anSortCalendarBuckets(buckets,calendar);
 const lookup=lanes.map(lane=>new Map(lane.groups.map(g=>[grouped?g.key:'all',g])));
 const color=(v,i)=>colors?.get(v.key)||anChartColor(i);
 const max=metric==='percent'?100:Math.max(1,...lanes.flatMap(lane=>lane.groups.map(g=>stacked?g.n:Math.max(0,...series.map(v=>g.counts.get(v.key)||0)))));
 const chart=$('div','rv-all-values-chart'),legend=$('div','rv-all-values-legend'),plot=$('div','rv-all-values-plot'),pager=$('div','rv-all-values-pager');
 add(chart,legend,plot,pager);parent.append(chart);
 if(!buckets.length||!series.length){plot.append(txt('No populated observations.','rv-visual-empty'));return;}
 const valueSize=stacked?series.length:Math.min(6,series.length),valuePages=Math.ceil(series.length/valueSize);let valuePage=0,page=0;
 function render(){
  legend.replaceChildren();plot.replaceChildren();pager.replaceChildren();
  const chosen=series.slice(valuePage*valueSize,(valuePage+1)*valueSize),groupSize=stacked?Math.min(calendar==='Calendar month'?12:7,Math.max(1,Math.floor(24/lanes.length))):Math.max(1,Math.min(7,Math.floor(24/Math.max(1,lanes.length*chosen.length)))),pages=Math.ceil(buckets.length/groupSize);
  page=Math.min(page,Math.max(0,pages-1));
  for(const [i,v] of chosen.entries()){
   const item=$('div','rv-all-values-key'),dot=$('i');dot.style.background=color(v,valuePage*valueSize+i);add(item,dot,txt(v.label));anBarHover(chart,item,v);legend.append(item);
  }
  if(!stacked&&complete)legend.append(txt('Grouped bars · overlapping or many values','rv-all-values-hint'));
  const visible=buckets.slice(page*groupSize,(page+1)*groupSize),row=$('div','rv-all-values-row'+(stacked?' rv-all-values-stacked':' rv-all-values-grouped')),axis=$('div','rv-all-values-axis'),scroll=$('div','rv-all-values-scroll'),columns=$('div','rv-all-values-columns');
  for(const tick of [max,max/2,0])axis.append(txt(metric==='percent'?tick+'%':String(Number(tick.toFixed(1)))));
  const laneWidth=stacked?Math.max(52,lanes.length*39):Math.max(60,lanes.length*chosen.length*33);
  columns.style.gridTemplateColumns='repeat('+visible.length+',minmax('+laneWidth+'px,1fr))';
  for(const bucket of visible){
   const column=$('div','rv-all-values-column rv-template-behavior-column'),laneGrid=$('div','rv-all-values-lanes');
   laneGrid.style.gridTemplateColumns='repeat('+lanes.length+',minmax(0,1fr))';
   for(const [li,lane] of lanes.entries()){
    const g=lookup[li].get(bucket.key),n=g?.n||0,laneDiv=$('div','rv-all-values-lane'),trackGrid=$('div','rv-all-values-track-grid');
    if(stacked){
     const track=$('div','rv-all-values-stack'),details=[];
     if(!n){track.classList.add('rv-all-values-empty');track.append(txt('—','rv-all-values-no-value'));}
     else for(const [i,v] of chosen.entries()){
      const count=g.counts.get(v.key)||0,value=metric==='percent'?100*count/n:count;
      details.push(v.label+': '+format(value)+' ('+count+'/'+n+')');
      if(!count)continue;
      const segment=$('div','rv-all-values-segment');segment.style.height=100*value/max+'%';segment.style.background=color(v,valuePage*valueSize+i);segment.title=(lane.label?lane.label+' · ':'')+bucket.label+' · '+v.label+' · '+format(value)+' · '+count+'/'+n;
      if(100*value/max>=14)segment.append(txt(format(value),'rv-all-values-segment-label'));
      anBarHover(chart,segment,v,[lane.label,bucket.label].filter(Boolean).join(" · "),count,n);track.append(segment);
     }
     track.setAttribute('aria-label',(lane.label?lane.label+' · ':'')+bucket.label+' · '+(n?details.join(', '):'No populated rows'));trackGrid.append(track);
    }else{
     trackGrid.style.gridTemplateColumns='repeat('+chosen.length+',minmax(0,1fr))';
     for(const [i,v] of chosen.entries()){
      const count=g?.counts.get(v.key)||0,value=n?(metric==='percent'?100*count/n:count):null,point=$('div','rv-all-values-point'),track=$('div','rv-all-values-point-track'),fill=$('i');
      const detail=(lane.label?lane.label+' · ':'')+bucket.label+' · '+v.label+' · '+format(value)+' · '+(n?count+'/'+n:'No populated rows');
      fill.style.background=color(v,valuePage*valueSize+i);fill.style.height=value===null?'0%':100*value/max+'%';
      if(value===null)track.classList.add('rv-all-values-empty');else if(value===0)track.classList.add('rv-all-values-zero');
      track.append(fill);anBarHover(chart,point,v,[lane.label,bucket.label].filter(Boolean).join(" · "),count,n);add(point,$('strong','',format(value)),track);trackGrid.append(point);
     }
    }
    add(laneDiv,trackGrid,txt((lanes.length>1?String.fromCharCode(65+li)+' · ':'')+'n='+n,'rv-all-values-sample'));laneGrid.append(laneDiv);
   }
   add(column,laneGrid,txt(anCalendarBucketLabel(bucket.label,calendar),'rv-all-values-date'));columns.append(column);
  }
  scroll.append(columns);add(row,axis,scroll);plot.append(row);
  if(pages>1){const prev=btn('‹',()=>{page--;render();}),next=btn('›',()=>{page++;render();});prev.disabled=page===0;next.disabled=page===pages-1;const nav=$('div','rv-comparison-paging');add(nav,prev,txt('Periods '+(page+1)+' / '+pages),next);pager.append(nav);}
  if(valuePages>1){const prev=btn('‹',()=>{valuePage--;page=0;render();}),next=btn('›',()=>{valuePage++;page=0;render();});prev.disabled=valuePage===0;next.disabled=valuePage===valuePages-1;const nav=$('div','rv-comparison-paging');add(nav,prev,txt('Values '+(valuePage+1)+' / '+valuePages),next);pager.append(nav);}
 }
 render();
}
function anRenderOverviewTemplate(parent,stats,onFocusChange=null){
 const ordered=[...stats.series].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
 const color=s=>stats.colors?.get(s.key)||anChartColor(stats.series.indexOf(s));
 const format=(count,n)=>stats.metric==='percent'?anPct(n?100*count/n:null):String(count);
 if(stats.effective==='donut'){
  const g=stats.groups[0],wrap=$('div','rv-visual-donut-wrap rv-template-donut-wrap'),ring=$('div','rv-visual-donut'),center=$('div','rv-visual-donut-center'),legend=$('div','rv-template-donut-legend');
  let start=0;const segments=[];
  for(const v of ordered){
   const count=g.counts.get(v.key)||0,end=start+100*count/g.n;
   segments.push(color(v)+' '+start+'% '+end+'%');start=end;
   const row=$('div','rv-template-donut-item'),dot=$('i');dot.style.background=color(v);
   add(row,dot,txt(v.label,'rv-template-value'),$('strong','',format(count,g.n)),txt(count+' / '+g.n,'rv-template-sample'));legend.append(row);
  }
  ring.style.background='conic-gradient('+segments.join(', ')+')';ring.setAttribute('role','img');ring.setAttribute('aria-label',ordered.map(v=>v.label+': '+v.count+' of '+g.n).join(', '));
  add(center,$('strong','',String(g.n)),txt('populated rows','rv-visual-donut-label'));ring.append(center);add(wrap,ring,legend);parent.append(wrap);return;
 }
 if(stats.effective==='statistics-card'){
  const g=stats.groups[0],top=ordered[0],ties=ordered.filter(v=>v.count===top.count),grid=$('div','rv-template-kpis');
  const items=[['Most frequent value',format(top.count,g.n),ties.map(v=>v.label).join(' · ')+' — '+top.count+' / '+g.n+' rows'],['Sample size',String(g.n),stats.series.length+' distinct values'],['Coverage',anPct(100*g.n/g.total),g.n+' / '+g.total+(stats.compare?' matching rows':' selected rows')]];
  for(const [label,value,detail] of items){const card=$('div','rv-template-kpi');add(card,txt(label,'rv-template-kpi-label'),$('strong','',value),txt(detail,'rv-template-kpi-detail'));grid.append(card);}
  parent.append(grid);return;
 }
 // Default to the complete outcome distribution. Previously saved value
 // preferences are honored, and Most Frequent follows the live dataset.
 const menu=anOutcomeMenu(ordered),initial=stats.focusMode==='frequent'?menu.frequent:stats.focusMode==='value'&&ordered.some(v=>v.key===stats.focusValue)?stats.focusValue:menu.all;
 const bar=$('div','rv-template-behavior-head'),select=anSelect(menu.options,initial),chart=$('div','rv-template-behavior-chart'),top=anMostFrequentSeries(ordered),summary=$('div','rv-calendar-most-frequent');
 const topCount=top[0]?.count||0;
 if(top.length){add(summary,txt(top.length===1?'Most frequent':'Most frequent · tie','rv-muted'),$('strong','',top.map(v=>v.label).join(' · ')),txt(anPct(100*topCount/stats.eligible)+' · '+topCount+'/'+stats.eligible,'rv-calendar-top-sample'));}
 select.setAttribute('aria-label','Value to chart');select.title=onFocusChange&&!onFocusChange.temporary?'This selection is saved with the analysis.':'View another value temporarily. Use Edit to save a different value.';add(bar,summary,txt('Show value','rv-muted'),select);add(parent,bar,chart);
 let page=0;const size=12,pages=Math.ceil(stats.groups.length/size);
 function render(){
  chart.replaceChildren();
  if(select.value===menu.all){anRenderCalendarDistribution(chart,[{label:'',groups:stats.groups}],ordered,stats.metric,stats.template.calendar,stats.colors,true);return;}
  if(select.value===menu.frequent&&top.length>1){anRenderCalendarDistribution(chart,[{label:'',groups:stats.groups}],top,stats.metric,stats.template.calendar,stats.colors,false);return;}
  const series=select.value===menu.frequent?top[0]:ordered.find(v=>v.key===select.value);
  if(!series){chart.append(txt('No populated observations.','rv-visual-empty'));return;}
  const points=stats.groups.slice(page*size,(page+1)*size),max=stats.metric==='percent'?100:Math.max(1,...stats.groups.map(g=>g.counts.get(series.key)||0)),axis=$('div','rv-template-behavior-axis'),columns=$('div','rv-template-behavior-columns');
  for(const t of [max,max/2,0])axis.append(txt(stats.metric==='percent'?t+'%':String(Number(t.toFixed(1)))));
  columns.style.gridTemplateColumns='repeat('+points.length+', minmax(48px,1fr))';
  for(const g of points){
   const {value,count}=anComparisonValue(stats,g,series),column=$('div','rv-template-behavior-column'),track=$('div','rv-template-behavior-track'),fill=$('i'),number=$('strong','',value===null?'—':format(count,g.n)),label=$('span','rv-template-behavior-label',anCalendarBucketLabel(g.label,stats.template.calendar));
   fill.style.height=value===null?'0%':100*value/max+'%';fill.style.background=color(series);
   if(value===null)track.classList.add('rv-template-no-data');else if(value===0)track.classList.add('rv-template-zero');
   column.title=g.label+' · '+series.label+' · '+(value===null?'No populated rows':count+' / '+g.n+' rows');column.setAttribute('aria-label',column.title);
   anBarHover(chart,column,series,g.label,count,g.n);add(track,fill);add(column,number,track,label,txt(g.n?count+'/'+g.n:'n = 0','rv-template-sample'));columns.append(column);
  }
  const chartRow=$('div','rv-template-behavior-row'),scroll=$('div','rv-template-behavior-scroll');scroll.append(columns);add(chartRow,axis,scroll);chart.append(chartRow);
  if(pages>1){const pager=$('div','rv-comparison-paging'),prev=btn('‹',()=>{page--;render();}),next=btn('›',()=>{page++;render();});prev.disabled=page===0;next.disabled=page===pages-1;add(pager,prev,txt((page+1)+' / '+pages),next);chart.append(pager);}
 }
 select.onchange=()=>{page=0;const saved=select.value===menu.all?'':select.value===menu.frequent?{mode:'frequent'}:select.value;Object.assign(stats,anCalendarFocusInfo(saved));onFocusChange?.(stats.focusKey||stats.field.value,saved);render();};render();
}
function anRenderAnalysisConditions(parent,stats){
 if((stats.type==='root-conditional'||!stats.compares?.length||stats.sections?.every(s=>s.effective==='outcomes'))&&!stats.conditions?.length)return;
 const section=$('div','rv-analysis-relations');
 if(stats.compares?.length&&!stats.sections?.every(s=>s.effective==='outcomes')){
  const line=$('div','rv-analysis-relation-summary');add(line,txt('When','rv-explorer-chip-label'),$('strong','',stats.compares.map(f=>f.name).join(' · ')));section.append(line);
 }
 for(const q of stats.conditions||[]){
  const line=$('div','rv-analysis-relation-summary');add(line,txt(anSequenceRelationLabel(q,stats.level),'rv-explorer-chip-label'),$('strong','',q.label+' = '+q.value));section.append(line);
 }
 if(stats.type==='root-sequence'&&stats.conditions.length){const line=$('div','rv-analysis-relation-summary rv-sequence-then-summary');add(line,txt('Then','rv-explorer-chip-label'),$('strong','',(stats.targetWeekday!=='Any day'?stats.targetWeekday+' · ':'')+stats.dimensions.map(f=>f.name).join(' · ')));section.append(line);}
 parent.append(section);
}
// Adapt already computed aggregates into view cases. No observations are recomputed.
function anCompactCases(stats){
 const conditional=stats.type==='root-conditional';
 return stats.sections.flatMap(section=>{
  const then=section.field.value,when=section.compare?.value||'',thenLabel=section.field.name,whenLabel=section.compare?.name||'';
  if(!conditional)return [{key:then,label:thenLabel,then,when,thenLabel,whenLabel,section}];
  if(stats.template)return [{key:section.focusKey,label:section.conditionLabel||section.title,then,when,thenLabel,whenLabel,section}];
  const groups=section.groups.length?section.groups:[{key:'empty',label:'No matching rows',n:0,total:0,counts:new Map()}];
  return groups.map(g=>{
   const key=JSON.stringify([then,when,g.key]),series=section.series.filter(v=>g.counts.has(v.key)).map(v=>({...v,count:g.counts.get(v.key)}));
   const title=whenLabel?(g.rootLabel?g.rootLabel+' · ':'')+'When '+whenLabel+' = '+(g.whenValue||g.label)+' → '+thenLabel:g.label+' → '+thenLabel;
   return {key,label:g.label,then,when,thenLabel,whenLabel,section:{...section,dataDates:g.dataDates||[],title,groups:[g],series,eligible:g.n,missingMeasure:g.total-g.n,rows:g.total,focusKey:key}};
  });
 });
}
function anCompactPoints(cases,outcome,metric,grouped,calendar){
 const keys=new Map();
 if(grouped){
  for(const item of cases)for(const g of item.section.groups)if(!keys.has(g.key))keys.set(g.key,g.label);
 }else keys.set('all','All matching rows');
 let buckets=[...keys].map(([key,label])=>({key,label}));
 anSortCalendarBuckets(buckets,calendar);
 return buckets.map(bucket=>({...bucket,points:cases.map(item=>{
  const g=grouped?item.section.groups.find(g=>g.key===bucket.key):item.section.groups[0];
  const n=g?.n||0,count=g?.counts.get(outcome)||0;
  return {key:item.key,n,count,value:n?(metric==='percent'?100*count/n:count):null,total:g?.total||0};
 })}));
}
function anCompactField(label,options,value,onchange,aria){
 const input=anSelect(options,value);input.setAttribute('aria-label',aria||label);input.disabled=options.length<2;input.onchange=()=>onchange(input.value);return anField(label,input);
}
const anCompactColors=['#38a3ff','#ffb323','#d088ff','#23dc99'];
function anRenderCompactCompare(parent,stats,items,outcome){
 const calendar=stats.template?.calendar,grouped=!!calendar||(stats.type!=='root-conditional'&&!stats.template?.summary&&items.some(x=>!x.section.group.all));
 const buckets=anCompactPoints(items,outcome,stats.metric,grouped,calendar);
 const metric=stats.metric,format=v=>v===null?'—':metric==='percent'?anPct(v):String(v);
 const allPoints=buckets.flatMap(b=>b.points),max=metric==='percent'?100:Math.max(1,...allPoints.map(p=>p.value??0)),color=k=>anCompactColors[items.findIndex(x=>x.key===k)%anCompactColors.length];
 if(!items.length||!buckets.length||!allPoints.some(p=>p.n)){parent.append(txt('No populated observations for this comparison.','rv-visual-empty'));return;}
 if(!grouped){
  const plot=$('div','rv-explorer-distribution rv-compact-compare-bars');
  for(const point of buckets[0].points){
   const item=items.find(x=>x.key===point.key),line=$('div','rv-explorer-dist-row'),head=$('div','rv-explorer-dist-head'),track=$('div','rv-explorer-dist-track'),fill=$('i'),label=$('span','',item.label),number=$('strong','',format(point.value));
   fill.style.background=color(point.key);fill.style.width=point.value===null?'0%':100*point.value/max+'%';
   track.title=point.n?point.count+' / '+point.n+' populated rows':'No populated rows';track.setAttribute('aria-label',item.label+' · '+format(point.value)+' · '+track.title);
   if(point.value===null)track.classList.add('rv-compact-no-data');else if(point.value===0)track.classList.add('rv-compact-zero');
   track.append(fill);add(head,label,number);add(line,head,track,txt(point.n?point.count+' / '+point.n+' populated rows':'n = 0','rv-template-sample'));plot.append(line);
  }
  parent.append(plot);return;
 }
 // A single grouped comparison chart. Chart pages bound the width for long histories.
 const graph=$('div','rv-compact-compare-graph'),pageSize=calendar==='Calendar month'&&items.length===1?12:Math.min(7,Math.max(1,Math.floor(24/items.length))),pages=Math.ceil(buckets.length/pageSize);let page=0;
 function draw(){
  graph.replaceChildren();
  const row=$('div','rv-compact-graph-row'),axis=$('div','rv-compact-graph-axis'),scroll=$('div','rv-compact-graph-scroll'),columns=$('div','rv-compact-graph-columns');
  const visible=buckets.slice(page*pageSize,(page+1)*pageSize);
  for(const tick of [max,max/2,0])axis.append(txt(format(metric==='count'?Number(tick.toFixed(1)):tick)));
  columns.style.gridTemplateColumns='repeat('+visible.length+',minmax('+Math.max(56,items.length*34)+'px,1fr))';
  for(const bucket of visible){
   const col=$('div','rv-compact-graph-column'),bars=$('div','rv-compact-graph-bars');bars.style.gridTemplateColumns='repeat('+items.length+',minmax(0,1fr))';
   for(const point of bucket.points){
    const item=items.find(x=>x.key===point.key),wrap=$('div','rv-compact-graph-point'),num=$('strong','',format(point.value)),track=$('div','rv-compact-graph-track'),fill=$('i');
    const detail=item.label+' · '+bucket.label+' · '+format(point.value)+' · '+(point.n?point.count+' / '+point.n+' populated rows':'No populated rows');
    fill.style.background=color(point.key);fill.style.height=point.value===null?'0%':100*point.value/max+'%';
    if(point.value===null)track.classList.add('rv-compact-no-data');else if(point.value===0)track.classList.add('rv-compact-zero');
    track.append(fill);anBarHover(parent,wrap,item,bucket.label,point.count,point.n);add(wrap,num,track,txt(point.n?point.count+'/'+point.n:'—','rv-compact-point-sample'));bars.append(wrap);
   }
   add(col,bars,txt(anCalendarBucketLabel(bucket.label,calendar),'rv-compact-graph-label'));columns.append(col);
  }
  scroll.append(columns);add(row,axis,scroll);graph.append(row);
  if(pages>1){const pager=$('div','rv-comparison-paging'),prev=btn('‹',()=>{page--;draw();}),next=btn('›',()=>{page++;draw();});prev.disabled=page===0;next.disabled=page===pages-1;add(pager,prev,txt((page+1)+' / '+pages),next);graph.append(pager);}
 }
 draw();parent.append(graph);
}
function anRenderCompactLinked(parent,stats,onFocusChange,onViewChange){
 const cases=anCompactCases(stats),conditional=stats.type==='root-conditional',view=anCompactViewState(stats.viewState);
 const card=$('section','rv-linked-section rv-compact-analysis'),toolbar=$('div','rv-compact-toolbar'),plot=$('div','rv-compact-plot');add(card,toolbar,plot);parent.append(card);
 if(!cases.length){anRenderDataPeriod(plot);plot.append(txt('No matching conditions.','rv-visual-empty'));return;}
 const distinct=(items,k,label)=>[...new Map(items.map(item=>[item[k],{value:item[k],label:item[label]||'Filtered rows'}])).values()];
 const notify=()=>{stats.viewState=anCompactViewState(view);onViewChange?.(stats.viewState);};
 function render(){
  toolbar.replaceChildren();plot.replaceChildren();
  const columns=distinct(cases,'then','thenLabel');
  if(!columns.some(x=>x.value===view.then))view.then=columns[0].value;
  const thenCases=cases.filter(x=>x.then===view.then),whens=distinct(thenCases,'when','whenLabel');
  if(!whens.some(x=>x.value===view.when))view.when=whens[0].value;
  const pair=conditional?thenCases.filter(x=>x.when===view.when):cases;
  const singlePool=conditional?pair:thenCases;
  if(!singlePool.some(x=>x.key===view.single))view.single=singlePool[0].key;
  const single=singlePool.find(x=>x.key===view.single);
  // Within the same When column, a comparison may also include other Then
  // columns. Their names remain explicit; no row counts are pooled.
  const comparisonPool=conditional?cases.filter(x=>x.when===view.when):cases;
  const mixedThen=conditional&&new Set(comparisonPool.map(x=>x.then)).size>1,caseLabel=x=>mixedThen?x.thenLabel+' · '+x.label:x.label;
  const canCompare=comparisonPool.length>=2;
  if(!canCompare)view.mode='single';
  view.cases=view.cases.filter(k=>comparisonPool.some(x=>x.key===k)).slice(0,4);
  if(!view.cases.length){
   const defaults=pair.length>=2?pair:[...pair,...comparisonPool.filter(x=>!pair.some(y=>y.key===x.key))];
   view.cases=defaults.slice(0,3).map(x=>x.key);
  }
  const redraw=()=>{render();notify();};
  if(canCompare){
   const modes=$('div','rv-compact-modes');
   for(const [mode,label] of [['single','Single View'],['compare','Compare']]){
    const b=btn(label,()=>{view.mode=mode;redraw();},'rv-compact-mode');b.setAttribute('aria-pressed',String(view.mode===mode));b.title=onViewChange&&!onViewChange.temporary?'This view will be the default when you save the analysis.':'View only; use Edit to change the saved default.';modes.append(b);
   }
   toolbar.append(modes);
  }
  const selectors=$('div','rv-compact-selectors');
  if(conditional||view.mode==='single'){
   if(columns.length>1||conditional)selectors.append(anCompactField(conditional?(view.mode==='compare'&&mixedThen?'Start with Then':'Then'):'Column',columns,view.then,v=>{view.then=v;view.single='';view.cases=[];redraw();},'Select Then column'));
   if(conditional&&whens.some(x=>x.value))selectors.append(anCompactField('When',whens,view.when,v=>{view.when=v;view.single='';view.cases=[];redraw();},'Select When column'));
  }
  if(view.mode==='single'&&conditional&&pair.length>1)selectors.append(anCompactField(view.when?'When value':'Root group',singlePool.map(x=>({value:x.key,label:x.label})),view.single,v=>{view.single=v;redraw();},'Select condition'));
  if(selectors.children.length)toolbar.append(selectors);
  if(view.mode==='single'){
   const head=$('div','rv-linked-section-head');add(head,$('h4','',single.section.title),$('span','rv-explorer-chart-badge',anVisualChartLabel(single.section)));plot.append(head);
   if(stats.chart==='donut'&&single.section.effective!=='donut')plot.append(txt('Distribution bars shown because values overlap or exceed the donut limit.','rv-analysis-notice'));
   if(stats.chart==='stacked'&&single.section.effective!=='stacked')plot.append(txt('Heatmap shown because values overlap or exceed the stacked-bar limit.','rv-analysis-notice'));
   anRenderComparison(plot,single.section,onFocusChange);return;
  }
  const selected=view.cases.map(k=>comparisonPool.find(x=>x.key===k)).map(x=>({...x,label:caseLabel(x)})),chips=$('div','rv-compact-cases'),choices=$('div','rv-compact-choice-row'),values=new Map();
  for(const item of selected)for(const v of item.section.series)if(!values.has(v.key))values.set(v.key,v.label);
  const calendar=stats.template?.calendar,allOutcomes=!!calendar;
  if(!values.has(view.outcome))view.outcome=allOutcomes?'':selected.find(x=>values.has(x.section.focusValue))?.section.focusValue||values.keys().next().value||'';
  const showAll=allOutcomes&&!view.outcome,menu=allOutcomes?anOutcomeMenu([...values].sort((a,b)=>a[1].localeCompare(b[1])).map(([key,label])=>({key,label})),false):null;
  for(const [i,item] of selected.entries()){
   const chip=$('div','rv-compact-case'),dot=$('i');if(showAll){dot.classList.add('rv-all-case-letter');dot.textContent=String.fromCharCode(65+i);}else dot.style.background=anCompactColors[i];const remove=btn('×',()=>{view.cases=view.cases.filter(k=>k!==item.key);redraw();},'rv-compact-remove');
   remove.disabled=selected.length<=1;remove.setAttribute('aria-label','Remove comparison '+item.label);add(chip,dot,txt(item.label,'rv-compact-case-label'),remove);chips.append(chip);
  }
  const remaining=comparisonPool.filter(x=>!view.cases.includes(x.key)),addCase=anSelect([{value:'',label:selected.length>=4?'4 selected · maximum':'Add comparison…'},...remaining.map(item=>({value:item.key,label:caseLabel(item)}))],'');
  addCase.setAttribute('aria-label','Add comparison condition');addCase.title='Compare up to four cases at a time. Remove a selected case to add another.';addCase.disabled=selected.length>=4||!remaining.length;addCase.onchange=()=>{if(addCase.value&&selected.length<4){view.cases.push(addCase.value);redraw();}};
  const choice=anSelect(menu?menu.options:[...values].sort((a,b)=>a[1].localeCompare(b[1])).map(([value,label])=>({value,label})),showAll?menu.all:view.outcome);choice.setAttribute('aria-label','Compare outcome');choice.disabled=!values.size;choice.onchange=()=>{view.outcome=menu&&choice.value===menu.all?'':choice.value;redraw();};
  add(choices,anField(conditional?'Compare conditions':'Compare columns',addCase),anField('Show outcome',choice));add(toolbar,chips,choices);
  const title=(conditional&&new Set(selected.map(x=>x.then)).size===1?selected[0].thenLabel+' · ':'')+ (showAll?'All Values':values.get(view.outcome)||'No recorded outcome');
  const head=$('div','rv-linked-section-head');add(head,$('h4','',title),$('span','rv-explorer-chart-badge','Grouped comparison'));plot.append(head);
  anRenderDataPeriod(plot,selected.flatMap(x=>x.section.dataDates||[]));
  if(!values.size){plot.append(txt('No matching populated observations for selected cases.','rv-visual-empty'));return;}
  if(showAll){
   const series=[...values].sort((a,b)=>a[1].localeCompare(b[1])).map(([key,label])=>({key,label}));
   anRenderCalendarDistribution(plot,selected.map(x=>({label:x.label,groups:x.section.groups})),series,stats.metric,calendar,selected[0]?.section.colors,true);
  }else anRenderCompactCompare(plot,stats,selected,view.outcome);
  plot.append(txt('Each bar uses its own populated rows. — = no data.','rv-root-muted'));
 }
 render();
}
function anRenderRootLinked(parent,stats,onFocusChange=null,onViewChange=null){
 if(stats.type==='root-sequence'){
  // Historical definitions keep their original display semantics.
  const sections=$('div','rv-linked-sections');
  for(const section of stats.sections){
   const card=$('section','rv-linked-section'),head=$('div','rv-linked-section-head');
   add(head,$('h4','',section.title),$('span','rv-explorer-chart-badge',anVisualChartLabel(section)));card.append(head);anRenderComparison(card,section,onFocusChange);sections.append(card);
  }
  parent.append(sections);
 }else anRenderCompactLinked(parent,stats,onFocusChange,onViewChange);
 const foot=$('div','rv-linked-footer'),coverage=$('div','rv-comparison-coverage');
 for(const [label,value] of [['Matching rows',stats.rows],['Root rows',stats.rootRows],['Source rows',stats.sourceRows]]){const item=$('span');add(item,$('strong','',String(value)),txt(label,'rv-comparison-coverage-label'));coverage.append(item);}
 foot.append(coverage);
 if(stats.rootExcluded)foot.append(txt(stats.rootExcluded+' source rows excluded: missing or non-single Root.'));
 if(stats.compares?.length){
  for(const g of stats.comparisons||[])if(g.missingCompare)foot.append(txt(g.missingCompare+' rows excluded only from comparisons by '+g.compare.name+': empty cell.'));
  if(stats.multiGroup)foot.append(txt('Multiple comparison values: one observation may belong to multiple groups; coverage counts unique rows.'));
 }
 if(stats.sequence){
  const q=stats.sequence;
  foot.append(txt(stats.rows+' / '+stats.candidateRows+' target observations satisfy all conditions.'));
  if(!stats.candidateRows)foot.append(txt('No target observations match '+(stats.targetWeekday!=='Any day'?stats.targetWeekday+' by record date, ':'')+'the selected Root scope and date range.','rv-analysis-notice'));
  if(q.missingHistory)foot.append(txt(q.missingHistory+' target rows excluded: missing earlier calendar-date observations.'));
  if(q.notEarlier)foot.append(txt(q.notEarlier+' targets excluded: selected weekday is not earlier in the same week.'));
  if(q.notMatched)foot.append(txt(q.notMatched+' targets did not satisfy all recorded conditions.'));
  foot.append(txt('Earlier conditions use exact calendar dates in the same source; all conditions on a date must match one row. Date range applies to targets.'));
 }
 const calendar=stats.template?.calendar==='Weekday'?'calendar weekday':stats.template?.calendar==='Week of month'?'week-of-month group':stats.template?.calendar==='Calendar month'?'calendar month':'';
 const within=stats.type==='root-conditional'&&stats.template?(calendar?'each '+calendar+' within its condition group':'each condition group'):stats.compares?.length?'each When group':calendar?'each '+calendar:stats.template?.summary||stats.combined?'all selected rows':'each Root';
 foot.append(txt(stats.metric==='percent'?'Frequency = rows containing each value ÷ populated rows for that column in '+within+'.':'Count = rows containing each value for that column in '+within+' (once per row).'));
 foot.append(txt('n = populated rows for this column in '+within+'. Empty cells affect only their own column.'));
 if(stats.filters.length)foot.append(txt('Target filters select whole rows; all values in those rows remain eligible.'));
 parent.append(foot);
}

// Period changes recompute the same analysis from its original rows. Keep
// temporary active Then/When, compare cases and selected values across modes.
function anRenderTimeAwareLinked(parent,stats,config,recompute,onFocusChange=null,onViewChange=null,onPeriodChange=null){
 if(!stats.template?.behavior){anRenderRootLinked(parent,stats,onFocusChange,onViewChange);return;}
 const state={...anNormalizeBehavior(config),focusValues:{...(config.focusValues||{})},viewState:anCompactViewState(config.viewState)};
 const bar=$('div','rv-time-behavior-toolbar'),modes=$('div','rv-time-behavior-modes'),hint=txt('','rv-time-behavior-hint'),body=$('div','rv-time-behavior-body'),error=txt('','rv-analysis-notice');
 modes.setAttribute('role','group');modes.setAttribute('aria-label','Time Behavior period');error.hidden=true;
 add(bar,modes,hint);add(parent,bar,error,body);
 let current=stats,pending=false;
 const updateFocus=(key,value)=>{state.focusValues[key]=value;onFocusChange?.(key,value);};
 const updateView=view=>{state.viewState=view;onViewChange?.(view);};
 updateFocus.temporary=!onFocusChange;updateView.temporary=!onViewChange;
 function drawPeriod(){
  modes.replaceChildren();const available=anBehaviorOptions(state.level);
  for(const option of anBehaviorPeriods){
   const button=btn(option.label,async()=>{
    if(pending||state.behaviorPeriod===option.value||!available.includes(option))return;
    pending=true;error.hidden=true;drawPeriod();
    const nextConfig={...state,behaviorPeriod:option.value};
    try{
     const next=recompute(nextConfig);
     if(onPeriodChange&&await onPeriodChange(option.value)===false)throw Error('Could not save the period.');
     state.behaviorPeriod=option.value;current=next;renderPlot();
    }catch(e){error.textContent=e.message;error.hidden=false;}
    finally{pending=false;drawPeriod();}
   },'rv-compact-mode');
   button.setAttribute('aria-pressed',String(state.behaviorPeriod===option.value));button.disabled=pending||!available.includes(option);
   button.title=available.includes(option)?option.hint:'Requires finer observation dates';modes.append(button);
  }
  hint.textContent=current.template.hint+(state.level!=='Daily'?' · Uses observation start dates':'');
 }
 function renderPlot(){body.replaceChildren();anRenderRootLinked(body,current,updateFocus,updateView);}
 drawPeriod();renderPlot();
}

function anIndividualSummary(rows,column){
 const counts=anStats(rows,column),total=rows.length,filled=counts.n;
 return {total,filled,empty:total-filled,coverage:total?filled/total*100:null,items:counts.items||[]};
}
function anGroupChoices(level){
 return {
  weekly:level==='Daily'?['Weekday','Weekday occurrence','ISO week']:level==='Weekly'?['Calendar week']:[],
  monthly:level==='Daily'?['Calendar month','Month','Week of month','Year']:level==='Weekly'?['Calendar month','Month','Year']:['Calendar month','Month','Quarter','Year']
 };
}
function anIndividualGroups(rows,column,group){
 const buckets=new Map();
 for(const r of rows){const key=anGroup(r,group);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(r);}
 let names=anGroupNames(group);
 if(group==='Weekday occurrence')names=anDayNames.slice(1).concat(anDayNames[0]).flatMap(day=>[1,2,3,4,5].map(n=>day+' #'+n)).filter(name=>buckets.has(name));
 names=names||[...buckets.keys()].sort();
 return names.map(name=>({name,...anIndividualSummary(buckets.get(name)||[],column)}));
}
function anPct(value){return value===null?'—':Number(value.toFixed(1))+'%';}
function anGroupLabel(group){
 return {'Weekday':'Day of week','Weekday occurrence':'Nth weekday of month','ISO week':'ISO week','Calendar week':'Week starting Monday','Calendar month':'Calendar month','Month':'Month of year','Week of month':'7-day blocks of month','Quarter':'Quarter','Year':'Year'}[group]||group;
}
// Visual Analytics: stable, read-only measures. Frequencies are per populated row.
function anVisualSeries(rows,column,group,value){
 return anIndividualGroups(rows,column,group).map(g=>{
  const count=g.items.find(x=>anNorm(x.label)===anNorm(value))?.count||0;
  return {label:g.name,count,filled:g.filled,total:g.total,pct:g.filled?100*count/g.filled:null};
 });
}
function anVisualPeak(series){
 const populated=series.filter(x=>x.pct!==null);if(!populated.length)return null;
 const max=Math.max(...populated.map(x=>x.pct));const ties=populated.filter(x=>x.pct===max).sort((a,b)=>b.filled-a.filled||a.label.localeCompare(b.label));
 return {point:ties[0],ties};
}
function anVisualDonut(summary,column){
 return column.mode==='single'&&summary.filled>0&&summary.items.reduce((n,x)=>n+x.count,0)===summary.filled;
}
function anVisualTimeline(series,group){
 // Keep unobserved periods as gaps instead of joining them with a fabricated trend.
 if(!series.length||!['Calendar month','Calendar week','ISO week','Quarter','Year'].includes(group))return series;
 const index=label=>{
  if(group==='Calendar month'){const [y,m]=label.split('-').map(Number);return y*12+m-1;}
  if(group==='Quarter'){const [y,q]=label.split('-Q').map(Number);return y*4+q-1;}
  if(group==='Year')return Number(label);
  if(group==='ISO week'){const [y,w]=label.split('-W').map(Number);return Math.round((date(plus(monday(String(y).padStart(4,'0')+'-01-04'),(w-1)*7))-date('1970-01-05'))/604800000);}
  return Math.round((date(label)-date('1970-01-05'))/604800000);
 };
 const labelOf=i=>{
  if(group==='Calendar month')return String(Math.floor(i/12)).padStart(4,'0')+'-'+String(i%12+1).padStart(2,'0');
  if(group==='Quarter')return String(Math.floor(i/4)).padStart(4,'0')+'-Q'+(i%4+1);
  if(group==='Year')return String(i).padStart(4,'0');
  // Mondays at noon are rounded to the start of the corresponding seven-day index.
  const start=plus('1970-01-05',i*7);return group==='ISO week'?anCalendarInfo(start).isoWeekKey:start;
 };
 const map=new Map(series.map(x=>[index(x.label),x])),ids=[...map.keys()].sort((a,b)=>a-b),first=ids[0],last=ids.at(-1);
 if(!Number.isFinite(first)||!Number.isFinite(last))return series;
 // Preserve gaps even for exceptionally long histories without allocating thousands of empty periods.
 if(last-first>720){const out=[];for(let i=0;i<ids.length;i++){if(i&&ids[i]-ids[i-1]>1)out.push({label:labelOf(ids[i-1]+1),count:0,filled:0,total:0,pct:null});out.push(map.get(ids[i]));}return out;}
 const out=[];for(let i=first;i<=last;i++)out.push(map.get(i)||{label:labelOf(i),count:0,filled:0,total:0,pct:null});return out;
}
const anChartColors=['#35c98a','#e9b966','#a994df','#54bacc','#d9839b','#84a7cd','#8ab9a1','#babc8a'];
function anChartColor(i){return anChartColors[i%anChartColors.length];}
function anSelect(values,value,fn){
 const e=$('select','rv-input');for(const v of values){const o=$('option','',typeof v==='string'?v:v.label);o.value=typeof v==='string'?v:v.value;e.append(o);}
 e.value=value;if(fn)e.onchange=()=>fn(e.value);return e;
}
function anInput(value,placeholder,type='text'){
 const e=$('input','rv-input');e.type=type;e.value=value??'';e.placeholder=placeholder||'';e.autocomplete='off';return e;
}
function anField(label,el){const wrap=$('label','rv-an-field');add(wrap,txt(label,'rv-an-label'),el);return wrap;}
function anDateLabel(level,d){return level==='Weekly'?d+' — '+plus(d,6):level==='Monthly'?d.slice(0,7):d;}
function anRenderStats(parent,k,rows,title){
 const section=$('section','rv-an-panel'),st=anStats(rows,k);add(section,$('h3','rv-an-heading',title),txt(st.n+' recorded · '+(rows.length-st.n)+' empty cells'));
 if(!st.n){section.append(txt('No recorded values for this column.','rv-empty'));parent.append(section);return;}
 if(k.type==='Number'){
  const cards=$('div','rv-an-metrics');
  for(const [label,v] of [['Average',st.mean],['Minimum',st.min],['Maximum',st.max]]){const card=$('div','rv-an-metric');add(card,txt(label),$('strong','',v===null?'—':Number(v.toFixed(2)).toLocaleString()+(k.unit?' '+k.unit:'')));cards.append(card);}section.append(cards);
 }else if(k.type==='Text'){section.append(txt('Text observations are listed, not scored.'));for(const v of st.text)section.append(txt(v,'rv-an-text'));}
 else{
  for(const item of st.items){const line=$('div','rv-an-stat'),head=$('div','rv-row'),pct=item.count/st.n*100,track=$('div','rv-an-track'),fill=$('div','rv-an-fill');fill.style.width=pct+'%';track.append(fill);add(head,txt(item.label,'rv-grow'),txt(item.count+'/'+st.n+' · '+pct.toFixed(1)+'%'));add(line,head,track);section.append(line);}
  if(k.type==='Multiple Values')section.append(txt('Share of populated rows containing each value; percentages can exceed 100% in total.'));
 }
 parent.append(section);
}
const anUi={calendarView:{},statsField:'',tab:'Profiles',asset:'',level:'Daily',day:null,scope:'Full Day',key:'',statsLevel:'Daily',statsScope:'Full Day',statsView:'Combined',from:'',to:'',statsAsset:'',weekday:'All days',conditions:[]};
const recordUi={level:"Daily",range:"All Time",from:"",to:"",search:"",filters:[],asc:false,page:0,context:null,archived:false,overview:"Dashboard"};
const individualUi={range:"All Time",weekGroup:"Weekday",monthGroup:"Calendar month",expanded:false,focus:""};
const overviewSource={profileId:null,categoryId:null};
const explorerUi={source:null,draft:null,editId:null,savedSignature:null,collapsed:false};
function showAnalytics(start,host=null){
 const store=anProfileStore();let a=anProfileData(store.profiles.find(x=>x.id===store.activeId));if(start){anUi.asset=start.asset||anUi.asset;anUi.day=start.day||today();anUi.level=start.level||'Daily';anUi.tab='Profiles';anUi.scope='Full Day';}
 if(!anValidDate(anUi.day))anUi.day=today();if(!anLevels.includes(anUi.level))anUi.level='Daily';
 const p=host?$('div','rv-an-page'):newOverlay('Analytics'),profileBar=$('section','rv-custom-profiles'),nav=$('div','rv-an-nav'),assetBar=$('section','rv-an-assets'),body=$('div','rv-an-body'),feedback=txt('','rv-an-feedback');
 if(host){const actions=$('div','rv-tools');if(window.byobModuleOptions)actions.append(window.byobModuleOptions('analytics'));p.append(header('Analytics','Market profiles, statistics & research · Global',actions));host.append(p);}
 p.classList.add('rv-an-overlay');feedback.setAttribute('role','status');add(p,nav,profileBar,assetBar,feedback,body);
 let busy=false,interceptKeyClick=null,interceptKeyPointer=null,visualCleanups=[],recentAnalysisId=null;
 p.addEventListener('pointerdown',e=>interceptKeyPointer?.(e),true);
 p.addEventListener('click',e=>interceptKeyClick?.(e),true);
 async function commit(mutate){
  if(busy)return false;busy=true;body.inert=true;nav.inert=true;profileBar.inert=true;assetBar.inert=true;p.dataset.analyticsSaving='1';const close=p.querySelector('.rv-overlay-header .rv-btn');if(close)close.disabled=true;feedback.textContent='Saving…';let snapshot,wordsSnapshot;
  try{await flush();snapshot=clone(a);wordsSnapshot=clone(store.sharedWords);mutate();await save();feedback.textContent='Saved locally';return true;}
  catch(e){if(snapshot){for(const k of Object.keys(a))delete a[k];Object.assign(a,snapshot);store.sharedWords=wordsSnapshot;clearTimeout(timer);dirty=false;lastSave=Promise.resolve();}feedback.textContent='Unable to save: '+e.message;return false;}
  finally{busy=false;body.inert=false;nav.inert=false;profileBar.inert=false;assetBar.inert=false;delete p.dataset.analyticsSaving;if(close)close.disabled=false;}
 }
 async function commitProfiles(mutate){
  if(busy)return false;busy=true;profileBar.inert=nav.inert=body.inert=assetBar.inert=true;p.dataset.analyticsSaving='1';feedback.textContent='Saving…';let snapshot,legacySnapshot;
  try{await flush();snapshot=clone(store);legacySnapshot=clone(anStore());mutate();anInitAssets(store);await save();feedback.textContent='Saved locally';return true;}
  catch(e){if(snapshot){for(const k of Object.keys(store))delete store[k];Object.assign(store,snapshot);db.analyticsV1=legacySnapshot;clearTimeout(timer);dirty=false;lastSave=Promise.resolve();}feedback.textContent='Unable to save: '+e.message;return false;}
  finally{busy=false;profileBar.inert=nav.inert=body.inert=assetBar.inert=false;delete p.dataset.analyticsSaving;}
 }
 let managing=false,editingProfile=null,assetPopup=false,assetRename=null;
 function resetProfileUi(){assetPopup=false;assetRename=null;Object.assign(individualUi,{range:'All Time',weekGroup:'Weekday',monthGroup:'Calendar month',expanded:false,focus:''});Object.assign(anUi,{tab:anUi.tab,asset:'',level:anUi.level,day:anUi.day,scope:'Full Day',key:'',statsLevel:'Daily',statsField:'',statsScope:'Full Day',statsView:'Combined',from:'',to:'',statsAsset:'',weekday:'All days',conditions:[]});}
 function activeProfile(){return store.profiles.find(x=>x.id===store.activeId);}
 function sourceCategories(profile){
  return (profile?.assetState?.enabled||[]).map(id=>store.assetLibrary.find(x=>x.id===id)).filter(Boolean);
 }
 function selectedOverviewSource(){
  const live=store.profiles;
  const profile=live.find(pr=>pr.id===overviewSource.profileId)||activeProfile()||live[0];
  const cats=sourceCategories(profile);
  const category=cats.find(c=>c.id===overviewSource.categoryId&&overviewSource.profileId===profile?.id)||cats.find(c=>c.id===profile?.assetState?.lastId)||cats[0];
  overviewSource.profileId=profile?.id||null;overviewSource.categoryId=category?.id||null;
  return {profile,category,data:anProfileData(profile)};
 }
 function openOverviewSource(anchor){
  const current=selectedOverviewSource(),dialog=$('dialog','rv-asset-dialog rv-visual-source-dialog'),heading=$('div','rv-visual-source-head');
  const close=()=>{if(dialog.open)dialog.close();dialog.remove();if(anchor.isConnected)anchor.focus();};
  const x=btn('×',close,'rv-col-close');x.setAttribute('aria-label','Close');
  add(heading,$('h3','','Statistics source'),x);dialog.append(heading);
  const live=store.profiles;
  const profile=anSelect(live.map(pr=>({label:pr.name,value:pr.id})),current.profile?.id||''),category=anSelect([],current.category?.id||'');
  profile.setAttribute('aria-label','Overview profile');category.setAttribute('aria-label','Overview category');
  function fill(preferred){const pr=live.find(x=>x.id===profile.value),cats=sourceCategories(pr);category.replaceChildren();
   for(const c of cats){const opt=$('option','',c.name);opt.value=c.id;category.append(opt);}if(!cats.length){const opt=$('option','','No categories');opt.value='';category.append(opt);}category.value=cats.some(x=>x.id===preferred)?preferred:cats.find(x=>x.id===pr?.assetState?.lastId)?.id||cats[0]?.id||'';category.disabled=!cats.length;
  }
  fill(current.category?.id);profile.onchange=()=>fill('');
  add(dialog,anField('Profile',profile),anField('Category',category));
  const actions=$('div','rv-col-dialog-actions'),apply=btn('Apply',()=>{
   const changedSource=overviewSource.profileId!==profile.value||overviewSource.categoryId!==category.value;
   overviewSource.profileId=profile.value;overviewSource.categoryId=category.value||null;
   if(changedSource){anUi.statsField='';anUi.conditions=[];individualUi.focus='';individualUi.expanded=false;}
   close();draw();
  },'rv-primary');add(actions,btn('Cancel',close),apply);dialog.append(actions);
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('close',()=>dialog.remove());
  p.append(dialog);dialog.showModal();profile.focus();
 }
 async function selectProfile(id){
  if(id===store.activeId)return;
  if(await commitProfiles(()=>{store.activeId=id;})){resetProfileUi();editingProfile=null;draw();}
  else draw();
 }
 function profileNameEditor(parent,id){
  const previous=id==='new'?null:store.profiles.find(x=>x.id===id);
  if(id!=='new'&&!previous)return;
  const form=$('form','rv-profile-form'),input=anInput(previous?.name||'','Type profile name…'),err=txt('','rv-profile-error'),actions=$('div','rv-tools');
  const title=$('h3','rv-profile-popup-title',previous?'Rename profile':'New profile');
  input.maxLength=100;input.setAttribute('aria-label','Profile name');
  const submit=$('button','rv-btn rv-primary',previous?'Save name':'Create profile');submit.type='submit';
  const cancel=btn('Cancel',()=>{editingProfile=null;draw();});
  add(actions,cancel,submit);add(form,title,anField('Profile name',input),err,actions);parent.append(form);
  form.onsubmit=async e=>{
   e.preventDefault();if(busy)return;const n=anClean(input.value);
   if(!n||n.length>100){err.textContent='Enter a name (1–100 characters).';return;}
   if(store.profiles.some(x=>x.id!==previous?.id&&anNorm(x.name)===anNorm(n))){err.textContent='A profile with this name already exists.';return;}
   if(await commitProfiles(()=>{if(previous)previous.name=n;else{const id=uid();store.profiles.push({id,name:n,archived:false,data:anNewProfileData(),assetState:{enabled:[],lastId:null}});store.activeId=id;}})){
    if(!previous)resetProfileUi();editingProfile=null;draw();
   }else {const draft=input.value;draw();const next=profileBar.querySelector('.rv-profile-form input');if(next){next.value=draft;next.focus();}const message=profileBar.querySelector('.rv-profile-error');if(message)message.textContent=feedback.textContent;}
  };
  input.focus();
 }
 function renderProfileBar(){
  profileBar.replaceChildren();const active=activeProfile(),live=store.profiles;
  const head=$('div','rv-profile-toolbar'),actions=$('div','rv-profile-actions'),tabs=$('div','rv-profile-tabs');
  const create=btn('+ Profile',()=>{editingProfile=editingProfile==='new'?null:'new';managing=false;draw();},'rv-profile-add');
  create.setAttribute('aria-expanded',String(editingProfile==='new'));
  const manage=btn('',()=>{managing=!managing;editingProfile=null;draw();},'rv-profile-settings');
  manage.setAttribute('aria-label','Manage');manage.title='Manage profiles';manage.setAttribute('aria-expanded',String(managing));
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'17',height:'17',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
  for(const d of ['M4 6h16M4 12h16M4 18h16','M8 4v4M16 10v4M10 16v4']){const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);svg.append(path);}manage.append(svg);
  add(actions,create,manage);add(head,tabs,actions);profileBar.append(head);
  for(const pr of live){const b=btn(pr.name,()=>selectProfile(pr.id),pr.id===active?.id?'rv-active':'');b.setAttribute('aria-pressed',String(pr.id===active?.id));tabs.append(b);}
  if(!active&&!editingProfile){const empty=$('div','rv-profile-empty');add(empty,$('h3','','Create your first profile'),txt('Create a reusable research space for any category.'),btn('+ Create Profile',()=>{editingProfile='new';draw();},'rv-primary'));profileBar.append(empty);}
  const popup=$('div','rv-profile-popup');
  if(managing){
   const list=$('div','rv-profile-manage');
   list.append($('h3','rv-profile-popup-title','Manage profiles'));
   for(const pr of live){
    const row=$('div','rv-profile-item'),counts=anProfileCounts(pr),label=$('div','rv-grow');
    add(label,$('strong','',pr.name),txt(counts.columns+' columns · '+counts.records+' records'));
    const controls=$('div','rv-tools');add(controls,btn('Rename',()=>{editingProfile=pr.id;draw();}));
    const remove=btn('Delete',async()=>{
     if(busy)return;
     const id=pr.id,wasActive=store.activeId===id;
     const message='Permanently delete “'+pr.name+'”?\n\n'+counts.columns+' columns · '+counts.records+' records · '+counts.analyses+' saved analyses\n\nThis removes all data and drafts in this profile. Other profiles and shared categories will stay. This cannot be undone.';
     const ok=await reviewConfirm('Delete profile',message,'Delete profile',async()=>{
      if(!await commitProfiles(()=>anDeleteProfile(store,id)))throw Error(feedback.textContent.replace(/^Unable to save:\s*/,''));
     },host||root);
     if(ok){
      if(wasActive)resetProfileUi();
      if(overviewSource.profileId===id){overviewSource.profileId=null;overviewSource.categoryId=null;}
      // A draft for a deleted profile should never be attached to a new profile.
      if(explorerUi.source){let source;try{source=JSON.parse(explorerUi.source);}catch{}if(source?.[0]===id)Object.assign(explorerUi,{source:null,draft:null,editId:null,savedSignature:null,collapsed:false});}
      for(const key of Object.keys(anUi.calendarView)){let source;try{source=JSON.parse(key);}catch{}if(source?.[0]===id)delete anUi.calendarView[key];}
      editingProfile=null;
      if(!store.profiles.length)managing=false;
     }
     draw();
    },'rv-danger rv-profile-delete');remove.setAttribute('aria-label','Delete profile '+pr.name);controls.append(remove);
    add(row,label,controls);list.append(row);
   }
   if(!live.length)list.append(txt('No profiles yet.'));
   popup.append(list);
  }
  if(managing||editingProfile)profileBar.append(popup);
  if(editingProfile)profileNameEditor(popup,editingProfile);
 }
  p.addEventListener('pointerdown',e=>{
  if(!busy&&(managing||editingProfile)&&!profileBar.contains(e.target)){
   managing=false;editingProfile=null;renderProfileBar();
  }
  });
  profileBar.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!busy&&(managing||editingProfile)){
   e.preventDefault();e.stopPropagation();managing=false;editingProfile=null;renderProfileBar();
   profileBar.querySelector('.rv-profile-add')?.focus();
  }
  });
  function assets(){return (activeProfile()?.assetState?.enabled||[]).map(id=>store.assetLibrary.find(x=>x.id===id)?.name).filter(Boolean);}
 function syncAsset(){
  const state=activeProfile()?.assetState;
  const entry=store.assetLibrary.find(x=>x.id===state?.lastId);
  anUi.asset=entry?.name||'';anUi.statsAsset=anUi.asset;
 }
 async function updateAssets(fn){const ok=await commitProfiles(fn);draw();return ok;}
 function renderAssets(){
  assetBar.replaceChildren();const pr=activeProfile();assetBar.hidden=!pr;if(!pr)return;
  const state=pr.assetState,head=$('div','rv-assets-toolbar'),tabs=$('div','rv-assets-tabs'),controls=$('div','rv-profile-actions');
  tabs.append(txt('CATEGORIES','rv-an-label'));
  for(const id of state.enabled){
   const entry=store.assetLibrary.find(x=>x.id===id);if(!entry)continue;
   const b=btn(entry.name,async()=>{if(state.lastId===id)return;assetPopup=false;assetRename=null;anUi.key='';anUi.statsField='';anUi.conditions=[];individualUi.focus='';individualUi.expanded=false;await updateAssets(()=>state.lastId=id);});
   b.setAttribute('aria-pressed',String(state.lastId===id));tabs.append(b);
  }
  const open=btn('+ Category',()=>{assetPopup=!assetPopup;assetRename=null;renderAssets();},'rv-asset-add');open.setAttribute('aria-expanded',String(assetPopup));
  const manage=btn('⋯',()=>{assetPopup=!assetPopup;assetRename=null;renderAssets();},'rv-asset-manage');manage.title='Manage categories';manage.setAttribute('aria-label','Manage categories');manage.setAttribute('aria-expanded',String(assetPopup));
  add(controls,open,manage);add(head,tabs,controls);assetBar.append(head);
  if(!assetPopup)return;
  const popup=$('div','rv-assets-popup'),form=$('form','rv-profile-form'),input=anInput('','Type your category…'),err=txt('','rv-profile-error');
  input.maxLength=100;input.setAttribute('aria-label','Category name');
  const submit=$('button','rv-btn rv-primary',assetRename?'Save name':'Add category');submit.type='submit';
  const renaming=store.assetLibrary.find(x=>x.id===assetRename);if(renaming)input.value=renaming.name;
  add(form,$('h3','rv-profile-popup-title',renaming?'Rename shared category':'Add or enable category'),input,err,submit);if(renaming)form.insertBefore(txt('Applies to all Analytics profiles. Existing observations are retained.'),input);
  if(renaming)form.append(btn('Cancel rename',()=>{assetRename=null;renderAssets();}));
  form.onsubmit=async e=>{
   e.preventDefault();if(busy)return;let n;try{n=anCategoryName(input.value);}catch(e){err.textContent=e.message;return;}
   const existing=store.assetLibrary.find(x=>anNorm(x.name)===anNorm(n));
   if(renaming&&existing&&existing.id!==renaming.id){err.textContent='A category with this name already exists.';return;}
   const ok=await updateAssets(()=>{
    if(renaming){anRenameAsset(store,renaming.id,n);return;}
    let entry=existing;
    if(!entry){entry={id:uid(),name:n};store.assetLibrary.push(entry);}
    if(!state.enabled.includes(entry.id))state.enabled.push(entry.id);
    state.lastId=entry.id;
   });
   if(ok){assetRename=null;assetPopup=false;draw();}
  };
  popup.append(form);
  if(store.assetLibrary.length)popup.append(txt('SHARED LIBRARY','rv-an-label'));
  for(const entry of store.assetLibrary){
   const enabled=state.enabled.includes(entry.id),row=$('div','rv-asset-library-item'),label=$('div','rv-grow');
   add(label,$('strong','',entry.name),txt(enabled?'Visible in this profile':'Not shown in this profile'));
   const toggle=btn(enabled?'Hide':'Enable',async()=>{
    await updateAssets(()=>{
     if(enabled){state.enabled=state.enabled.filter(id=>id!==entry.id);if(state.lastId===entry.id)state.lastId=state.enabled[0]||null;}
     else {state.enabled.push(entry.id);state.lastId=entry.id;}
    });
   },enabled?'':'rv-asset-enable');
   const rename=btn('Rename',()=>{assetRename=entry.id;renderAssets();});
   add(row,label,toggle,rename);popup.append(row);
  }
  assetBar.append(popup);
  if(renaming)input.focus();
 }
 p.addEventListener('pointerdown',e=>{if(!busy&&assetPopup&&!assetBar.contains(e.target)){assetPopup=false;assetRename=null;renderAssets();}});
 assetBar.addEventListener('keydown',e=>{if(e.key==='Escape'&&assetPopup&&!busy){e.preventDefault();e.stopPropagation();assetPopup=false;assetRename=null;renderAssets();assetBar.querySelector('.rv-asset-add')?.focus();}});

 // Legacy session records remain stored; the new editor always writes full-day observations.
 function draw(){
  if(!p.isConnected||busy)return;
  for(const cleanup of visualCleanups.splice(0))cleanup();
  interceptKeyClick=interceptKeyPointer=null;nav.replaceChildren();body.replaceChildren();a=anProfileData(activeProfile());
  if(!a&&['Builder','Overview'].includes(anUi.tab)&&!store.profiles.length)anUi.tab='Profiles';
  const isOverview=['Builder','Overview'].includes(anUi.tab);
  nav.hidden=!a&&!isOverview;body.hidden=!a&&!isOverview;
  if(isOverview){managing=false;editingProfile=null;assetPopup=false;assetRename=null;profileBar.replaceChildren();assetBar.replaceChildren();profileBar.hidden=true;assetBar.hidden=true;}
  else{profileBar.hidden=false;renderProfileBar();assetBar.hidden=!a;if(a){syncAsset();renderAssets();}else assetBar.replaceChildren();}
  feedback.hidden=isOverview&&!feedback.textContent.startsWith('Unable');
  p.dataset.view=isOverview?anUi.tab.toLowerCase():'entry';
  if(!a&&!isOverview)return;
  anUi.scope='Full Day';anUi.statsScope='Full Day';for(const q of anUi.conditions)q.scope='Full Day';
  if(a&&!a.keys.some(k=>k.id===anUi.key))anUi.key='';
  for(const [t,label] of [['Profiles','Entry'],['Records','Records'],['Builder','Builder'],['Overview','Overview']]){const b=btn(label,()=>{if(t==='Records'&&anUi.tab!=='Records'&&recordUi.context===null)recordUi.level=anUi.level;anUi.tab=t;draw();},'rv-an-section-tab');b.setAttribute('aria-pressed',String(t===anUi.tab));nav.append(b);}
  if(isOverview){if(anUi.tab==='Builder')builderPage();else overviewPage();return;}
  if(!anUi.asset){body.append(txt('Add a category or enable one from the shared library to start.','rv-empty'));return;}if(anUi.tab==='Profiles')profiles();else recordsPage();
 }

 
 function profiles(){
  const calendar=$('section','rv-cal'),toolbar=$('div','rv-cal-toolbar'),modes=$('div','rv-cal-modes'),navigation=$('div','rv-cal-navigation');
  const info=anCalendarInfo(anUi.day),categoryId=activeProfile().assetState.lastId;
  const binding=anCalendarBinding(a,categoryId,anUi.level);
  const viewKey=JSON.stringify([activeProfile().id,categoryId,anUi.level]);
  const weekEntry=anUi.level==='Daily'&&(anUi.calendarView[viewKey]|| (binding?'week':'day'))==='week';
  const isVisibleDate=day=>weekEntry?day>=info.weekStart&&day<=info.weekEnd:day===anAnchor(anUi.level,anUi.day);
  function choose(level,day){if(!anLevels.includes(level)||!anValidDate(day))return;anUi.level=level;anUi.day=day;anUi.scope='Full Day';draw();}
  function step(delta){const d=weekEntry?plus(anUi.day,delta*7):anCalendarShift(anUi.level,anUi.day,delta);if(anValidDate(d))choose(anUi.level,d);}
  for(const l of anLevels){
   const b=btn(l,()=>choose(l,anUi.day),'rv-cal-mode');b.setAttribute('aria-pressed',String(l===anUi.level));modes.append(b);
  }
  const back=btn('‹',()=>step(-1),'rv-cal-arrow'),next=btn('›',()=>step(1),'rv-cal-arrow');
  back.title=weekEntry?'Previous week':'Previous '+anUi.level.toLowerCase()+' period';next.title=weekEntry?'Next week':'Next '+anUi.level.toLowerCase()+' period';
  back.setAttribute('aria-label',back.title);next.setAttribute('aria-label',next.title);
  const when=anInput(anUi.day,'','date');when.classList.add('rv-cal-date');when.setAttribute('aria-label','Jump to date');when.title='Jump to any date, month or year';
  when.min='0001-01-01';when.max='9999-12-31';
  when.onchange=()=>{if(anValidDate(when.value))choose(anUi.level,when.value);else when.value=anUi.day;};
  if(anUi.level==='Daily'){const view=$('div','rv-cal-modes rv-entry-mode');for(const [v,label] of [['day','Day'],['week','Week']]){const b=btn(label,()=>{anUi.calendarView[viewKey]=v;draw();},'rv-cal-mode');b.setAttribute('aria-pressed',String(v===(weekEntry?'week':'day')));b.title='Daily observations · '+label+' view';view.append(b);}navigation.append(view);}
  add(navigation,back,when,next,btn('Today',()=>choose(anUi.level,today()),'rv-cal-today'));
  add(toolbar,modes,navigation);calendar.append(toolbar);
  body.append(calendar);
  const section=$('section','rv-an-panel'),r=anRecord(a,anUi.level,anUi.day,anUi.asset,anUi.scope);
  const periodTitle=anCalendarTitle(weekEntry?'Weekly':anUi.level,anUi.day);
  const ordinal=n=>n+(n===1?'st':n===2?'nd':n===3?'rd':'th');
  const timeMeta=weekEntry?'Daily observations · each row uses its own date':anUi.level==='Daily'?ordinal(info.weekdayOccurrence)+' '+info.weekday+' of '+date(anUi.day).toLocaleDateString('en-US',{month:'long',timeZone:'UTC'})+' · '+info.isoWeekKey+' · Q'+info.quarter:anUi.level==='Weekly'?'Independent weekly observation · '+info.isoWeekKey:'Independent monthly observation · Q'+info.quarter;
  const periodHeader=$('div','rv-cal-selection');add(periodHeader,$('h3','rv-an-heading',anUi.asset+' · '+anUi.level),txt(periodTitle,'rv-cal-selection-date'),txt(timeMeta,'rv-muted'));
  section.append(periodHeader);

  const tableSection=$('div','rv-smart-observations'),table=$('table','rv-smart-table'),thead=$('thead'),head=$('tr'),tbody=$('tbody'),foot=$('div','rv-smart-footer');
  const context={level:anUi.level,day:anUi.day,asset:anUi.asset};
  const columns=anColumns(a,categoryId,context.level),rootColumn=anRootColumn(a,categoryId,context.level),rootId=rootColumn?.id||null,visible=columns.filter(c=>!c.hidden);
  const fields=anColumnOrder(a,categoryId,context.level).filter(f=>visible.some(c=>c.id===f));
  const fieldName=f=>columns.find(c=>c.id===f)?.name||'Column';
  const single=f=>f===rootId||f===binding?.columnId||columns.find(c=>c.id===f)?.mode==='single';
  const rooted=row=>!!rootId&&anTokens(row[rootId]).length===1;
  let dragging=null;
  function clearDrop(){for(const el of head.children)el.classList.remove('rv-col-before','rv-col-after','rv-col-dragging');}
  for(const f of fields){
   const th=$('th','rv-col-header');th.dataset.field=f;th.draggable=true;th.title='Drag to reorder '+fieldName(f);
   const grip=$('span','rv-col-grip','⋮⋮');grip.setAttribute('aria-hidden','true');
   add(th,grip,$('span','rv-col-label',fieldName(f)));
   if(f===rootId){th.classList.add('rv-root-head');th.title='Root · '+fieldName(f)+' (dragging does not change Root)';const mark=$('span','rv-root-badge','Root');mark.title='Main value of each tree';th.append(mark);} 
   if(f===binding?.columnId){th.classList.add('rv-calendar-head');const mark=$('span','rv-calendar-badge',binding.mode==='weekday'?'Weekday':'Date');mark.title='Calendar Binding';th.append(mark);}
   th.addEventListener('dragstart',e=>{if(busy){e.preventDefault();return;}dragging=f;th.classList.add('rv-col-dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',f);});
   th.addEventListener('dragover',e=>{if(!dragging||dragging===f||busy)return;e.preventDefault();e.dataTransfer.dropEffect='move';for(const el of head.children)el.classList.remove('rv-col-before','rv-col-after');const r=th.getBoundingClientRect();th.classList.add(e.clientX>r.left+r.width/2?'rv-col-after':'rv-col-before');});
   th.addEventListener('dragleave',()=>th.classList.remove('rv-col-before','rv-col-after'));
   th.addEventListener('dragend',()=>{dragging=null;clearDrop();});
   th.addEventListener('drop',async e=>{if(!dragging||dragging===f||busy)return;e.preventDefault();const from=dragging,r=th.getBoundingClientRect(),after=e.clientX>r.left+r.width/2;dragging=null;clearDrop();if(await commit(()=>anMoveColumn(a,categoryId,context.level,from,f,after)))draw();});
   head.append(th);
  }
  head.append($('th','rv-smart-action-head',''));
  thead.append(head);add(table,thead,tbody);
  const heading=$('div','rv-smart-heading'),tools=$('div','rv-tools');
  const columnButton=btn('+ Column',()=>showColumnDialog('add'),'rv-smart-new');
  const manageButton=btn('⋯',()=>showColumnDialog('manage'),'rv-column-manage');manageButton.title='Manage columns';manageButton.setAttribute('aria-label','Manage columns');
  if(!rootId&&columns.length){const setRoot=btn('Set Root',()=>showColumnDialog('manage'),'rv-root-set');setRoot.title='Choose the main column';tools.append(setRoot);}
  add(tools,columnButton,manageButton);add(heading,$('h3','rv-an-heading','Observations'),tools);
  function showColumnDialog(mode){
   if(busy)return;
   const dialog=$('dialog','rv-asset-dialog rv-column-dialog');dialog.dataset.mode=mode;
   dialog.setAttribute('aria-label',mode==='add'?'Add column':'Manage columns');
   const prev=document.activeElement,top=$('div','rv-col-dialog-top'),title=$('h3','',mode==='add'?'New column':'Manage columns'),close=btn('×',()=>finish(),'rv-col-close');close.setAttribute('aria-label','Close');
   const msg=txt('','rv-col-dialog-error');msg.setAttribute('role','alert');let saving=false;
   function finish(){if(saving)return;if(dialog.open)dialog.close();dialog.remove();if(prev?.isConnected)prev.focus();}
   dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
   dialog.addEventListener('close',()=>dialog.remove());
   dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)finish();});
   async function change(fn,reopen=false,onSuccess=null){if(saving)return;saving=true;dialog.inert=true;let ok;try{ok=await commit(fn);}finally{saving=false;dialog.inert=false;}if(ok){finish();onSuccess?.();draw();if(reopen&&tableSection.isConnected===false){body.querySelector('.rv-column-manage')?.click();}}else msg.textContent=feedback.textContent;}
   add(top,title,close);dialog.append(top);
   if(mode==='add'){
    const isFirst=columns.length===0;dialog.append(txt(isFirst?'The first column is the Root. One value per row.':'Add a field to this category and period.','rv-col-dialog-caption'));
    const form=$('form','rv-col-dialog-form'),label=$('label','rv-col-field-label','Column name'),name=anInput('','e.g. Bias'),actions=$('div','rv-col-dialog-actions'),cancel=btn('Cancel',()=>finish()),create=$('button','rv-btn rv-primary','Add column');create.type='submit';name.maxLength=100;name.setAttribute('aria-label','Column name');label.append(name);add(actions,cancel,create);const mode=anSelect([{label:'One value',value:'single'},{label:'Multiple values',value:'multiple'}],isFirst?'single':'multiple');mode.setAttribute('aria-label','Value type');mode.disabled=isFirst;add(form,label,anField('Value type',mode),msg,actions);dialog.append(form);
    form.onsubmit=e=>{e.preventDefault();change(()=>anAddColumn(a,categoryId,context.level,name.value,mode.value));};
    p.append(dialog);dialog.showModal();name.focus();return;
   }
   dialog.append(txt('Drag table headers to reorder without changing Root.','rv-col-dialog-caption'));
   if(columns.length){
    const rootSetting=$('div','rv-root-setting'),rootOptions=anColumnOrder(a,categoryId,context.level).map(id=>columns.find(c=>c.id===id)).filter(Boolean),rootSelect=anSelect([{label:'Choose a column…',value:''},...rootOptions.map(c=>({label:c.name,value:c.id}))],rootId||'');
    rootSelect.setAttribute('aria-label','Root column');
    const applyRoot=btn(rootId?'Change Root':'Set Root',async()=>{
     const id=rootSelect.value;if(!id||id===rootId||saving)return;
     const current=anColumns(a,categoryId,context.level).find(c=>c.id===id);
     if(!current)return;
     const pending=anRootMissing(a,context.level,context.asset,id);
     if(rootId&&anRootScopeRows(a,context.level,context.asset).length&&!await reviewConfirm('Change Root','Set “'+current.name+'” as the new Root instead of “'+rootColumn.name+'”? No cell values will be deleted.'+(pending?' '+pending+' row(s) will need a Root value.':''),'Change Root',null,host||root))return;
     await change(()=>anSetRootWithVocabulary(store,a,categoryId,context.level,id),true);
    },'rv-root-apply');
    applyRoot.disabled=!rootSelect.value||rootSelect.value===rootId;
    rootSelect.onchange=()=>{applyRoot.disabled=!rootSelect.value||rootSelect.value===rootId;};
    const rootControls=$('div','rv-root-controls');add(rootControls,rootSelect,applyRoot);
    add(rootSetting,txt('Root column','rv-col-field-label'),rootControls,txt('One value per row. Existing values are retained.','rv-root-note'));dialog.append(rootSetting);
   }
   if(context.level==='Daily'&&columns.length){
    const setting=$('div','rv-root-setting rv-calendar-setting'),ordered=anColumnOrder(a,categoryId,context.level).map(id=>columns.find(c=>c.id===id)).filter(Boolean);
    const mode=anSelect([{label:'None',value:'none'},{label:'Weekday',value:'weekday'},{label:'Date',value:'date'}],binding?.mode||'none');
    const column=anSelect([{label:'Choose column…',value:''},...ordered.map(c=>({label:c.name,value:c.id}))],binding?.columnId||'');
    mode.setAttribute('aria-label','Calendar Binding type');column.setAttribute('aria-label','Calendar Binding column');
    const applyBinding=btn('Apply',async()=>{if(saving)return;await change(()=>anSetCalendarBinding(a,categoryId,context.level,column.value,mode.value),true);},'rv-root-apply');
    function update(){column.disabled=mode.value==='none';applyBinding.disabled=mode.value==='none'?!binding:!column.value||(mode.value===binding?.mode&&column.value===binding?.columnId);}
    mode.onchange=column.onchange=update;update();
    const controls=$('div','rv-calendar-controls');add(controls,mode,column,applyBinding);
    add(setting,txt('Calendar Binding','rv-col-field-label'),controls,txt('Links one column to the observation date. Saved dates stay unchanged until you correct them.','rv-root-note'));dialog.append(setting);
   }
   const list=$('div','rv-col-dialog-list');
   const ordered=anColumnOrder(a,categoryId,context.level).map(id=>columns.find(c=>c.id===id)).filter(Boolean);
   if(!ordered.length)list.append(txt('No columns yet.','rv-muted'));
   for(const c of ordered){
    const row=$('div','rv-col-manage-row'),label=anInput(c.name,'Column name…');label.setAttribute('aria-label','Rename '+c.name);label.maxLength=100;
    const rename=async()=>{const n=anClean(label.value);if(n===c.name)return;await change(()=>{anRenameColumn(store,a,categoryId,context.level,c.id,n);},true);};
    const saveName=btn('✓',rename,'rv-col-icon');saveName.title='Save name';saveName.setAttribute('aria-label','Save name');label.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();rename();}});
    const type=btn(c.id===rootId?'Root':c.mode==='single'?'One':'Multi',()=>change(()=>{const current=anColumns(a,categoryId,context.level).find(x=>x.id===c.id);anSetColumnMode(a,current,current.mode==='single'?'multiple':'single');},true),'rv-col-toggle');type.title=c.id===rootId?'Root only accepts one value':'Switch between one and multiple values';type.disabled=c.id===rootId||c.id===binding?.columnId;if(c.id===binding?.columnId)type.title='Calendar Binding accepts one value';type.setAttribute('aria-label','Value type for '+c.name);
    const toggle=btn(c.hidden?'Restore':'Hide',()=>change(()=>{const current=anColumns(a,categoryId,context.level).find(x=>x.id===c.id);anSetColumnHidden(a,current,!current.hidden);},true),'rv-col-toggle');
    toggle.disabled=c.id===rootId||c.id===binding?.columnId;toggle.title=c.id===binding?.columnId?'Remove Calendar Binding before hiding':toggle.disabled?'Root must stay visible':c.hidden?'Restore '+c.name:'Hide '+c.name;toggle.setAttribute('aria-label',toggle.title);
    const remove=btn('×',async()=>{
     const count=a.records.reduce((n,r)=>n+(r.values||[]).filter(v=>anTokens(v.columns?.[c.id]).length).length,0);
     const drafts=Object.values(a.smartDrafts||{}).filter(d=>anTokens(d[c.id]).length).length;
     if(!await reviewConfirm('Delete column','Permanently delete “'+c.name+'” and its values from '+count+' saved observation(s)'+(drafts?' and '+drafts+' draft(s)':'')+'? Other columns will remain. Rows with no remaining values will be removed. Use Hide to keep the data.','Delete',null,host||root))return;
     await change(()=>anRemoveColumn(a,categoryId,context.level,c.id),false,()=>{if(anUi.statsField===c.id)anUi.statsField='';anUi.conditions=anUi.conditions.filter(q=>q.field!==c.id);});
    },'rv-col-icon rv-col-delete');remove.disabled=!anCanRemoveColumn(a,categoryId,context.level,c.id);remove.title=c.id===binding?.columnId?'Remove Calendar Binding before deleting':remove.disabled?'Choose a different Root before deleting':'Delete '+c.name;remove.setAttribute('aria-label','Delete '+c.name);
    add(row,label,saveName,type,toggle,remove);list.append(row);
   }
   add(dialog,list,msg);const actions=$('div','rv-col-dialog-actions');actions.append(btn('Done',()=>finish(),'rv-primary'));dialog.append(actions);
   p.append(dialog);dialog.showModal();close.focus();
  }
  const tableWrap=$('div','rv-smart-table-wrap');table.dataset.columnCount=String(fields.length);if(fields.length>3){table.classList.add('rv-smart-dynamic');table.style.minWidth=(44+fields.length*120)+'px';}tableWrap.append(table);
  add(tableSection,heading,tableWrap,foot);section.append(tableSection);body.append(section);
  let draft=null,openCell=null;
  const rowIdentity=row=>row.treeId||row.id||'';
  function models(){return a.records.filter(r=>r.level===context.level&&anNorm(r.asset)===anNorm(context.asset)&&anNorm(r.scope)==='full day'&&isVisibleDate(r.date)).sort((x,y)=>x.date.localeCompare(y.date)).flatMap(r=>(r.values||[]).map(item=>({id:item.keyId,treeId:item.treeId,date:r.date,...anColumnTokens(item.columns)})));}
  const rowDateLabel=day=>anDayNames[date(day).getUTCDay()].slice(0,3)+' '+fmt(day);
  const expectedDate=row=>binding?anBoundDate(binding,row.date||context.day,row):null;
  function bindingStatus(row){const expected=expectedDate(row);return !expected?'missing':expected!==row.date?'mismatch':'ok';}
  function followDate(row){if(row.date&&!isVisibleDate(row.date)){anUi.day=row.date;draw();return true;}return false;}
  async function repairDate(row){
   const target=expectedDate(row);if(!target||row.date===target||busy)return;
   if(!await reviewConfirm('Correct observation date','Move this row and all its values from '+row.date+' to '+target+'? Other rows stay unchanged.','Move row',null,host||root))return;
   if(await commit(()=>anRepairCalendarRow(a,categoryId,context.level,context.asset,row.date,row.id,row.treeId,target))){if(!followDate({date:target}))renderRows();}
  }
  function remembered(row,field){return anSharedVocabulary(store,anSharedField(a,categoryId,context.level,field));}
  function closeCell(){interceptKeyClick=interceptKeyPointer=null;if(openCell){const {el,td,anchor}=openCell;openCell=null;if(td.isConnected&&el.parentElement===td)el.replaceWith(anchor);}}
  async function storeRow(row,next,wordField,word){
   // When a separate date column is chosen, stage only that date until Root is supplied.
   if(!row.id&&binding&&binding.columnId!==rootId&&!rooted(next)){
    if(!expectedDate(next)){feedback.textContent='Choose a valid calendar value.';return false;}
    draft={...next,date:expectedDate(next),[binding.columnId]:[anCalendarToken(binding.mode,next[binding.columnId][0])]};feedback.textContent='Date selected · enter Root to save';return draft;
   }
   let result;
   if(!await commit(()=>{
    result=anWriteDynamicRow(a,categoryId,context.level,row.date||context.day,context.asset,row.id,anColumnTokens(next),{treeId:row.treeId,bindingEdit:wordField===binding?.columnId,returnLocation:true});
    if(wordField&&word&&wordField!==binding?.columnId)anChangeSharedWord(store,anSharedField(a,categoryId,context.level,wordField),word,false);
   }))return false;
   draft=null;return result;
  }
  function rowDateValue(row){
   if(row.id||row.date)return row.date;
   return expectedDate(row)||context.day;
  }
  function rootDateInputValue(row){
   // Empty only for an unfilled calendar-bound Root, so choosing the toolbar date also fires change.
   return !row.id&&!row.date&&binding?.columnId===rootId&&!expectedDate(row)?'':rowDateValue(row);
  }
  async function setManualDate(row,targetDay,control){
   const previous=rootDateInputValue(row);
   if(!anValidDate(targetDay)||busy){control.value=previous;return;}
   // An explicit pick can also repair an old row with invalid/missing date-bound text.
   if(row.id){
    let result;
    if(!await commit(()=>{result=anSetObservationDate(a,categoryId,context.level,context.asset,row.date,row.id,row.treeId,targetDay);})) {control.value=previous;return;}
    if(!followDate(result))renderRows();
    return;
   }
   // A draft may pick any absolute date before its Root is entered.
   const next={...anCalendarCellsForDate(binding,row,targetDay),date:targetDay};
   if(!rooted(next)){draft=next;feedback.textContent='Date selected · enter Root to save';renderRows(draft,rootId);return;}
   // If Root is the bound weekday/date, selecting a date supplies its one value.
   const result=await storeRow(next,next,binding?.columnId,binding?next[binding.columnId][0]:null);
   if(result){if(!followDate(result))renderRows();}
   else control.value=previous;
  }
  function rootDateControl(row){
   const day=rowDateValue(row),control=anInput(rootDateInputValue(row),'','date');
   control.classList.add('rv-root-date-input');
   control.setAttribute('aria-label','Observation date');
   control.title='Choose the exact date of this observation'+(!row.id?' · Calendar default: '+day:'');
   control.min='0001-01-01';control.max='9999-12-31';
   control.dataset.rootDate='1';
   control.onchange=()=>setManualDate(row,control.value,control).catch(error);
   const line=$('div','rv-root-date-line');line.append(control);return line;
  }
  function cell(row,field){
   const td=$('td','rv-smart-td'),b=btn('',()=>editCell(row,field,b),'rv-smart-cell');
   b.dataset.field=field;b.setAttribute('aria-label',fieldName(field)+' · '+(row.id?'Observation':'New row'));
   if(field===rootId){td.classList.add('rv-root-cell');b.setAttribute('aria-label',fieldName(field)+' · Root');}
   else if(rootId&&!rooted(row)){b.classList.add('rv-root-locked');b.title='Enter the Root value first';}
   for(const v of (row[field]||[]))b.append(txt(v,'rv-smart-token '+(field===rootId?'rv-root-token':'rv-smart-info')));
   if(!row[field]?.length)b.append(txt(field===rootId?(row.id?'Set Root value':'+ '+fieldName(field)):'+ '+fieldName(field),'rv-smart-placeholder'));
   td.append(b);
   if(field===rootId&&context.level==='Daily')td.append(rootDateControl(row));
   if(field===binding?.columnId){
    const target=expectedDate(row);
    const dateLine=$('div','rv-calendar-row-date');
    if(row.id){
     if(field!==rootId)dateLine.append(txt(rowDateLabel(row.date),'rv-calendar-date-label'));
     if(target&&target!==row.date){const fix=btn('Move to '+rowDateLabel(target),()=>repairDate(row),'rv-calendar-fix');fix.title='Stored date: '+row.date+' · Suggested: '+target;dateLine.append(fix);}
     else if(!target)dateLine.append(txt('Check calendar value','rv-calendar-warning'));
    }else if(target&&field!==rootId)dateLine.append(txt(rowDateLabel(target),'rv-calendar-date-label'));
    if(dateLine.children.length)td.append(dateLine);
   }
   return td;
  }
  function renderRows(focusRow=null,focusField=null){
   closeCell();tbody.replaceChildren();foot.replaceChildren();
   const all=models();
   for(const row of fields.length?[...all,...(draft?[draft]:[])]:[]){
    const tr=$('tr',row.id?'':'rv-smart-draft');tr.dataset.rowId=rowIdentity(row);if(row.treeId)tr.dataset.treeId=row.treeId;if(rootId&&row.id&&!rooted(row))tr.classList.add('rv-root-pending');for(const f of fields)tr.append(cell(row,f));
    const actions=$('td','rv-smart-actions');
    const remove=btn('×',async()=>{
     if(!row.id){draft=null;renderRows();return;}
     if(!await reviewConfirm('Remove observation','Remove this observation from '+row.date+'? Remembered words are retained.','Remove',null,host||root))return;
     if(await commit(()=>{const source=anCalendarRowLocation(a,context.level,context.asset,row.date,row.id,row.treeId);if(!source)throw Error('Observation not found.');source.r.values=source.r.values.filter(x=>x!==source.item);if(!source.r.values.length)a.records=a.records.filter(x=>x!==source.r);})){renderRows();}
    },'rv-smart-remove');
    remove.title=row.id?'Remove observation':'Discard draft';remove.setAttribute('aria-label',remove.title+' · '+(row.id?'Observation':'New row'));
    actions.append(remove);tr.append(actions);tbody.append(tr);
   }
   const create=btn('+ New Row',()=>{if(draft||!rootId||!fields.length)return;draft={id:null};renderRows();tbody.lastElementChild?.querySelector('[data-field="'+(binding?.columnId||rootId)+'"]')?.click();},'rv-smart-new');
   create.disabled=!!draft||!rootId||!fields.length;create.title=!rootId?'Choose Root before adding a row':'Create a new tree';
   const pending=rootId?all.filter(row=>!rooted(row)).length:0,checkDates=binding?all.filter(row=>bindingStatus(row)!=='ok').length:0;
   add(foot,create,txt(all.length+' observation'+(all.length===1?'':'s')+(draft?' · '+(binding&&!expectedDate(draft)?'Choose date':'Enter Root')+' to save':!rootId&&fields.length?' · Choose Root to add rows':pending?' · '+pending+' need Root':checkDates?' · '+checkDates+' dates need review':' · Auto save'),'rv-muted'));
   if(!fields.length||!all.length&&!draft){const tr=$('tr'),td=$('td','rv-smart-empty',!fields.length?'Add or restore a column to start.':'No observations yet. Add a row to start.');td.colSpan=fields.length+1;tr.append(td);tbody.append(tr);}
   if(focusRow&&focusField&&tableSection.isConnected){const tr=[...tbody.children].find(x=>x.dataset.rowId===rowIdentity(focusRow));const target=tr?.querySelectorAll('.rv-smart-cell')[fields.indexOf(focusField)];target?.click();}
  }
  function editCell(row,field,anchor){
   if(busy||!anchor.isConnected)return;
   if(!row.id&&binding&&field!==binding.columnId&&!expectedDate(row)){anchor.closest('tr')?.querySelector('[data-field="'+binding.columnId+'"]')?.click();return;}
   if(rootId&&field!==rootId&&!rooted(row)&&!(binding&&field===binding.columnId&&!row.id)){anchor.closest('tr')?.querySelector('[data-field="'+rootId+'"]')?.click();return;}
   closeCell();const td=anchor.parentElement;if(!td)return;
   const editor=$('div','rv-smart-inline'),line=$('div','rv-smart-inline-line');
   const calendarField=field===binding?.columnId;
   const input=anInput('',calendarField?(binding.mode==='weekday'?'Choose weekday…':'YYYY-MM-DD'):'Add '+fieldName(field)+'…');
   const label=fieldName(field);
   input.setAttribute('aria-label',label+' input');input.classList.add('rv-smart-inline-input');
   const choices=$('div','rv-smart-inline-choices');choices.setAttribute('aria-label',(field===rootId?'Private Root values for ':'Shared remembered values for ')+label.toLowerCase());
   const hint=txt('','rv-smart-vocabulary-hint');hint.hidden=true;hint.setAttribute('role','status');
   const selected=$('div','rv-smart-inline-tokens');
   let applying=false,activeChoice=-1,visibleChoices=[],suggestionLimit=40;
   // Keep all editing within the table cell; no modal or confirmation button for normal values.
   async function apply(next,nextField=field,wordField=null,word=null){
    if(applying||busy)return;applying=true;
    try{
     
     const result=await storeRow(row,next,wordField,word);
     if(result){if(result.id&&followDate(result))return result;if(tableSection.isConnected)renderRows(result,!result.id?rootId:nextField);return result;}
     else if(editor.isConnected)input.focus();return false;
    }finally{applying=false;}
   }
   function chooseWord(word){
    word=anClean(word);if(!word||applying||busy)return;
    if(calendarField){const canonical=anCalendarToken(binding.mode,word);if(!canonical){feedback.textContent=binding.mode==='weekday'?'Choose Monday – Sunday.':'Enter a valid date (YYYY-MM-DD).';return;}word=canonical;}
    if((row[field]||[]).some(x=>anNorm(x)===anNorm(word))){input.value='';redraw();input.focus();return;}
    return apply({...row,[field]:single(field)?[word]:anTokens([...(row[field]||[]),word])},field,field,word);
   }
   function setActive(index,scroll=false){
    activeChoice=index>=0&&index<visibleChoices.length?index:-1;
    visibleChoices.forEach((option,i)=>{
     option.button.classList[activeChoice===i?'add':'remove']('rv-smart-choice-active');
     option.button.setAttribute('aria-pressed',String(activeChoice===i));
    });
    if(scroll&&activeChoice>=0)visibleChoices[activeChoice].button.scrollIntoView({block:'nearest'});
   }
   function redraw(keepActive=false){
    const previousChoice=visibleChoices[activeChoice]?.word;choices.replaceChildren();visibleChoices=[];const q=anNorm(input.value),current=row[field]||[];
    hint.hidden=true;hint.textContent='';
    if(calendarField){
     const weekStart=monday(row.date||context.day);
     const options=binding.mode==='weekday'?Array.from({length:7},(_,i)=>{const d=plus(weekStart,i);return {value:anDayNames[date(d).getUTCDay()],label:rowDateLabel(d)};}):Array.from({length:7},(_,i)=>{const d=plus(weekStart,i);return {value:d,label:rowDateLabel(d)};});
     const typed=anCalendarToken(binding.mode,input.value);
     if(typed&&!options.some(o=>o.value===typed))options.unshift({value:typed,label:typed});
     for(const o of options.filter(o=>!current.some(v=>anCalendarToken(binding.mode,v)===o.value)&&(!q||anNorm(o.value+' '+o.label).includes(q)||typed===o.value)))choices.append(btn(o.label,()=>chooseWord(o.value),'rv-smart-inline-choice'));
     choices.hidden=!choices.children.length;return;
    }
    const vocabulary=remembered(row,field),matches=anVocabularySuggestions(vocabulary,input.value,current),typed=anClean(input.value),exact=matches.some(x=>x.rank===0);
    const canCreate=typed&&!current.some(x=>anNorm(x)===anNorm(typed))&&!exact;
    const decision=anVocabularyInput(vocabulary,typed,current);
    if(decision.kind==='choose'){hint.textContent='Choose a remembered value, or + Add as new.';hint.hidden=false;}
    for(const entry of matches.slice(0,suggestionLimit)){
     const x=entry.word,chip=$('span','rv-smart-remembered'+(entry.local?'':' rv-smart-shared')),b=btn(x,()=>chooseWord(x),'rv-smart-inline-choice');
     b.title=field===rootId?'Remembered in this Root':entry.local?'Remembered in this column':'Shared from another linked column';
     const forget=btn('×',async()=>{
      if(applying||busy)return;applying=true;
      try{if(await commit(()=>anForgetSharedWord(store,anSharedField(a,categoryId,context.level,field),x))){feedback.textContent=(field===rootId?'Removed from Root suggestions':'Removed from shared suggestions')+' · saved observations unchanged';redraw();}if(editor.isConnected)input.focus();}finally{applying=false;}
     },'rv-smart-forget');
     forget.title='Forget '+x+(field===rootId?' from this Root':' from all linked-column suggestions')+' (keep historical observations)';forget.setAttribute('aria-label','Forget '+x);
     visibleChoices.push({word:x,button:b});add(chip,b,forget);choices.append(chip);
    }
    if(matches.length>suggestionLimit){
     choices.append(btn('More ('+(matches.length-suggestionLimit)+')',()=>{suggestionLimit+=40;redraw(true);input.focus();},'rv-smart-inline-choice rv-smart-more-words'));
    }
    if(canCreate){
     const create=btn('+ '+typed,()=>chooseWord(typed),'rv-smart-inline-choice rv-smart-inline-create');create.title='Add as a new value, without changing remembered words';create.setAttribute('aria-label','Add new value '+typed);
     visibleChoices.push({word:typed,button:create});choices.append(create);
    }
    let active=keepActive&&previousChoice!==undefined?visibleChoices.findIndex(v=>v.word===previousChoice):-1;
    if(!keepActive&&q&&decision.kind==='word'){
     const index=visibleChoices.findIndex(v=>anNorm(v.word)===anNorm(decision.word));if(index>=0)active=index;
    }
    setActive(active);choices.hidden=!choices.children.length;
   }
   for(const x of (row[field]||[])){
    const token=$('span','rv-smart-token '+(field===rootId?'rv-root-token':'rv-smart-info'));token.append(document.createTextNode(x));
    if(field!==rootId&&!calendarField){const remove=btn('×',()=>apply({...row,[field]:row[field].filter(v=>anNorm(v)!==anNorm(x))}),'rv-smart-token-remove');remove.title='Remove '+x;remove.setAttribute('aria-label','Remove '+x);token.append(remove);}
    else token.title='Replace this value by typing or choosing another Root value.';
    selected.append(token);
   }
   line.append(selected);line.append(input);add(editor,line,choices,hint);anchor.replaceWith(editor);openCell={el:editor,td,anchor};
   // Mouse choices retain input focus until the save resolves; keyboard Enter uses the same path.
   editor.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault();});
   input.oninput=()=>{suggestionLimit=40;redraw();};
   function requireChoice(){
    hint.hidden=false;hint.textContent='Select a remembered value or + Add as new. Enter confirms the outlined choice.';
    if(activeChoice<0)setActive(0,true);
    input.focus();
   }
   input.onkeydown=e=>{
    if(e.isComposing)return;
    if(!calendarField&&['ArrowDown','ArrowUp'].includes(e.key)&&visibleChoices.length){
     e.preventDefault();e.stopPropagation();
     const direction=e.key==='ArrowDown'?1:-1;
     setActive(activeChoice<0?(direction===1?0:visibleChoices.length-1):(activeChoice+direction+visibleChoices.length)%visibleChoices.length,true);return;
    }
    if(e.key==='Enter'){
     e.preventDefault();e.stopPropagation();
     if(calendarField){if(input.value.trim())chooseWord(input.value);return;}
     if(activeChoice>=0&&visibleChoices[activeChoice]){chooseWord(visibleChoices[activeChoice].word);return;}
     const result=anVocabularyInput(remembered(row,field),input.value,row[field]);
     if(result.kind==='word')chooseWord(result.word);
     else if(result.kind==='choose')requireChoice();
     else if(input.value.trim()){input.value='';redraw();}
    }
   };
   editor.onkeydown=e=>{if(e.key==='Escape'&&!applying&&!busy){e.preventDefault();e.stopPropagation();closeCell();anchor.focus();}};
   const pendingKey=()=>!!anClean(input.value)&&!(row[field]||[]).some(x=>anNorm(x)===anNorm(input.value));
   const typedRow=word=>({...row,[field]:single(field)?[calendarField?(anCalendarToken(binding.mode,word)||word):word]:anTokens([...(row[field]||[]),word])});
   function outsideWord(){
    if(calendarField)return anClean(input.value);
    const result=anVocabularyInput(remembered(row,field),input.value,row[field],'blur');
    if(result.kind==='choose'){requireChoice();return null;}
    return result.kind==='word'?result.word:null;
   }
   // Commit typed text before an outside click can replace the cell or calendar.
   interceptKeyPointer=e=>{if(!applying&&!busy&&pendingKey()&&!editor.contains(e.target)&&e.target.closest('button'))e.preventDefault();};
   interceptKeyClick=e=>{
    if(applying||busy||openCell?.el!==editor||editor.contains(e.target)||!pendingKey())return;
    const dateTarget=e.target.closest('[data-root-date="1"]'),target=e.target.closest('button'),tr=(dateTarget||target)?.closest('tr'),fieldTo=target?.dataset.field,rowTo=tr?.dataset.rowId;
    e.preventDefault();e.stopImmediatePropagation();
    const word=outsideWord();if(!word)return;
    (async()=>{const result=await apply(typedRow(word),null,field,word);if(!result||!tableSection.isConnected)return;
     if(dateTarget){const id=rowTo===rowIdentity(row)?rowIdentity(result):rowTo;[...tbody.children].find(t=>t.dataset.rowId===id)?.querySelector('[data-root-date="1"]')?.focus();}
     else if(fieldTo){const id=rowTo===rowIdentity(row)?rowIdentity(result):rowTo;[...tbody.children].find(t=>t.dataset.rowId===id)?.querySelector('[data-field="'+fieldTo+'"]')?.click();}
     else if(target?.isConnected)target.click();
     else if(target?.classList.contains('rv-smart-new'))foot.querySelector('.rv-smart-new')?.click();
     else if(target?.classList.contains('rv-smart-remove'))[...tbody.children].find(t=>t.dataset.rowId===(rowTo===rowIdentity(row)?rowIdentity(result):rowTo))?.querySelector('.rv-smart-remove')?.click();
    })().catch(error);
   };
   editor.addEventListener('focusout',()=>{setTimeout(()=>{
    if(applying||busy||openCell?.el!==editor||editor.contains(document.activeElement))return;
    if(pendingKey()){const word=outsideWord();if(word)apply(typedRow(word),null,field,word).catch(error);}else closeCell();
   },0);});
   redraw();input.focus();
  }
  renderRows();
   const legacy=a.records.filter(r=>r.level==='Daily'&&anNorm(r.asset)===anNorm(anUi.asset)&&anNorm(r.scope)!=='full day');
   if(legacy.length){
    const details=$('details','rv-an-details');details.append($('summary','','Archived observations ('+legacy.length+')'));
    details.append(txt('Previously saved session observations are retained here. They are not included in full-day statistics.'));
    for(const record of [...legacy].sort((x,y)=>y.date.localeCompare(x.date))){
     const group=$('div','rv-an-panel');group.append($('h3','rv-an-heading',record.date+' · '+record.scope));
     for(const item of record.values){for(const c of anColumnFields(a,categoryId,record.level)){const v=anTokens(item.columns?.[c.id]);if(v.length)group.append(txt(c.name+': '+v.join(' · ')));}}
     details.append(group);
    }
    body.append(details);
   }
 }
 // Records is a projection of the existing observations, not a second database.
 function recordsPage(){
  const categoryId=activeProfile()?.assetState?.lastId,level=recordUi.level;
  const context=JSON.stringify([activeProfile().id,categoryId,level]);
  if(recordUi.context!==context){recordUi.context=context;recordUi.filters=[];recordUi.page=0;recordUi.search='';}
  const custom=anColumns(a,categoryId,level).filter(c=>!c.hidden);
  const labels=Object.fromEntries(custom.map(c=>[c.id,c.name]));
  const fields=anColumnOrder(a,categoryId,level).filter(f=>Object.hasOwn(labels,f));
  const archiveCount=a.records.filter(r=>r.level===level&&anNorm(r.asset)===anNorm(anUi.asset)&&anNorm(r.scope)!=='full day').reduce((n,r)=>n+r.values.length,0);
  const source=a.records.filter(r=>r.level===level&&anNorm(r.asset)===anNorm(anUi.asset)&&(recordUi.archived||anNorm(r.scope)==='full day')).flatMap(r=>(r.values||[]).map(item=>({r,item,...anColumnTokens(item.columns)})));
  recordUi.filters=recordUi.filters.filter(f=>fields.includes(f.field));
  const rowLabel=row=>fields.flatMap(f=>anTokens(row[f])).slice(0,2).join(' · ')||'observation';
  const tokens=(row,field)=>anTokens(row[field]);
  const panel=$('section','rv-records'),top=$('div','rv-records-top'),heading=$('div','rv-records-heading'),periods=$('div','rv-records-periods'),dateControls=$('div','rv-records-dates');
  add(heading,$('h3','','Records'),txt('Saved observations · '+activeProfile().name+' / '+anUi.asset));
  for(const l of anLevels){const b=btn(l,()=>{recordUi.level=l;draw();},'rv-cal-mode');b.setAttribute('aria-pressed',String(l===level));periods.append(b);}
  const range=anSelect(['All Time','This Week','This Month','This Year','Custom Range'],recordUi.range,v=>{recordUi.range=v;recordUi.page=0;draw();});range.setAttribute('aria-label','Records date range');dateControls.append(range);
  if(recordUi.range==='Custom Range')for(const [name,id] of [['From','from'],['To','to']]){const d=anInput(recordUi[id],'','date');d.setAttribute('aria-label',name+' date');d.onchange=()=>{recordUi[id]=d.value;recordUi.page=0;refresh();};dateControls.append(anField(name,d));}
  add(top,heading,periods,dateControls);panel.append(top);
  const toolbar=$('div','rv-records-tools'),search=anInput(recordUi.search,'Search records…'),count=txt('','rv-records-count'),filterButton=btn('Filters',()=>{filterForm.hidden=!filterForm.hidden;filterButton.setAttribute('aria-expanded',String(!filterForm.hidden));if(!filterForm.hidden)column.focus();},'rv-records-filter-btn');
  search.setAttribute('aria-label','Search records');filterButton.setAttribute('aria-expanded','false');filterButton.disabled=!fields.length;
  add(toolbar,search,filterButton,count);panel.append(toolbar);
  const filterForm=$('form','rv-records-filterform');filterForm.hidden=true;
  const column=anSelect(fields.map(f=>({label:labels[f],value:f})),fields[0]),choice=anSelect([],'');column.setAttribute('aria-label','Filter column');choice.setAttribute('aria-label','Filter value');
  const apply=$('button','rv-btn rv-primary','Apply filter');apply.type='submit';
  function choices(){choice.replaceChildren();for(const v of anUnique(source.flatMap(row=>tokens(row,column.value))).sort((x,y)=>x.localeCompare(y))){const o=$('option','',v);o.value=v;choice.append(o);}apply.disabled=!choice.options.length;}
  column.onchange=choices;choices();add(filterForm,anField('Column',column),anField('Value',choice),apply,btn('Close',()=>{filterForm.hidden=true;filterButton.setAttribute('aria-expanded','false');}));
  filterForm.onsubmit=e=>{e.preventDefault();if(!choice.value)return;const f={field:column.value,value:choice.value};if(!recordUi.filters.some(x=>x.field===f.field&&anNorm(x.value)===anNorm(f.value)))recordUi.filters.push(f);recordUi.page=0;filterForm.hidden=true;filterButton.setAttribute('aria-expanded','false');refresh();};panel.append(filterForm);
  const chips=$('div','rv-records-chips');panel.append(chips);
  if(archiveCount){const check=$('input');check.type='checkbox';check.checked=recordUi.archived;check.onchange=()=>{recordUi.archived=check.checked;recordUi.page=0;draw();};const label=$('label','rv-records-archive');add(label,check,txt('Include archived session observations ('+archiveCount+')'));panel.append(label);}
  const wrap=$('div','rv-records-wrap'),table=$('table','rv-records-table'),thead=$('thead'),head=$('tr'),tbody=$('tbody'),foot=$('div','rv-records-footer'),notice=txt('','rv-records-notice');
  if(fields.length>3)table.style.minWidth=(180+fields.length*110)+'px';
  const sort=btn('Date',()=>{recordUi.asc=!recordUi.asc;recordUi.page=0;refresh();},'rv-records-sort');const th=$('th');th.append(sort);head.append(th);for(const field of fields)head.append($('th','',labels[field]));const actions=$('th','rv-records-actions-head','');actions.setAttribute('aria-label','Actions');head.append(actions);thead.append(head);add(table,thead,tbody);wrap.append(table);add(panel,notice,wrap,foot);body.append(panel);
  function getRange(){const t=today();if(recordUi.range==='This Week')return [monday(t),plus(monday(t),6)];if(recordUi.range==='This Month')return [t.slice(0,7)+'-01',anMonthEnd(t)];if(recordUi.range==='This Year')return [t.slice(0,4)+'-01-01',t.slice(0,4)+'-12-31'];if(recordUi.range==='Custom Range')return [recordUi.from,recordUi.to];return ['',''];}
  function go(row){if(anNorm(row.r.scope)!=='full day')return;anUi.level=row.r.level;anUi.day=row.r.date;anUi.tab='Profiles';draw();const target=[...body.querySelectorAll('.rv-smart-table tbody tr')].find(tr=>tr.dataset.rowId===(row.item.treeId||row.item.keyId));if(target){target.classList.add('rv-records-highlight');target.scrollIntoView({block:'nearest'});const rn=anRootColumn(a,categoryId,row.r.level);(rn?target.querySelector('[data-field="'+rn.id+'"]'):target.querySelector('.rv-smart-cell'))?.focus({preventScroll:true});}}
  async function remove(row){if(!await reviewConfirm('Delete observation','Permanently delete “' +rowLabel(row)+'” from '+anCalendarTitle(row.r.level,row.r.date)+'? Other rows and remembered words will remain.','Delete',null,host||root))return;
   if(await commit(()=>{const r=a.records.find(x=>x.id===row.r.id);const item=r?.values.find(x=>row.item.treeId?x.treeId===row.item.treeId:x.keyId===row.item.keyId);if(!item)throw Error('Observation not found.');r.values=r.values.filter(x=>x!==item);if(!r.values.length)a.records=a.records.filter(x=>x!==r);})){draw();}else draw();}
  function refresh(){
   const [from,to]=getRange(),bad=from&&to&&from>to,q=anNorm(recordUi.search);let rows=bad?[]:source.filter(row=>(!from||anEnd(row.r.level,row.r.date)>=from)&&(!to||row.r.date<=to)&&(!q||anNorm([row.r.date,anCalendarTitle(row.r.level,row.r.date),row.r.scope,...fields.flatMap(f=>tokens(row,f))].join(' ')).includes(q))&&recordUi.filters.every(f=>tokens(row,f.field).some(v=>anNorm(v)===anNorm(f.value))));
   rows.sort((x,y)=>(recordUi.asc?1:-1)*x.r.date.localeCompare(y.r.date)||rowLabel(x).localeCompare(rowLabel(y)));
   sort.textContent='Date '+(recordUi.asc?'↑':'↓');th.setAttribute('aria-sort',recordUi.asc?'ascending':'descending');count.textContent=rows.length+' records';filterButton.textContent='Filters'+(recordUi.filters.length?' · '+recordUi.filters.length:'');
   notice.textContent=bad?'From date must not be later than To date.':'';
   chips.replaceChildren();for(const f of recordUi.filters){const chip=btn(labels[f.field]+': '+f.value+' ×',()=>{recordUi.filters=recordUi.filters.filter(x=>x!==f);recordUi.page=0;refresh();},'rv-records-chip');chip.title='Remove filter';chips.append(chip);}if(recordUi.filters.length)chips.append(btn('Clear all',()=>{recordUi.filters=[];recordUi.page=0;refresh();},'rv-records-clear'));
   const size=100,pages=Math.max(1,Math.ceil(rows.length/size));recordUi.page=Math.min(recordUi.page,pages-1);tbody.replaceChildren();
   for(const row of rows.slice(recordUi.page*size,(recordUi.page+1)*size)){
    const tr=$('tr','rv-records-row'),archived=anNorm(row.r.scope)!=='full day';tr.dataset.recordId=row.r.id;tr.dataset.keyId=row.item.keyId;
    const dateCell=$('td','rv-records-date');dateCell.append(txt(anDateLabel(row.r.level,row.r.date),'rv-records-date-main'));const bound=anCalendarBinding(a,categoryId,row.r.level);if(bound&&!archived&&anBoundDate(bound,row.r.date,row.item.columns)!==row.r.date)dateCell.append(txt('Check date','rv-calendar-warning'));if(archived)dateCell.append(txt('Archived · '+row.r.scope,'rv-muted'));tr.append(dateCell);
    for(const f of fields){const td=$('td');for(const v of tokens(row,f))td.append(txt(v,'rv-records-text'));if(!tokens(row,f).length)td.append(txt('—','rv-records-empty-cell'));tr.append(td);}
    const controls=$('td','rv-records-actions');if(!archived){const edit=btn('↗',()=>go(row),'rv-records-icon');edit.title='Open in Entry';edit.setAttribute('aria-label','Open ' +rowLabel(row)+' in Entry');controls.append(edit);tr.ondblclick=e=>{if(!e.target.closest('button'))go(row);};}
    const del=btn('×',()=>remove(row),'rv-records-icon rv-records-delete');del.title='Delete observation';del.setAttribute('aria-label','Delete '+rowLabel(row));controls.append(del);tr.append(controls);tbody.append(tr);
   }
   if(!rows.length){const tr=$('tr'),td=$('td','rv-records-empty',source.length?'No matching records.':'No saved observations for this category and period.');td.colSpan=fields.length+2;tr.append(td);tbody.append(tr);}
   foot.replaceChildren();foot.append(txt('Showing '+(rows.length?recordUi.page*size+1:0)+'–'+Math.min((recordUi.page+1)*size,rows.length)+' of '+rows.length+' · '+source.length+' saved','rv-muted'));if(pages>1){const nav=$('div','rv-tools'),prev=btn('‹',()=>{recordUi.page--;refresh();}),next=btn('›',()=>{recordUi.page++;refresh();});prev.disabled=recordUi.page===0;next.disabled=recordUi.page>=pages-1;add(nav,prev,txt((recordUi.page+1)+' / '+pages),next);foot.append(nav);}
  }
  search.oninput=()=>{recordUi.search=search.value;recordUi.page=0;refresh();};refresh();
 }
 function explorerDraft(src,level='Daily',range='All Time'){
  const rootId=anRootColumn(src.data,src.category.id,level)?.id,fields=anComparisonFields(src.data,src.category.id,level);
  const [from,to]=anStatsRange(range,today()),rows=anStatsRows(src.data,{asset:src.category.name,level,from,to});
  const populated=fields.filter(f=>rows.some(r=>anTokens(r.item.columns?.[f.value]).length));
  // A useful live starting point, never persisted until Add to Overview.
  const measure=(populated.find(f=>f.value!==rootId)||populated[0]||fields.find(f=>f.value!==rootId)||fields[0])?.value||'';
  const group=rootId&&rootId!==measure?rootId:level==='Daily'&&measure?'calendar:weekday':'all:rows';
  return {version:1,type:'comparison',categoryId:src.category.id,level,group,measure,metric:'percent',chart:'auto',range,filters:[]};
 }
 function ensureExplorer(src){
  const key=JSON.stringify([src.profile.id,src.category.id]);
  if(explorerUi.source!==key||!explorerUi.draft||!anIsVisibleAnalysis(explorerUi.draft)){Object.assign(explorerUi,{source:key,draft:rootLinkedDraft(src,explorerUi.draft?.level||anUi.level,explorerUi.draft?.range||'All Time'),editId:null,savedSignature:null,collapsed:false});}
 }
 function openSavedAnalysis(src,config){
  if(!anIsVisibleAnalysis(config))return;
  config=anNormalizeBehavior(config);
  ensureExplorer(src);explorerUi.draft={...config,filters:(config.filters||[]).map(x=>({...x})),...(anIsRootLinked(config)?{type:anRootAnalysisType(config),dimensions:[...(config.dimensions||[])],focusValues:{...(config.focusValues||{})},viewState:anCompactViewState(config.viewState),compareBy:anCompareIds(config.compareBy),...(anRootAnalysisType(config)==='root-conditional'?{rootGrouping:anConditionalGrouping(config),whenValues:(config.whenValues||[]).map(v=>({...v}))}:{}),conditions:(config.conditions||[]).map(q=>({...q}))}:{})};explorerUi.editId=config.id;explorerUi.savedSignature=null;explorerUi.collapsed=false;anUi.tab='Builder';draw();
  const panel=body.querySelector('.rv-explorer');panel?.scrollIntoView({block:'nearest'});panel?.querySelector('input')?.focus();
 }
 function legacyAnalysisExplorer(src){
  ensureExplorer(src);
  const ui=explorerUi,panel=$('section','rv-explorer'),head=$('div','rv-explorer-header'),title=$('h3','','Edit saved comparison'),headActions=$('div','rv-tools');
  const reset=btn(ui.editId?'Cancel edit':'Reset',()=>{if(ui.editId)anUi.tab='Overview';ui.draft=rootLinkedDraft(src,ui.draft.level,ui.draft.range);ui.editId=null;ui.savedSignature=null;ui.collapsed=false;draw();},'rv-explorer-quiet');
  add(headActions,reset);add(head,title,headActions);
  const editor=$('section','rv-visual-card rv-explorer-editor'),result=$('section','rv-explorer-result');
  editor.append(head);panel.append(editor);body.append(panel);if(ui.collapsed){panel.classList.add('rv-explorer-collapsed');return;}panel.append(result);
  const d=ui.draft,bar=$('div','rv-explorer-bar'),searchBox=$('div','rv-explorer-searchbox'),searchLine=$('div','rv-explorer-searchline'),magnify=$('span','rv-explorer-searchicon','⌕'),input=anInput('','Search column or value…','search'),menu=$('div','rv-explorer-menu'),controls=$('div','rv-explorer-scope');
  const listId='rv-explorer-'+uid();menu.id=listId;menu.setAttribute('role','listbox');menu.hidden=true;
  input.classList.add('rv-explorer-input');input.setAttribute('role','combobox');input.setAttribute('aria-label','Search observation fields and values');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',listId);input.setAttribute('aria-expanded','false');magnify.setAttribute('aria-hidden','true');
  add(searchLine,magnify,input);add(searchBox,searchLine,menu);
  const period=anSelect(anLevels,d.level),range=anSelect(anComparisonRanges,d.range);period.disabled=!!ui.editId;
  period.setAttribute('aria-label','Observation period');range.setAttribute('aria-label','Date range');
  add(controls,anField('Period',period),anField('Date range',range));
  add(bar,txt('Search columns & values','rv-explorer-label'),searchBox);
  const chips=$('div','rv-explorer-chips'),summary=$('div','rv-explorer-summary'),options=$('div','rv-explorer-options'),generated=$('div','rv-explorer-generated'),saveSlot=$('div','rv-explorer-save-slot'),message=txt('','rv-explorer-message');
  message.setAttribute('role','status');add(editor,bar,chips,summary,options,generated,saveSlot,message);
  let index=[],fields=[],sourceRows=[],matchedRows=[],conditionError='',suggestions=[],highlight=-1,suggestLimit=12,lastQuery='',menuRequested=false;
  const setMenu=(on)=>{menu.hidden=!on;input.setAttribute('aria-expanded',String(on));if(!on){highlight=-1;input.removeAttribute('aria-activedescendant');}};
  function refreshIndex(){
   fields=anExplorerFilterFields(src.data,src.category.id,d.level);
   const [from,to]=anStatsRange(d.range,today());sourceRows=anStatsRows(src.data,{asset:src.category.name,level:d.level,from,to});
   try{const conditions=anExplorerConditions(src.data,src.category.id,d.level,d.filters);matchedRows=anExplorerMatching(sourceRows,fields,conditions);conditionError='';}
   catch(e){matchedRows=[];conditionError=e.message;}
   index=anExplorerIndex(matchedRows,fields);
  }
  function selectSuggestion(s){
   if(!s||busy)return;
   const currentField=fields.find(f=>f.value===s.field);if(!currentField)return;
   if(s.kind==='analyze'){d.measure=s.field;if(d.group===s.field)d.group='all:rows';}
   else if(!d.filters.some(f=>f.field===s.field&&anNorm(f.value)===anNorm(s.value)))d.filters.push({field:s.field,value:s.value});
   ui.savedSignature=null;input.value='';suggestLimit=12;lastQuery='';refresh();
   if(s.kind==='filter'){menuRequested=true;input.focus();showSuggestions();}else{menuRequested=false;setMenu(false);}
  }
  function highlightItem(i){
   highlight=i;const nodes=[...menu.querySelectorAll('[role=option]')];
   nodes.forEach((node,n)=>{node.setAttribute('aria-selected',String(n===i));node.classList.toggle('rv-explorer-option-active',n===i);});
   if(nodes[i]){input.setAttribute('aria-activedescendant',nodes[i].id);nodes[i].scrollIntoView({block:'nearest'});}else input.removeAttribute('aria-activedescendant');
  }
  function showSuggestions(){
   if(!panel.isConnected||busy)return;
   const q=input.value;if(q!==lastQuery){suggestLimit=12;lastQuery=q;}
   const available=anExplorerSuggestions(index,q,d.filters),shownFields=available.fields.slice(0,suggestLimit),shownValues=available.values.slice(0,suggestLimit);
   menu.replaceChildren();suggestions=[];highlight=-1;input.removeAttribute('aria-activedescendant');
   function addList(label,items){
    if(!items.length)return;menu.append(txt(label,'rv-explorer-menu-title'));
    for(const s of items){
     const b=$('div','rv-explorer-option'),left=$('div','rv-grow'),kind=txt(s.kind==='analyze'?'Analyze':'Filter','rv-explorer-kind');
     b.id=listId+'-'+suggestions.length;b.setAttribute('role','option');b.setAttribute('aria-selected','false');
     if(s.kind==='analyze'){add(left,$('strong','',s.label));if(s.root)left.append(txt('Root','rv-explorer-root'));}
     else{add(left,$('strong','',s.value),txt(s.label+(s.root?' · Root':''),'rv-muted'));kind.textContent=s.count+' rows';}
     add(b,left,kind);const n=suggestions.length;suggestions.push(s);b.addEventListener('pointerdown',e=>e.preventDefault());b.addEventListener('click',()=>selectSuggestion(s));b.addEventListener('pointerenter',()=>highlightItem(n));menu.append(b);
    }
   }
   addList('Analyze a column',shownFields);addList('Filter by value',shownValues);
   if(!suggestions.length)menu.append(txt(conditionError||'No matching fields or values.','rv-explorer-no-suggestions'));
   if(available.fields.length>shownFields.length||available.values.length>shownValues.length){
    const more=btn('Show more results',()=>{suggestLimit+=20;showSuggestions();},'rv-explorer-more');more.addEventListener('pointerdown',e=>e.preventDefault());menu.append(more);
   }
   setMenu(true);
  }
  input.onfocus=()=>{menuRequested=true;showSuggestions();};
  input.oninput=()=>{menuRequested=true;showSuggestions();};
  input.onblur=e=>{if(!menu.contains(e.relatedTarget)){menuRequested=false;setMenu(false);}};
  menu.addEventListener('focusout',e=>{if(!menu.contains(e.relatedTarget)&&e.relatedTarget!==input){menuRequested=false;setMenu(false);}});
  input.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();menuRequested=false;setMenu(false);}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(menu.hidden){showSuggestions();}if(suggestions.length)highlightItem(highlight<0?(e.key==='ArrowDown'?0:suggestions.length-1):(highlight+(e.key==='ArrowDown'?1:-1)+suggestions.length)%suggestions.length);}
   if(e.key==='Enter'){e.preventDefault();if(!menu.hidden&&suggestions.length)selectSuggestion(suggestions[highlight<0?0:highlight]);else showSuggestions();}
  };
  period.onchange=()=>{ui.draft=explorerDraft(src,period.value,d.range);ui.savedSignature=null;draw();};
  range.onchange=()=>{d.range=range.value;ui.savedSignature=null;refresh();};
  function filterChips(target,filters){
   for(const f of filters){const field=fields.find(x=>x.value===f.field),chip=$('div','rv-explorer-chip'+(field?.root?' rv-explorer-root-chip':''));
    add(chip,txt(field?(field.calendar?field.label:field.name):'Missing column','rv-explorer-chip-label'),$('strong','',f.value));
    const x=btn('×',()=>{d.filters=d.filters.filter(q=>q!==f);ui.savedSignature=null;refresh();},'rv-explorer-chip-remove');x.setAttribute('aria-label','Remove '+(field?.name||'missing column')+': '+f.value);chip.append(x);target.append(chip);}
  }
  function signature(){return JSON.stringify([d.level,d.range,d.group,d.measure,d.metric,d.chart,d.filters]);}
  function refresh(){
   refreshIndex();chips.replaceChildren();summary.replaceChildren();options.replaceChildren();generated.replaceChildren();saveSlot.replaceChildren();result.replaceChildren();message.textContent='';
   chips.hidden=!d.filters.length;if(d.filters.length){filterChips(chips,d.filters);const clear=btn('Clear filters',()=>{d.filters=[];ui.savedSignature=null;refresh();},'rv-explorer-clear');chips.append(clear);}
   summary.textContent=conditionError||matchedRows.length+' / '+sourceRows.length+' matching observations';
   if(conditionError)summary.classList.add('rv-explorer-error');else summary.classList.remove('rv-explorer-error');
   const measureChoices=anComparisonFields(src.data,src.category.id,d.level),groupChoices=anComparisonFields(src.data,src.category.id,d.level,true).filter(f=>f.value!==d.measure);
   const g=anSelect([{label:'Choose a group',value:''},...groupChoices],groupChoices.some(x=>x.value===d.group)?d.group:'');
   const m=anSelect([{label:'Choose a column',value:''},...measureChoices],measureChoices.some(x=>x.value===d.measure)?d.measure:'');
   const metric=anSelect([{label:'Frequency (%)',value:'percent'},{label:'Count',value:'count'}],d.metric);
   g.onchange=()=>{d.group=g.value;ui.savedSignature=null;refresh();};
   m.onchange=()=>{d.measure=m.value;if(d.measure===d.group)d.group='all:rows';ui.savedSignature=null;refresh();};
   metric.onchange=()=>{d.metric=metric.value;ui.savedSignature=null;refresh();};
   const templates=$('div','rv-explorer-template-field'),tiles=$('div','rv-explorer-template-grid');
   for(const chart of anComparisonCharts){const b=btn('',()=>{d.chart=chart.value;ui.savedSignature=null;refresh();},'rv-explorer-template');b.setAttribute('aria-pressed',String(d.chart===chart.value));b.setAttribute('aria-label',chart.label+' chart template');add(b,anTemplateIcon(chart.value),$('span','',chart.label));tiles.append(b);}
   add(templates,txt('Chart template','rv-explorer-label'),tiles);
   add(options,anField('Group by',g),anField('Analyze column',m),anField('Calculation',metric),templates);
   m.disabled=!measureChoices.length;g.disabled=!measureChoices.length;
   const card=$('section','rv-explorer-live rv-visual-card'),heading=$('div','rv-explorer-preview-header'),left=$('div','rv-grow'),badge=$('span','rv-explorer-chart-badge'),chartTitle=$('h3','rv-explorer-preview-title','Preview'),chartMeta=txt(src.category.name+' · '+d.level+' · '+d.range,'rv-explorer-preview-meta');
   add(left,txt('Live preview','rv-explorer-preview-kicker'),chartTitle,chartMeta);add(heading,left,badge);card.append(heading);result.append(card);
   const generatedLabel=txt('Generated title','rv-explorer-label'),generatedTitle=$('strong','','—');add(generated,generatedLabel,generatedTitle);
   function blank(text){badge.textContent=d.chart==='auto'?'Automatic':anComparisonChartLabel(d.chart);const empty=$('div','rv-explorer-preview-empty');add(empty,anTemplateIcon(d.chart),txt(text,'rv-muted'));card.append(empty);}
   function makeSave(stats){
    const saved=ui.savedSignature===signature(),saveBtn=btn(ui.editId?'Save changes':saved?'Added to Overview':'+ Add to Overview',async()=>{
     if(busy)return;
     const config={...d,filters:d.filters.map(f=>({...f}))},editId=ui.editId;let savedConfig;
     const ok=await commitProfiles(()=>{const current=store.profiles.find(x=>x.id===src.profile.id);if(!current||!sourceCategories(current).some(c=>c.id===src.category.id))throw Error('Data source is unavailable.');savedConfig=anSaveComparison(anProfileData(current),src.category.id,config,editId);});
     if(ok){finishAnalysisSave(src,savedConfig,d);return;}draw();
    },'rv-primary rv-explorer-save');saveBtn.disabled=saved||!stats;saveSlot.append(saveBtn);
   }
   let stats=null;
   if(!measureChoices.length)blank('Add columns in Entry or choose another period.');
   else if(!d.measure)blank('Choose a column to see the chart.');
   else try{
    stats=anComputeComparison(src.data,src.category.id,src.category.name,d);
    chartTitle.textContent=stats.title;generatedTitle.textContent=stats.title;badge.textContent=anVisualChartLabel(stats);
    if(stats.filters.length){const badges=$('div','rv-explorer-chips rv-explorer-preview-filters');for(const f of stats.filters){const chip=$('div','rv-explorer-chip');add(chip,txt(f.label,'rv-explorer-chip-label'),$('strong','',f.value));badges.append(chip);}card.append(badges);}
    if(d.chart==='stacked'&&stats.effective!=='stacked')card.append(txt('Stacked bars cannot represent these values accurately. Showing '+anComparisonChartLabel(stats.effective)+'.','rv-analysis-notice'));
    if(!stats.eligible){anRenderDataPeriod(card,stats.dataDates);const empty=$('div','rv-explorer-preview-empty');add(empty,anTemplateIcon(stats.effective==='distribution'?'grouped':stats.effective),txt('No matching populated observations.','rv-muted'));card.append(empty);}
    else anRenderComparison(card,stats);
   }catch(e){blank(e.message);}
   makeSave(stats);
   if(menuRequested&&!menu.hidden)showSuggestions();
  }
  refresh();
 }
 function rootLinkedDraft(src,level='Daily',range='All Time'){
  return {version:1,type:'root-linked',categoryId:src.category.id,level,rootId:anRootColumn(src.data,src.category.id,level)?.id||'',rootMode:'',rootValue:'',dimensions:[],focusValues:{},viewState:anCompactViewState(),filters:[],compareBy:[],rootGrouping:'combined',whenValues:[],conditions:[],metric:'percent',chart:'auto',range};
 }
 function finishAnalysisSave(src,saved,draft){
  // Save only analysis definitions; never write observations here.
  explorerUi.editId=null;explorerUi.savedSignature=null;explorerUi.collapsed=false;
  explorerUi.draft=rootLinkedDraft(src,draft.level,draft.range);recentAnalysisId=saved.id;anUi.tab='Overview';draw();
 }
 function startNewAnalysis(src){
  ensureExplorer(src);explorerUi.draft=rootLinkedDraft(src,explorerUi.draft.level,explorerUi.draft.range);explorerUi.editId=null;explorerUi.savedSignature=null;explorerUi.collapsed=false;anUi.tab='Builder';draw();
 }
 function renderDashboardSource(src,dashboard=true){
  if(dashboard&&src.category&&src.data)ensureExplorer(src);
  const source=$('section','rv-root-source'),profiles=store.profiles,cats=sourceCategories(src.profile);
  const profile=anSelect(profiles.map(pr=>({label:pr.name,value:pr.id})),src.profile?.id||'');
  const category=anSelect(cats.length?cats.map(c=>({label:c.name,value:c.id})):[{label:'No categories',value:''}],src.category?.id||'');
  const period=anSelect(anLevels,explorerUi.draft?.level||anUi.level),range=anSelect(anComparisonRanges,explorerUi.draft?.range||'All Time');
  profile.disabled=!profiles.length;category.disabled=!cats.length;period.disabled=!src.category||!!explorerUi.editId;range.disabled=!src.category;
  profile.setAttribute('aria-label','Overview profile');category.setAttribute('aria-label','Overview category');period.setAttribute('aria-label','Overview observation period');range.setAttribute('aria-label','Overview date range');
  function switchSource(){explorerUi.source=null;explorerUi.editId=null;explorerUi.savedSignature=null;anUi.statsField='';anUi.conditions=[];individualUi.focus='';individualUi.expanded=false;draw();}
  profile.onchange=()=>{overviewSource.profileId=profile.value;overviewSource.categoryId=null;switchSource();};
  category.onchange=()=>{overviewSource.categoryId=category.value;switchSource();};
  period.onchange=()=>{if(!src.category||explorerUi.editId)return;explorerUi.draft=rootLinkedDraft(src,period.value,range.value);explorerUi.savedSignature=null;draw();};
  range.onchange=()=>{if(!explorerUi.draft)return;explorerUi.draft.range=range.value;explorerUi.savedSignature=null;draw();};
  add(source,anField('Profile',profile),anField('Category',category));if(dashboard)add(source,anField('Period',period),anField('Date range',range));else{
   source.classList.add('rv-root-source-compact','rv-overview-source');
   const create=btn('+ New analysis',()=>startNewAnalysis(src),'rv-primary rv-overview-create');
   create.disabled=!src.category||!src.data;source.append(create);
  }body.append(source);
 }
 function analysisExplorer(src){
  ensureExplorer(src);
  if(explorerUi.draft.type==='comparison'){legacyAnalysisExplorer(src);return;}
  const ui=explorerUi,d=ui.draft=anNormalizeBehavior(ui.draft),panel=$('section','rv-explorer rv-root-explorer'),editor=$('section','rv-visual-card rv-explorer-editor rv-root-editor'),result=$('section','rv-explorer-result'),head=$('div','rv-explorer-header'),headActions=$('div','rv-tools');
  const reset=btn(ui.editId?'Cancel edit':'Reset',()=>{if(ui.editId)anUi.tab='Overview';ui.draft=rootLinkedDraft(src,d.level,d.range);if(!ui.editId&&d.type==='root-conditional'&&ui.draft.rootId){ui.draft.type=d.type;ui.draft.rootMode='all';}ui.editId=null;ui.savedSignature=null;ui.collapsed=false;draw();},'rv-explorer-quiet');
  add(headActions,reset);add(head,$('h3','',ui.editId?'Edit linked analysis':'New analysis'),headActions);editor.append(head);panel.append(editor);body.append(panel);
  if(ui.collapsed){panel.classList.add('rv-explorer-collapsed');return;}panel.append(result);
  const isConditional=d.type==='root-conditional';
  if(isConditional){d.compareBy=anCompareIds(d.compareBy);d.rootGrouping=anConditionalGrouping(d);d.whenValues=Array.isArray(d.whenValues)?d.whenValues:[];}
  const modes=$('div','rv-analysis-modes');
  for(const mode of anRootAnalysisModes){
   const b=btn(mode.label,()=>{if(d.type===mode.type)return;d.type=mode.type;if(!anRootChartTemplates(d.type,d.level).some(t=>t.value===d.chart))d.chart='auto';d.compareBy=[];d.whenValues=[];d.conditions=[];
    if(mode.type==='root-conditional'){d.rootGrouping='combined';const current=anRootColumn(src.data,src.category.id,d.level);if(current&&(!d.rootMode||d.rootId!==current.id)){d.rootId=current.id;d.rootMode='all';d.rootValue='';d.dimensions=[];d.filters=[];}}
    ui.savedSignature=null;draw();},'rv-analysis-mode');
   b.setAttribute('aria-pressed',String(anRootAnalysisType(d)===mode.type));modes.append(b);
  }
  editor.append(modes);
  const rootBox=$('div','rv-root-picker'),rootHead=$('div','rv-root-picker-head'),rootLabel=$('span','rv-root-label'),rootSelection=$('div','rv-root-selection'),rootSearch=anInput('','Search Root value…','search'),rootChoices=$('div','rv-root-choices');
  rootSearch.classList.add('rv-root-search');rootSearch.setAttribute('aria-label','Search Root values');
  add(rootHead,txt(isConditional?'Root grouping':'Root','rv-explorer-label'),rootLabel);add(rootBox,rootHead,rootSelection,rootSearch,rootChoices);
  const links=$('div','rv-root-linked'),linkHead=$('div','rv-root-link-head'),branchSearch=anInput('','Search linked columns & values…','search'),linkList=$('div','rv-root-link-list'),summary=txt('','rv-root-match-summary'),filters=$('div','rv-root-active-filters'),selected=$('div','rv-root-selected-fields'),relations=$('div','rv-analysis-relationship-editor'),settings=$('div','rv-root-settings'),generated=$('div','rv-explorer-generated'),saveSlot=$('div','rv-explorer-save-slot');
  branchSearch.setAttribute('aria-label','Search linked columns and values');branchSearch.classList.add('rv-root-branch-search');
  const conditionalBuilder=$('div','rv-conditional-builder'),optionsButton=btn('Chart options · '+anComparisonChartLabel(d.chart),()=>{advancedOpen=!advancedOpen;settings.hidden=!advancedOpen;optionsButton.setAttribute('aria-expanded',String(advancedOpen));},'rv-conditional-options');
  let pickerMode=!d.compareBy?.length&&!d.filters.length?'when':!d.dimensions.length?'then':'',pickerQuery='',advancedOpen=d.chart!=='auto',whenField='';
  optionsButton.setAttribute('aria-label','Chart options');optionsButton.setAttribute('aria-expanded',String(advancedOpen));
  if(isConditional){settings.hidden=!advancedOpen;add(links,conditionalBuilder,optionsButton,settings,saveSlot);}
  else{add(linkHead,$('h4','','Linked columns'),summary);add(links,linkHead,txt('Choose + to analyze a column; choose a value to filter rows.','rv-root-link-hint'),branchSearch,filters,linkList,selected,relations,settings,generated,saveSlot);}
  add(editor,rootBox,links);
  let scope=null,branchIndex=[],matched=[],filterError='',rootLimit=8,rootSearchOpen=!d.rootMode,expanded=new Set();
  const clearSaved=()=>{ui.savedSignature=null;};
  function selectFlowRoot(mode,grouping='combined',value=''){
   if(!scope?.root)return;
   const changedRoot=d.rootId!==scope.root.id;
   if(changedRoot){d.dimensions=[];d.compareBy=[];d.filters=[];d.whenValues=[];d.conditions=[];pickerMode='when';pickerQuery='';whenField='';}
   d.rootId=scope.root.id;d.rootMode=mode;d.rootGrouping=grouping;d.rootValue=value;
   rootSearch.value='';rootLimit=8;rootSearchOpen=!mode;clearSaved();refresh();
  }
  function selectRoot(mode,value=''){
   if(isConditional){selectFlowRoot(mode,d.rootGrouping,value);return;}
   if(!scope?.root)return;
   const same=d.rootId===scope.root.id&&d.rootMode===mode&&(mode!=='one'||anNorm(d.rootValue)===anNorm(value));
   if(!same){d.rootId=scope.root.id;d.rootMode=mode;d.rootValue=value;d.dimensions=[];d.filters=[];clearSaved();expanded=new Set();}
   rootSearch.value='';branchSearch.value='';rootSearchOpen=false;rootLimit=8;refresh();
  }
  function unsetRoot(){
   d.rootId=scope?.root?.id||'';d.rootMode='';d.rootValue='';d.dimensions=[];d.filters=[];branchSearch.value='';rootSearch.value='';rootSearchOpen=true;rootLimit=8;expanded=new Set();clearSaved();refresh();rootSearch.focus();
  }
  function matchesQuery(label,query){return anNorm(query).split(' ').filter(Boolean).every(w=>anNorm(label).includes(w));}
  function matchingRoots(){return (scope?.roots||[]).filter(v=>matchesQuery((scope?.root?.name||'')+' '+v.value,rootSearch.value));}
  function renderRootChoices(){
   rootChoices.replaceChildren();rootChoices.hidden=!scope?.root||(!rootSearchOpen&&!!d.rootMode);
   if(rootChoices.hidden)return;
   const q=anClean(rootSearch.value),items=matchingRoots();
   if(!isConditional&&(!q||matchesQuery(scope.root.name+' all roots',q))){
    const all=btn('All Root values',()=>selectRoot('all'),'rv-root-choice');all.setAttribute('aria-pressed',String(d.rootId===scope.root.id&&d.rootMode==='all'));all.disabled=!scope.valid.length;all.append(txt(scope.valid.length+' rows','rv-root-choice-count'));rootChoices.append(all);
   }
   for(const entry of items.slice(0,rootLimit)){
    const b=btn('',()=>selectRoot('one',entry.value),'rv-root-choice');b.setAttribute('aria-pressed',String(d.rootId===scope.root.id&&d.rootMode==='one'&&anNorm(d.rootValue)===anNorm(entry.value)));add(b,$('span','',entry.value),txt(entry.count+' rows','rv-root-choice-count'));rootChoices.append(b);
   }
   if(items.length>rootLimit)rootChoices.append(btn('Show more ('+(items.length-rootLimit)+')',()=>{rootLimit+=20;renderRootChoices();},'rv-explorer-quiet rv-root-more'));
   if(!items.length)rootChoices.append(txt(q?'No matching Root values.':'No saved Root values in this date range.','rv-root-muted'));
  }
  rootSearch.onfocus=()=>{rootSearchOpen=true;renderRootChoices();};
  rootSearch.oninput=()=>{rootSearchOpen=true;rootLimit=8;renderRootChoices();};
  rootSearch.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(d.rootMode){rootSearchOpen=false;renderRootChoices();}}
   if(e.key==='Enter'){e.preventDefault();const items=matchingRoots(),exact=items.find(v=>anNorm(v.value)===anNorm(rootSearch.value));if(exact)selectRoot('one',exact.value);else if(items.length===1)selectRoot('one',items[0].value);else if(!isConditional&&(anNorm(rootSearch.value)==='all roots'||anNorm(rootSearch.value)==='all root values'))selectRoot('all');}
  };
  function toggleDimension(id){d.dimensions=d.dimensions.includes(id)?d.dimensions.filter(x=>x!==id):[...d.dimensions,id];clearSaved();refresh();}
  function toggleFilter(field,value){
   const existing=d.filters.find(f=>f.field===field&&anNorm(f.value)===anNorm(value));
   d.filters=existing?d.filters.filter(f=>f!==existing):[...d.filters,{field,value}];clearSaved();refresh();
  }
  function makeChip(label,value,remove,cls=''){
   const chip=$('div','rv-explorer-chip '+cls);if(label)chip.append(txt(label,'rv-explorer-chip-label'));chip.append($('strong','',value));
   if(remove){const x=btn('×',remove,'rv-explorer-chip-remove');x.setAttribute('aria-label','Remove '+(label?label+': ':'')+value);chip.append(x);}return chip;
  }
  function renderFilters(){
   filters.replaceChildren();filters.hidden=!d.filters.length;
   for(const f of d.filters){
    const field=scope.branches.find(b=>b.value===f.field);
    filters.append(makeChip(field?.name||'Missing column',f.value,()=>toggleFilter(f.field,f.value)));
   }
   if(d.filters.length)filters.append(btn('Clear filters',()=>{d.filters=[];clearSaved();refresh();},'rv-explorer-clear'));
  }
  function renderLinkedList(){
   linkList.replaceChildren();const query=branchSearch.value;
   for(const entry of branchIndex){
    const field=entry.field,id=field.value,included=d.dimensions.includes(id),fieldMatch=matchesQuery(field.name,query),shown=entry.values.filter(v=>fieldMatch||matchesQuery(field.name+' '+v.value,query));
    if(!fieldMatch&&!shown.length)continue;
    if(!entry.values.length&&!included&&!d.filters.some(f=>f.field===id))continue;
    const section=$('div','rv-root-link'+(included?' rv-root-link-active':'')),header=btn('',()=>toggleDimension(id),'rv-root-link-select');
    header.setAttribute('aria-pressed',String(included));header.setAttribute('aria-label',(included?'Remove ':'Include ')+field.name+' in analysis');
    const mark=$('span','rv-root-link-check',included?'✓':'+');
    add(header,$('span','rv-root-link-name',field.name),mark);section.append(header);
    const values=$('div','rv-root-link-values'),limit=expanded.has(id)?shown.length:6;
    for(const entryValue of shown.slice(0,limit)){
     const active=d.filters.some(f=>f.field===id&&anNorm(f.value)===anNorm(entryValue.value));
     const chip=btn(entryValue.value,()=>toggleFilter(id,entryValue.value),'rv-root-link-value');chip.title=entryValue.count+' matching rows · '+(active?'Remove filter':'Filter by this value');chip.setAttribute('aria-label',(active?'Remove filter ':'Filter ')+field.name+': '+entryValue.value);chip.setAttribute('aria-pressed',String(active));values.append(chip);
    }
    if(shown.length>limit)values.append(btn('+'+(shown.length-limit)+' more',()=>{expanded.add(id);renderLinkedList();},'rv-root-link-more'));
    if(values.children.length)section.append(values);
    else section.append(txt('No matching values','rv-root-muted'));
    linkList.append(section);
   }
   if(!linkList.children.length)linkList.append(txt(query?'No linked columns or values found.':'No linked values in the matching rows.','rv-root-muted'));
  }
  branchSearch.oninput=renderLinkedList;
  function renderSelected(){
   selected.replaceChildren();add(selected,txt('Analyze columns','rv-explorer-label'));
   if(!d.dimensions.length){selected.append(txt('Select linked columns using +. Each column is analyzed independently.','rv-root-muted'));return;}
   const line=$('div','rv-root-analysis-fields');
   d.dimensions.forEach(id=>{const field=scope.branches.find(b=>b.value===id);line.append(makeChip('',field?.name||'Missing column',()=>toggleDimension(id),'rv-root-dimension-chip'));});
   selected.append(line);
  }
  function renderRelationships(){relations.replaceChildren();relations.hidden=true;}
  function toggleCompare(id){
   if(d.compareBy.includes(id)){d.compareBy=d.compareBy.filter(x=>x!==id);d.whenValues=d.whenValues.filter(v=>v.field!==id);if(whenField===id){whenField='';pickerMode='when';}}
   else d.compareBy=[...d.compareBy,id];clearSaved();refresh();
  }
  function toggleWhenValue(field,value){
   const current=d.whenValues.find(v=>v.field===field);
   d.whenValues=d.whenValues.filter(v=>v.field!==field);
   if(!current||anNorm(current.value)!==anNorm(value))d.whenValues.push({field,value});
   clearSaved();refresh();
  }
  function renderConditional(){
   conditionalBuilder.replaceChildren();
   const fields=anExplorerIndex(scope.selected,scope.branches),name=id=>scope.branches.find(f=>f.value===id)?.name||'Missing column';
   const steps=[
    {id:'when',label:'When',items:d.compareBy,empty:'Choose the starting column(s)',toggle:toggleCompare},
    {id:'then',label:'Then',items:d.dimensions,empty:'Choose which outcomes to measure',toggle:toggleDimension},
    {id:'conditions',label:'Filters',items:d.filters,empty:'Optional · match specific values'}
   ];
   for(const step of steps){
    const box=$('section','rv-conditional-step'),head=$('div','rv-conditional-step-head'),open=pickerMode===step.id;
    const action=btn(open?'Done':'+ Add',()=>{pickerMode=open?(step.id==='when'&&d.compareBy.length&&!d.dimensions.length?'then':''):step.id;pickerQuery='';whenField='';renderConditional();},'rv-conditional-action');action.setAttribute('aria-expanded',String(open));action.setAttribute('aria-label',(open?'Done selecting ':'Add ')+step.label.toLowerCase());
    add(head,$('h4','',step.label),action);box.append(head);
    const chosen=$('div','rv-conditional-selected'+(step.id==='conditions'?'':' rv-flow-chosen'));
    for(const item of step.items){
     if(step.id==='conditions'){
      const chip=makeChip(name(item.field),item.value,()=>toggleFilter(item.field,item.value));
      const remove=chip.querySelector('.rv-explorer-chip-remove');if(remove)remove.setAttribute('aria-label','Remove filter: '+name(item.field)+' = '+item.value);
      chosen.append(chip);continue;
     }
     const line=$('div','rv-flow-chosen-row'),controls=$('div','rv-flow-chosen-actions'),remove=btn('×',()=>step.toggle(item),'rv-explorer-chip-remove');
     remove.setAttribute('aria-label','Remove '+step.label.toLowerCase()+': '+name(item));
     if(step.id==='when'){
      const values=d.whenValues.filter(f=>f.field===item),active=pickerMode==='when-value'&&whenField===item;
      const valueButton=btn(values.length?values.map(v=>v.value).join(' + '):'All values',()=>{pickerMode=active?'':'when-value';whenField=active?'':item;pickerQuery='';renderConditional();},'rv-flow-value-button');
      valueButton.setAttribute('aria-label','Filter When: '+name(item));valueButton.setAttribute('aria-expanded',String(active));controls.append(valueButton);
     }
     controls.append(remove);add(line,$('strong','',name(item)),controls);chosen.append(line);
     if(step.id==='when'&&pickerMode==='when-value'&&whenField===item){
      const values=fields.find(f=>f.field.value===item)?.values||[],choices=$('div','rv-conditional-condition-values rv-flow-when-values');
      const clear=btn('All values',()=>{d.whenValues=d.whenValues.filter(v=>v.field!==item);clearSaved();refresh();},'rv-root-link-value');clear.setAttribute('aria-pressed',String(!d.whenValues.some(v=>v.field===item)));clear.setAttribute('aria-label','All When values: '+name(item));choices.append(clear);
      for(const entry of values){const active=d.whenValues.some(f=>f.field===item&&anNorm(f.value)===anNorm(entry.value)),b=btn(entry.value,()=>toggleWhenValue(item,entry.value),'rv-root-link-value');b.setAttribute('aria-pressed',String(active));b.setAttribute('aria-label',(active?'Clear When value ':'Set When value ')+name(item)+' = '+entry.value);choices.append(b);}
      if(!values.length)choices.append(txt('No recorded values in this scope.','rv-root-muted'));
      chosen.append(choices);
     }
    }
    if(step.items.length)box.append(chosen);else box.append(txt(step.empty,'rv-root-muted'));
    if(open){
     const picker=$('div','rv-conditional-picker'),search=anInput(pickerQuery,step.id==='conditions'?'Search column or value…':'Search columns…','search'),list=$('div','rv-conditional-field-list');
     search.setAttribute('aria-label','Search '+step.label.toLowerCase()+' options');
     function renderChoices(){
      list.replaceChildren();
      for(const entry of fields){
       const field=entry.field,id=field.value,fieldMatch=matchesQuery(field.name,pickerQuery);
       if(step.id==='conditions'){
        const values=entry.values.filter(v=>fieldMatch||matchesQuery(field.name+' '+v.value,pickerQuery));if(!values.length)continue;
        const group=$('div','rv-conditional-condition-group'),choices=$('div','rv-conditional-condition-values');group.append(txt(field.name,'rv-explorer-label'));
        for(const item of values){const active=d.filters.some(f=>f.field===id&&anNorm(f.value)===anNorm(item.value)),b=btn(item.value,()=>toggleFilter(id,item.value),'rv-root-link-value');b.setAttribute('aria-pressed',String(active));b.setAttribute('aria-label',(active?'Remove condition ':'Add condition ')+field.name+' = '+item.value);choices.append(b);}
        group.append(choices);list.append(group);
       }else if(fieldMatch){
        const active=step.items.includes(id),b=btn('',()=>step.toggle(id),'rv-conditional-field');
        b.setAttribute('aria-pressed',String(active));b.setAttribute('aria-label',(active?'Remove ':'Select ')+step.label.toLowerCase()+': '+field.name);
        add(b,$('span','',field.name),$('span','rv-root-link-check',active?'✓':'+'));list.append(b);
       }
      }
      if(!list.children.length)list.append(txt('No matching options.','rv-root-muted'));
     }
     search.oninput=()=>{pickerQuery=search.value;renderChoices();};renderChoices();add(picker,search,list);box.append(picker);
    }

    if(step.id==='conditions'&&step.items.length)box.append(txt('All conditions must match the same row.','rv-root-muted'));
    conditionalBuilder.append(box);
    if(step.id==='when'){const arrow=$('div','rv-flow-arrow','↓');arrow.setAttribute('aria-hidden','true');conditionalBuilder.append(arrow);}
   }
   if(d.whenValues.length+d.filters.length>1)conditionalBuilder.append(txt('All selected values and filters must match the same row.','rv-root-muted'));
   if(filterError||d.filters.length||d.whenValues.length)conditionalBuilder.append(txt(filterError||matched.length+' / '+scope.selected.length+' matching rows','rv-conditional-coverage'));
  }
  function renderSettings(){
   settings.replaceChildren();optionsButton.textContent='Chart options · '+anComparisonChartLabel(d.chart);
   const metric=anSelect([{label:'Frequency (%)',value:'percent'},{label:'Count',value:'count'}],d.metric);
   metric.onchange=()=>{d.metric=metric.value;clearSaved();refresh();};
   const templates=$('div','rv-explorer-template-field'),tiles=$('div','rv-explorer-template-grid');
   for(const chart of anRootChartTemplates(anRootAnalysisType(d),d.level)){const b=btn('',()=>{d.chart=chart.value;clearSaved();refresh();},'rv-explorer-template');b.setAttribute('aria-label',chart.label+' chart template');b.setAttribute('aria-pressed',String(d.chart===chart.value));add(b,anTemplateIcon(chart.value),$('span','',chart.label));tiles.append(b);}
   add(templates,txt('Chart template','rv-explorer-label'),tiles);
   const template=anRootTemplate(d.chart,d.level,d.behaviorPeriod);
   if(template)templates.append(txt(template.behavior?'Switch Weekly, Monthly or Yearly directly on the chart.':isConditional?'A separate chart for each When value and Then column.':'Summarizes all selected rows for each column.','rv-root-muted'));
   add(settings,anField('Calculation',metric),templates);
  }
  function signature(){return JSON.stringify([d.type,d.level,d.range,d.rootId,d.rootMode,d.rootValue,isConditional?d.rootGrouping:null,d.dimensions,d.filters,d.compareBy,d.whenValues,d.conditions,d.metric,d.chart,d.behaviorPeriod,d.focusValues,d.viewState]);}
  function renderResult(){
   result.replaceChildren();generated.replaceChildren();saveSlot.replaceChildren();
   const ready=!!scope.root&&scope.root.id===d.rootId&&!!d.rootMode;
   const card=$('section','rv-explorer-live rv-visual-card rv-root-preview'),head=$('div','rv-explorer-preview-header'),left=$('div','rv-grow'),badge=$('span','rv-explorer-chart-badge'),title=$('h3','rv-explorer-preview-title',anRootAnalysisLabel(d)+' preview'),meta=txt(src.profile.name+' / '+src.category.name+' · '+d.level+' · '+d.range,'rv-explorer-preview-meta');
   add(left,txt('Live preview','rv-explorer-preview-kicker'),title,meta);add(head,left);card.append(head);result.append(card);
   const generatedTitle=$('strong','','—');add(generated,txt('Generated title','rv-explorer-label'),generatedTitle);
   let stats=null;
   function blank(message){const empty=$('div','rv-explorer-preview-empty');add(empty,anTemplateIcon(d.chart),txt(message,'rv-muted'));card.append(empty);}
   if(!scope.root)blank('Set a Root column in Entry to explore its linked observations.');
   else if(!ready)blank(d.rootMode?'Root changed. Select the current Root again.':'Select a Root value to explore its linked columns.');
   else if(isConditional&&!d.compareBy.length&&!d.filters.length)blank('Choose When columns to start the analysis.');
   else if(!d.dimensions.length)blank(isConditional?'Choose Then columns to see their outcomes.':'Choose linked columns to preview their distributions.');
   else try{
    stats=anComputeRootLinked(src.data,src.category.id,src.category.name,d);
    generatedTitle.textContent=title.textContent=stats.title;badge.textContent=anVisualChartLabel(stats);head.append(badge);
    const filterLine=$('div','rv-explorer-chips rv-explorer-preview-filters');
    filterLine.append(makeChip(stats.root.name,anRootScopeLabel(stats),null,'rv-explorer-root-chip'));
    for(const f of stats.filters)filterLine.append(makeChip(f.label,f.value));card.append(filterLine);
    anRenderAnalysisConditions(card,stats);anRenderTimeAwareLinked(card,stats,d,c=>anComputeRootLinked(src.data,src.category.id,src.category.name,c),(field,value)=>{(d.focusValues??={})[field]=value;clearSaved();},view=>{d.viewState=view;clearSaved();},period=>{d.chart='time-behavior';d.behaviorPeriod=period;clearSaved();return true;});
   }catch(e){blank(e.message);}
   if(ready){
    const saved=ui.savedSignature===signature(),saveBtn=btn(ui.editId?'Save changes':saved?'Added to Overview':'+ Add to Overview',async()=>{
     if(busy||!stats)return;
     const config={...d,dimensions:[...d.dimensions],focusValues:{...(d.focusValues||{})},filters:d.filters.map(f=>({...f})),conditions:(d.conditions||[]).map(q=>({...q})),compareBy:anCompareIds(d.compareBy),whenValues:(d.whenValues||[]).map(v=>({...v}))},editId=ui.editId;let savedConfig;
     const ok=await commitProfiles(()=>{const current=store.profiles.find(x=>x.id===src.profile.id);if(!current||!sourceCategories(current).some(c=>c.id===src.category.id))throw Error('Data source unavailable.');savedConfig=anSaveRootLinked(anProfileData(current),src.category.id,config,editId);});
     if(ok){finishAnalysisSave(src,savedConfig,d);return;}draw();
    },'rv-primary rv-explorer-save');saveBtn.disabled=!stats||saved;saveSlot.append(saveBtn);
   }
  }
  function refresh(){
   scope=anRootLinkedScope(src.data,src.category.id,src.category.name,d);
   rootLabel.textContent=scope.root?.name||'Not configured';rootSearch.disabled=!scope.root;
   rootSelection.replaceChildren();
   const ready=!!scope.root&&d.rootId===scope.root.id&&['one','all'].includes(d.rootMode);
   if(isConditional&&scope.root){
    const group=$('div','rv-flow-grouping'),mode=ready&&d.rootMode==='all'?d.rootGrouping:'specific';
    for(const [key,label] of [['combined','All combined'],['grouped','By Root'],['specific','Specific Root']]){
     const b=btn(label,()=>{if(key==='specific'){if(ready&&d.rootMode==='one')selectFlowRoot('',d.rootGrouping);else if(d.rootMode||d.rootId!==scope.root.id)selectFlowRoot('',d.rootGrouping);rootSearch.focus();}else selectFlowRoot('all',key);},'rv-flow-grouping-button');
     b.setAttribute('aria-pressed',String(mode===key));group.append(b);
    }
    rootSelection.append(group);
    if(ready&&d.rootMode==='one'){const bar=$('div','rv-root-selected');add(bar,$('strong','',d.rootValue),txt(scope.selected.length+' rows'),btn('Change',()=>{selectFlowRoot('',d.rootGrouping);rootSearch.focus();},'rv-explorer-quiet'));rootSelection.append(bar);}
    else if(ready)rootSelection.append(txt(scope.selected.length+' matching rows','rv-flow-root-count'));
    else if(d.rootId!==scope.root.id)rootSelection.append(txt('Choose the current Root scope.','rv-root-muted'));
   }else if(ready){const label=d.rootMode==='one'?d.rootValue:'All Root values';const bar=$('div','rv-root-selected');add(bar,$('strong','',label),txt(scope.selected.length+' rows'),btn('Change',unsetRoot,'rv-explorer-quiet'));rootSelection.append(bar);}
   else if(d.rootMode){rootSelection.append(btn('Select current Root',unsetRoot,'rv-explorer-quiet'));}
   if(!scope.root)rootSelection.append(txt('Assign a Root column in Entry.','rv-root-muted'));
   rootSearch.hidden=ready||!scope.root;if(!ready)rootSearchOpen=true;else rootSearchOpen=false;renderRootChoices();
   links.hidden=!ready;matched=[];branchIndex=[];filterError='';
   if(ready){
    try{const conditions=anRootLinkedFilters(src.data,src.category.id,d.level,isConditional?[...d.filters,...d.whenValues]:d.filters);matched=anExplorerMatching(scope.selected,scope.branches,conditions);}
    catch(e){filterError=e.message;}
    branchIndex=anExplorerIndex(matched,scope.branches);
    summary.textContent=filterError||matched.length+' / '+scope.selected.length+' matching rows';
    if(isConditional)renderConditional();else{renderFilters();renderLinkedList();renderSelected();renderRelationships();}renderSettings();
   }
   renderResult();
  }
  refresh();
 }

 function comparisonDashboard(src){
  const configs=(src.data.smartAnalyses||[]).filter(c=>c.categoryId===src.category.id&&anIsVisibleAnalysis(c));
  if(!configs.length){const empty=$('section','rv-visual-card rv-overview-empty');add(empty,$('h3','','No saved analyses'),txt('Build an analysis and save it here.','rv-visual-sub'));body.append(empty);recentAnalysisId=null;return;}
  const dashboard=$('div','rv-comparison-dashboard');body.append(dashboard);
  let recentCard=null;
  for(const config of configs){
   const card=$('section','rv-visual-card rv-comparison-card'),heading=$('div','rv-visual-cardhead'),left=$('div','rv-grow'),actions=$('div','rv-comparison-actions');
   const edit=btn('Edit',()=>openSavedAnalysis(src,config),'rv-comparison-action');
   const remove=btn('×',async()=>{
    if(busy||!await reviewConfirm('Remove analysis','Remove this Overview chart? Your observations and columns will remain.','Remove',null,host||root))return;
    const ok=await commitProfiles(()=>{const pr=store.profiles.find(x=>x.id===src.profile.id);if(!pr)throw Error('Profile is unavailable.');anRemoveComparison(anProfileData(pr),src.category.id,config.id);});if(ok){if(explorerUi.editId===config.id){explorerUi.editId=null;explorerUi.draft=rootLinkedDraft(src,config.level,config.range);}explorerUi.savedSignature=null;}draw();
   },'rv-comparison-action rv-comparison-delete');remove.setAttribute('aria-label','Remove analysis');
   add(actions,edit,remove);add(heading,left,actions);card.append(heading);
   try{
    const stat=anComputeSavedAnalysis(src.data,src.category.id,src.category.name,config);
    add(left,$('h3','',stat.title),txt(src.profile.name+' / '+src.category.name+' · '+config.level+' · '+config.range+' · '+(config.metric==='percent'?'Frequency (%)':'Count')+' · '+anVisualChartLabel(stat),'rv-visual-sub'));
    if(stat.filters.length||stat.linked){const badges=$('div','rv-explorer-chips rv-explorer-saved-chips');if(stat.linked){const chip=$('div','rv-explorer-chip rv-explorer-root-chip');add(chip,txt(stat.root.name,'rv-explorer-chip-label'),$('strong','',anRootScopeLabel(stat)));badges.append(chip);}for(const f of stat.filters){const chip=$('div','rv-explorer-chip');add(chip,txt(f.label,'rv-explorer-chip-label'),$('strong','',f.value));badges.append(chip);}card.append(badges);}
    if(stat.linked){
     anRenderAnalysisConditions(card,stat);
     anRenderTimeAwareLinked(card,stat,config,c=>anComputeRootLinked(src.data,src.category.id,src.category.name,c),null,null,async period=>{
      // Persist only this card's period, not transient focus/case choices.
      // Its ID and all observation/filter settings remain untouched.
      const ok=await commitProfiles(()=>{
       const pr=store.profiles.find(x=>x.id===src.profile.id),current=anProfileData(pr)?.smartAnalyses?.find(c=>c.id===config.id&&c.categoryId===src.category.id);
       if(!current||!anRootTemplate(current.chart,current.level,current.behaviorPeriod)?.behavior)throw Error('Analysis is unavailable.');
       if(!anBehaviorOptions(current.level).some(t=>t.value===period))throw Error('Unsupported period for this observation level.');
       current.chart='time-behavior';current.behaviorPeriod=period;
      });
      if(!ok){draw();return false;}
      return true;
     });
    }
    else{if(config.chart==='stacked'&&stat.effective!=='stacked')card.append(txt('Heatmap shown because stacked bar is not suitable for the current values.','rv-analysis-notice'));anRenderComparison(card,stat);}
   }catch(e){
    add(left,$('h3','','Analysis needs attention'),txt(config.level+' · '+config.range,'rv-visual-sub'));
    card.append(txt(e.message+' Edit this analysis to repair its field selection.','rv-visual-empty'));
   }
   dashboard.append(card);
   if(config.id===recentAnalysisId){card.classList.add('rv-overview-recent');recentCard=card;}
  }
  recentCard?.scrollIntoView({block:'nearest'});recentAnalysisId=null;
 }

 function builderPage(){
  const src=selectedOverviewSource();renderDashboardSource(src,true);
  if(!src.category||!src.data){body.append(txt('Choose a category, or add one in Entry.','rv-visual-empty'));return;}
  explorerUi.collapsed=false;analysisExplorer(src);
 }
 function overviewPage(){
  const src=selectedOverviewSource();renderDashboardSource(src,false);
  if(!src.category||!src.data){body.append(txt('Choose a category, or add one in Entry.','rv-visual-empty'));return;}
  const bound=anCalendarBinding(src.data,src.category.id,'Daily');
  if(bound){const pending=src.data.records.filter(r=>r.level==='Daily'&&anNorm(r.asset)===anNorm(src.category.name)&&anNorm(r.scope)==='full day').reduce((n,r)=>n+r.values.filter(v=>anBoundDate(bound,r.date,v.columns)!==r.date).length,0);
   if(pending)body.append(txt(pending+' daily observation'+(pending===1?' needs':'s need')+' date review. Statistics currently use the saved dates; correct flagged rows in Records / Entry.','rv-calendar-overview-notice'));}
  comparisonDashboard(src);
 }
 function statsColumns(level=anUi.statsLevel){const src=selectedOverviewSource();return src.data&&src.category?anColumnFields(src.data,src.category.id,level):[];}
 function asStatsColumn(c){return c&&{...c,type:c.mode==='single'?'Single Value':'Multiple Values'};}
 function baseFilters(target,includeView){
  const bar=$('div','rv-an-filters');
  add(bar,anField('Observation period',anSelect(anLevels,anUi.statsLevel,v=>{anUi.statsLevel=v;anUi.statsField='';anUi.conditions=[];draw();})));
  const colFields=statsColumns();if(!colFields.some(c=>c.id===anUi.statsField))anUi.statsField=colFields[0]?.id||'';
  bar.append(anField('Column',anSelect(colFields.length?colFields.map(c=>({label:c.name,value:c.id})):[{label:'No columns',value:''}],anUi.statsField,v=>{anUi.statsField=v;draw();})));
  if(anUi.statsLevel==='Daily')add(bar,anField('Weekday',anSelect(['All days',...anDayNames.slice(1),anDayNames[0]],anUi.weekday,v=>{anUi.weekday=v;draw();})));
  if(includeView)bar.append(anField('View',anSelect(['Weekly','Monthly','Combined'],anUi.statsView,v=>{anUi.statsView=v;draw();})));
  for(const [label,id] of [['From','from'],['To','to']]){const d=anInput(anUi[id],'','date');d.onchange=()=>{anUi[id]=d.value;individualUi.range='Custom';draw();};bar.append(anField(label,d));}
  target.append(bar);return asStatsColumn(colFields.find(c=>c.id===anUi.statsField));
 }
 function baseRows(){
  const src=selectedOverviewSource();return src.data&&src.category?anStatsRows(src.data,{asset:src.category.name,level:anUi.statsLevel,weekday:anUi.weekday,from:anUi.from,to:anUi.to}):[];
 }
 function chartHeader(title,subtitle,control=null){
  const heading=$('div','rv-visual-cardhead'),left=$('div','rv-grow');add(left,$('h3','',title),txt(subtitle,'rv-visual-sub'));heading.append(left);if(control)heading.append(control);return heading;
 }
 function chartValueSelect(summary,selected,change){
  const control=anSelect(summary.items.map(x=>({label:x.label,value:anNorm(x.label)})),selected,change);control.setAttribute('aria-label','Chart value');control.classList.add('rv-visual-select');return control;
 }
 function distributionChart(summary,k,selected){
  const panel=$('section','rv-visual-card rv-visual-distribution'),title=chartHeader('Value distribution',k.name+' · '+summary.filled+' populated rows');panel.append(title);
  const choose=item=>{individualUi.focus=anNorm(item.label);draw();};
  if(anVisualDonut(summary,k)){
   const wrap=$('div','rv-visual-donut-wrap'),ring=$('div','rv-visual-donut'),middle=$('div','rv-visual-donut-center'),list=$('div','rv-visual-legend');
   const visible=summary.items.slice(0,7).map((item,i)=>({...item,color:anChartColor(i)}));
   if(summary.items.length>7)visible.push({label:'Other values ('+(summary.items.length-7)+')',count:summary.items.slice(7).reduce((n,x)=>n+x.count,0),color:'#677487',other:true});
   let start=0;ring.style.background='conic-gradient('+visible.map((item,i)=>{const end=i===visible.length-1?100:start+100*item.count/summary.filled;const seg=item.color+' '+start+'% '+end+'%';start=end;return seg;}).join(',')+')';
   ring.setAttribute('role','img');ring.setAttribute('aria-label','Distribution: '+summary.items.map(x=>x.label+' '+anPct(x.count/summary.filled*100)).join(', '));
   const picked=summary.items.find(x=>anNorm(x.label)===selected)||summary.items[0];
   add(middle,$('strong','',anPct(picked.count/summary.filled*100)),txt(picked.label,'rv-visual-donut-label'));ring.append(middle);
   for(const item of visible){
    const label=$('span','rv-visual-legend-name',item.label),swatch=$('i','rv-visual-swatch'),value=$('span','rv-visual-legend-pct',anPct(100*item.count/summary.filled)),count=$('span','rv-visual-legend-n',String(item.count));swatch.style.background=item.color;
    const line=item.other?$('div','rv-visual-legend-row'):btn('',()=>choose(item),'rv-visual-legend-row');
    if(!item.other)line.setAttribute('aria-pressed',String(anNorm(item.label)===selected));
    add(line,swatch,label,value,count);list.append(line);
   }
   add(wrap,ring,list);panel.append(wrap);
  }else{
   const list=$('div','rv-visual-frequency-list');
   const visible=individualUi.expanded?summary.items:summary.items.slice(0,7);
   for(const item of visible){
    const line=btn('',()=>choose(item),'rv-visual-frequency-row'),head=$('div','rv-visual-frequency-head'),name=$('span','rv-visual-frequency-name',item.label),pct=$('strong','',anPct(item.count/summary.filled*100)),track=$('div','rv-visual-frequency-track'),fill=$('div','rv-visual-frequency-fill');
    line.setAttribute('aria-pressed',String(anNorm(item.label)===selected));fill.style.width=(item.count/summary.filled*100)+'%';
    fill.style.background=anChartColor(summary.items.indexOf(item));track.append(fill);add(head,name,$('span','rv-visual-frequency-n',item.count+' / '+summary.filled),pct);add(line,head,track);list.append(line);
   }
   if(summary.items.length>7)list.append(btn(individualUi.expanded?'Show less':'Show all '+summary.items.length+' values',()=>{individualUi.expanded=!individualUi.expanded;draw();},'rv-visual-more'));
   panel.append(list);
  }
  if(!anVisualDonut(summary,k))panel.append(txt('Rows can contain several values. Frequencies are not parts of a whole.','rv-visual-note'));
  return panel;
 }
 function barsChart(series,value){
  const chart=$('div','rv-visual-barchart'),axis=$('div','rv-visual-axis'),scroll=$('div','rv-visual-bar-scroll'),plot=$('div','rv-visual-bars-plot'),guides=$('div','rv-visual-gridlines'),columns=$('div','rv-visual-bar-columns');
  const a11y=series.map(x=>x.label+': '+(x.pct===null?'no data':anPct(x.pct)+' ('+x.count+'/'+x.filled+')')).join(', ');chart.setAttribute('role','img');chart.setAttribute('aria-label',value+' frequency by period: '+a11y);
  for(const tick of [100,75,50,25,0]){axis.append($('span','',tick+'%'));const grid=$('i');grid.style.top=(100-tick)+'%';guides.append(grid);}
  columns.style.gridTemplateColumns='repeat('+Math.max(1,series.length)+',minmax(45px,1fr))';
  if(series.length>8)plot.style.minWidth=(series.length*48)+'px';
  for(const point of series){
   const col=$('div','rv-visual-bar-column'),inside=$('div','rv-visual-bar-inside'),bar=$('div','rv-visual-bar'),label=$('div','rv-visual-bar-label'),num=txt(point.pct===null?'—':anPct(point.pct),'rv-visual-bar-value');
   col.title=point.label+' · '+(point.pct===null?'No populated rows':anPct(point.pct)+' · '+point.count+'/'+point.filled);
   if(point.pct===null){bar.classList.add('rv-visual-bar-none');bar.style.height='2px';}
   else{bar.style.height=point.pct+'%';if(!point.pct)bar.classList.add('rv-visual-bar-zero');}
   num.style.bottom=point.pct===null?'4px':Math.min(89,point.pct)+'%';inside.append(bar,num);add(label,$('span','',point.label),$('small','',point.pct===null?'—':point.count+'/'+point.filled));add(col,inside,label);columns.append(col);
  }
  add(plot,guides,columns);scroll.append(plot);add(chart,axis,scroll);return chart;
 }
 function trendChart(series,value){
  const wrap=$('div','rv-visual-trend'),surface=$('div','rv-visual-trend-surface'),canvas=$('canvas','rv-visual-trend-canvas'),tooltip=$('div','rv-visual-trend-tooltip'),readout=$('div','rv-visual-trend-readout');
  canvas.tabIndex=0;canvas.setAttribute('role','img');canvas.setAttribute('aria-label',value+' frequency trend. '+series.map(x=>x.label+': '+(x.pct===null?'no data':anPct(x.pct)+' ('+x.count+'/'+x.filled+')')).join(', '));tooltip.hidden=true;
  add(surface,canvas,tooltip);add(wrap,surface,readout);
  const ctx=canvas.getContext?.('2d');if(!ctx)return barsChart(series,value);
  let active=-1,positions=[],size={w:0,h:0},observer=null,frame=null;
  const latest=series.map((x,i)=>({x,i})).reverse().find(x=>x.x.pct!==null)?.i??-1;
  function present(index,showTooltip){
   const point=series[index];if(!point)return;
   readout.replaceChildren();add(readout,$('strong','',point.label),txt(point.pct===null?'No populated rows':anPct(point.pct)+' · '+point.count+' / '+point.filled+' rows','rv-visual-sub'));
   tooltip.textContent=point.label+' · '+(point.pct===null?'No data':anPct(point.pct)+' ('+point.count+'/'+point.filled+')');
   tooltip.hidden=!showTooltip;if(showTooltip&&positions[index]){tooltip.style.left=Math.max(4,Math.min(size.w-165,positions[index].x-60))+'px';tooltip.style.top=Math.max(4,(positions[index].y??30)-42)+'px';}
  }
  function paint(){
   const bounds=canvas.getBoundingClientRect(),w=Math.floor(bounds.width),h=Math.floor(bounds.height);if(w<80||h<80)return;
   const dpr=Math.min(2,window.devicePixelRatio||1);
   if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);size={w,h};
   const left=43,right=w-16,top=17,bottom=h-34,span=right-left,ph=bottom-top;
   ctx.font='11px system-ui, sans-serif';ctx.textBaseline='middle';ctx.fillStyle='#8994a3';ctx.strokeStyle='rgba(137,148,163,.16)';ctx.lineWidth=1;
   for(const tick of [0,25,50,75,100]){const y=bottom-ph*tick/100;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();ctx.textAlign='right';ctx.fillText(tick+'%',left-6,y);}
   positions=series.map((point,index)=>({x:series.length===1?(left+right)/2:left+span*index/Math.max(1,series.length-1),y:point.pct===null?null:bottom-ph*point.pct/100}));
   const step=Math.max(1,Math.ceil(series.length/Math.max(2,Math.floor(span/76))));
   ctx.textAlign='center';ctx.fillStyle='#8994a3';
   for(let i=0;i<series.length;i++){if(i!==series.length-1&&(i%step||series.length-1-i<step&&i>0))continue;const label=series[i].label;const clipped=label.length>15?label.slice(0,14)+'…':label;ctx.fillText(clipped,Math.max(left,Math.min(right-8,positions[i].x)),h-13,Math.max(30,span/Math.max(2,Math.floor(span/76))));}
   let run=[];const runs=[];for(const pt of positions){if(pt.y===null){if(run.length)runs.push(run);run=[];}else run.push(pt);}if(run.length)runs.push(run);
   for(const points of runs){
    const grad=ctx.createLinearGradient(0,top,0,bottom);grad.addColorStop(0,'rgba(53,201,138,.24)');grad.addColorStop(1,'rgba(53,201,138,.015)');
    if(points.length>1){ctx.beginPath();ctx.moveTo(points[0].x,bottom);for(const pt of points)ctx.lineTo(pt.x,pt.y);ctx.lineTo(points.at(-1).x,bottom);ctx.closePath();ctx.fillStyle=grad;ctx.fill();}
    ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);for(const pt of points.slice(1))ctx.lineTo(pt.x,pt.y);ctx.strokeStyle='#35c98a';ctx.lineWidth=2.4;ctx.lineJoin='round';ctx.stroke();
    if(points.length<80)for(const pt of points){ctx.beginPath();ctx.arc(pt.x,pt.y,points.length===1?4:3,0,Math.PI*2);ctx.fillStyle='#35c98a';ctx.fill();}
   }
   if(active>=0&&positions[active]){const pt=positions[active];ctx.strokeStyle='rgba(137,148,163,.55)';ctx.lineWidth=1;ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(pt.x,top);ctx.lineTo(pt.x,bottom);ctx.stroke();ctx.setLineDash([]);if(pt.y!==null){ctx.beginPath();ctx.arc(pt.x,pt.y,5,0,Math.PI*2);ctx.fillStyle='#35c98a';ctx.fill();}}
  }
  function setActive(index,show){active=index;paint();if(index>=0)present(index,show);}
  canvas.addEventListener('pointermove',e=>{if(!positions.length)return;const x=e.clientX-canvas.getBoundingClientRect().left;let best=0;for(let i=1;i<positions.length;i++)if(Math.abs(positions[i].x-x)<Math.abs(positions[best].x-x))best=i;setActive(best,true);});
  canvas.addEventListener('pointerleave',()=>{active=-1;tooltip.hidden=true;paint();if(latest>=0)present(latest,false);});
  canvas.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key)||!series.length)return;e.preventDefault();const initial=active<0?(latest<0?0:latest):active;setActive(Math.max(0,Math.min(series.length-1,initial+(e.key==='ArrowLeft'?-1:1))),true);});
  canvas.addEventListener('blur',()=>{active=-1;tooltip.hidden=true;paint();if(latest>=0)present(latest,false);});
  if(latest>=0)present(latest,false);
  if(typeof ResizeObserver==='function'){observer=new ResizeObserver(()=>paint());observer.observe(canvas);}
  if(typeof requestAnimationFrame==='function')frame=requestAnimationFrame(paint);else paint();
  visualCleanups.push(()=>{observer?.disconnect();if(frame!==null&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(frame);});
  return wrap;
 }
 function statistics(){
  const controls=$('section','rv-visual-toolbar'),periods=$('div','rv-visual-segment');
  function resetColumn(){individualUi.expanded=false;individualUi.focus='';}
  for(const level of anLevels){const b=btn(level,()=>{if(anUi.statsLevel===level)return;anUi.statsLevel=level;anUi.statsField='';anUi.conditions=[];resetColumn();draw();},'rv-visual-segment-btn');b.setAttribute('aria-pressed',String(anUi.statsLevel===level));periods.append(b);}
  periods.setAttribute('role','group');periods.setAttribute('aria-label','Observation period');
  const fields=statsColumns();
  if(!fields.some(c=>c.id===anUi.statsField)){anUi.statsField=fields[0]?.id||'';resetColumn();}
  const fieldSelect=anSelect(fields.length?fields.map(c=>({label:c.name,value:c.id})):[{label:'No columns',value:''}],anUi.statsField,v=>{anUi.statsField=v;resetColumn();draw();});fieldSelect.disabled=!fields.length;fieldSelect.setAttribute('aria-label','Analyze column');
  const expectedRange=anStatsRange(individualUi.range,today());if(individualUi.range!=='Custom')[anUi.from,anUi.to]=expectedRange;
  const range=anSelect(['All Time','This Week','This Month','This Year','Custom'],individualUi.range,v=>{individualUi.range=v;if(v!=='Custom')[anUi.from,anUi.to]=anStatsRange(v,today());draw();});range.setAttribute('aria-label','Date range');
  add(controls,periods,anField('Analyze',fieldSelect),anField('Date range',range));
  if(individualUi.range==='Custom')for(const [label,id] of [['From','from'],['To','to']]){const input=anInput(anUi[id],'','date');input.setAttribute('aria-label',label);input.onchange=()=>{anUi[id]=input.value;draw();};controls.append(anField(label,input));}
  if(anUi.statsLevel==='Daily'){const filter=anSelect(['All days',...anDayNames.slice(1),anDayNames[0]],anUi.weekday,v=>{anUi.weekday=v;draw();});filter.setAttribute('aria-label','Day of week');controls.append(anField('Weekday',filter));}
  const choices=anGroupChoices(anUi.statsLevel),views=choices.weekly.length?['Weekly','Monthly','Combined']:['Monthly'],activeView=views.includes(anUi.statsView)?anUi.statsView:'Monthly';
  const viewBar=$('div','rv-visual-segment rv-visual-view');
  for(const view of views){const button=btn(view,()=>{anUi.statsView=view;draw();},'rv-visual-segment-btn');button.setAttribute('aria-pressed',String(activeView===view));viewBar.append(button);}
  viewBar.setAttribute('aria-label','Chart grouping');viewBar.setAttribute('role','group');controls.append(viewBar);body.append(controls);
  const k=asStatsColumn(fields.find(c=>c.id===anUi.statsField));
  if(!k){body.append(txt('Add a column in Entry to view its statistics.','rv-visual-empty'));return;}
  if((anUi.from&&!anValidDate(anUi.from))||(anUi.to&&!anValidDate(anUi.to))||(anUi.from&&anUi.to&&anUi.from>anUi.to)){body.append(txt('Select a valid date range.','rv-visual-empty'));return;}
  const rows=baseRows(),summary=anIndividualSummary(rows,k);
  if(!summary.filled){body.append(txt(summary.total?'No values entered for '+k.name+' in this range ('+summary.total+' rows).':'No observations in this range.','rv-visual-empty'));return;}
  const top=summary.items[0],dominants=summary.items.filter(x=>x.count===top.count);
  if(!summary.items.some(x=>anNorm(x.label)===individualUi.focus))individualUi.focus=anNorm(top.label);
  const selected=individualUi.focus,focusItem=summary.items.find(x=>anNorm(x.label)===selected),focusName=focusItem.label;
  if(choices.weekly.length&&!choices.weekly.includes(individualUi.weekGroup))individualUi.weekGroup=choices.weekly[0];
  if(!choices.monthly.includes(individualUi.monthGroup))individualUi.monthGroup=choices.monthly[0];
  const peakGroup=anUi.statsLevel==='Daily'?'Weekday':'Calendar month',peak=anVisualPeak(anVisualSeries(rows,k,peakGroup,focusName));
  const stats=$('section','rv-visual-metrics');
  function metric(label,value,main,hint,accent=false,title=null){const card=$('div','rv-visual-metric'+(accent?' rv-visual-metric-accent':''));add(card,txt(label,'rv-visual-metric-label'),$('strong','rv-visual-metric-number',value),txt(main,'rv-visual-metric-main'),txt(hint,'rv-visual-metric-hint'));if(title)card.title=title;stats.append(card);}
  metric('Most frequent value',anPct(top.count/summary.filled*100),top.label+(dominants.length>1?' + '+(dominants.length-1)+' tied':''),top.count+' / '+summary.filled+' populated rows',true,dominants.map(x=>x.label).join(', '));
  if(peak)metric(anUi.statsLevel==='Daily'?'Peak weekday':'Peak month',anPct(peak.point.pct),peak.point.label+(peak.ties.length>1?' + '+(peak.ties.length-1)+' tied':''),focusName+' · '+peak.point.count+' / '+peak.point.filled+' rows',false,peak.ties.map(x=>x.label+': '+x.count+'/'+x.filled).join(' · '));
  else metric('Peak frequency','—','No data','');
  metric('Sample size',String(summary.filled),anPct(summary.coverage)+' coverage',summary.empty+' empty / '+summary.total+' total rows');
  body.append(stats);
  const grid=$('div','rv-visual-chart-grid');grid.append(distributionChart(summary,k,selected));
  const includeWeekly=activeView!=='Monthly'&&choices.weekly.length,includeMonthly=activeView!=='Weekly';
  function chooseFocus(v){individualUi.focus=v;draw();}
  function plotControls(kind,groups,uiKey){
   const controls=$('div','rv-visual-chart-controls'),focus=chartValueSelect(summary,selected,chooseFocus),group=anSelect(groups.map(g=>({label:anGroupLabel(g),value:g})),individualUi[uiKey],v=>{individualUi[uiKey]=v;draw();});
   focus.setAttribute('aria-label',kind+' value');group.setAttribute('aria-label',kind+' grouping');group.classList.add('rv-visual-select');add(controls,focus,group);return controls;
  }
  if(includeWeekly){
   const panel=$('section','rv-visual-card rv-visual-week'),group=individualUi.weekGroup,series=anVisualTimeline(anVisualSeries(rows,k,group,focusName),group);
   panel.append(chartHeader('Weekly behavior',focusName,plotControls('Weekly',choices.weekly,'weekGroup')));
   panel.append(barsChart(series,focusName));grid.append(panel);
  }
  if(includeMonthly){
   const panel=$('section','rv-visual-card rv-visual-month'+(includeWeekly?' rv-visual-wide':'')),group=individualUi.monthGroup,series=anVisualTimeline(anVisualSeries(rows,k,group,focusName),group);
   panel.append(chartHeader('Pattern evolution',focusName,plotControls('Monthly',choices.monthly,'monthGroup')));
   panel.append(trendChart(series,focusName));
   if(group==='Week of month')panel.append(txt('7-day blocks (1–7, 8–14, 15–21, 22–28, 29–31).','rv-visual-note'));
   if(anUi.statsLevel==='Weekly')panel.append(txt('Weekly observations are grouped by Monday start date.','rv-visual-note'));
   grid.append(panel);
  }
  body.append(grid);
 }
 function dynamicConditionMatch(row,q){
  const has=item=>anTokens(item.columns?.[q.field]).some(v=>anNorm(v)===anNorm(q.value));
  if(q.relation==='Same row')return has(row.item);
  let start=row.date,end=row.date;
  if(q.relation==='Previous calendar day'){if(row.level!=='Daily')return false;start=end=plus(row.date,-1);}
  else if(q.relation==='Any day in observation period')end=anEnd(row.level,row.date);
  else if(q.relation==='Any day in same week'){start=monday(row.date);end=plus(start,6);}
  else if(q.relation==='Any day in same month'){start=row.date.slice(0,7)+'-01';end=anMonthEnd(start);}
  else if(q.relation.endsWith(' in same week')&&anDayNames.includes(q.relation.split(' ')[0])){const idx=anDayNames.indexOf(q.relation.split(' ')[0]);start=end=plus(monday(row.date),(idx+6)%7);}
  else return false;
  return selectedOverviewSource().data.records.some(r=>r.level==='Daily'&&anNorm(r.asset)===anNorm(row.asset)&&anNorm(r.scope)==='full day'&&r.date>=start&&r.date<=end&&r.values.some(has));
 }
 function research(){
  const k=baseFilters(body,false),section=$('section','rv-an-panel');section.append($('h3','rv-an-heading','Conditions · ALL must match'));
  const relations=['Same row','Previous calendar day','Any day in observation period','Any day in same week','Any day in same month',...anDayNames.slice(1).map(d=>d+' in same week'),'Sunday in same week'];
  const fresh=()=>({field:'',relation:'Same row',value:''});
  if(!anUi.conditions.length)anUi.conditions.push(fresh());
  for(const [i,q] of anUi.conditions.entries()){
   if(!relations.includes(q.relation))q.relation='Same row';
   const item=$('div','rv-an-condition'),row=$('div','rv-an-filters'),conditionLevel=q.relation==='Same row'?anUi.statsLevel:'Daily',conditionFields=statsColumns(conditionLevel);
   if(!conditionFields.some(c=>c.id===q.field))q.field=conditionFields[0]?.id||'';
   add(row,anField('Where',anSelect(relations,q.relation,v=>{q.relation=v;q.field='';q.value='';draw();})),anField('Column',anSelect(conditionFields.map(c=>({label:c.name,value:c.id})),q.field,v=>{q.field=v;q.value='';draw();})));
   const val=anInput(q.value,'Condition value…');val.oninput=()=>q.value=val.value;row.append(anField('Value',val));item.append(row);
   const src=selectedOverviewSource(),remembered=anSharedWords(store,anSharedField(src.data,src.category?.id,conditionLevel,q.field));
   if(remembered.length){const chips=$('div','rv-an-chips');for(const v of remembered)chips.append(btn(v,()=>{q.value=v;val.value=v;}));item.append(chips);}
   item.append(btn('Remove condition',()=>{anUi.conditions.splice(i,1);draw();},'rv-danger'));section.append(item);
  }
  section.append(btn('+ Condition',()=>{anUi.conditions.push(fresh());draw();}));const output=$('div','rv-an-results');
  section.append(btn('Run research',()=>{
   output.replaceChildren();if(!k){output.append(txt('Select a column.'));return;}
   if(anUi.from&&anUi.to&&anUi.from>anUi.to){output.append(txt('Invalid date range.'));return;}
   if(anUi.conditions.some(q=>!q.field||!String(q.value).trim()||(q.relation==='Previous calendar day'&&anUi.statsLevel!=='Daily'))){output.append(txt('Complete each condition. Previous calendar day requires Daily targets.'));return;}
   const rows=baseRows(),matched=rows.filter(r=>anUi.conditions.every(q=>dynamicConditionMatch(r,q)));
   output.append(txt(matched.length+' matching / '+rows.length+' observations.'));anRenderStats(output,k,matched,'Conditional · '+k.name);
   if(matched.length){const details=$('details','rv-an-details');details.append($('summary','','Matching observations'));for(const r of matched)details.append(txt(r.date+' · '+(anHas(r,k)?anTokens(anGet(r,k)).join(' · '):'Not recorded')));output.append(details);}
  },'rv-primary'));body.append(section,output,txt('Descriptive research only. Same-week/month conditions may include later days; they do not establish prediction or causation.'));
 }
 if(host)analyticsMounted={db,p,draw};
 draw();
}

document.addEventListener('keydown',e=>{if(e.key==='Escape'&&overlay){e.stopPropagation();if(overlay.dataset.analyticsSaving){e.preventDefault();return;}closeOverlay();}});
window.addEventListener('beforeunload',()=>{if(dirty)save().catch(()=>{});});
})();
