(()=>{'use strict';
const api=window.byobReview,root=document.getElementById('workspace-review-panel');if(!root)return;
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
function assetHasContent(a){return !!(a?.charts?.length||a?.notes?.trim());}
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
 }return changed;}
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
async function init(){if(!api){root.textContent='Review requires the Electron desktop app.';return;}if(!db){root.textContent='Loading Market Review…';if(!loadPromise)loadPromise=api.load().then(async d=>{db=d;if(migrateDatabase(d))await save();}).finally(()=>{loadPromise=null;});await loadPromise;}render();}
window.byobReviewClose=()=>{closeOverlay();if(dirty)save().catch(()=>{});};
window.byobReviewOpen=()=>init().catch(e=>{root.textContent='Unable to load Review: '+e.message;});
function render(){if(!db)return;root.replaceChildren();if(active&&current())renderEditor();else renderBoard();}
function renderBoard(){active=null;
 const tools=$('div','rv-tools'),picker=$('input','rv-input');picker.type='date';picker.value=([0,6].includes(date(today()).getUTCDay())?plus(monday(today()),7):monday(today()));
 add(tools,btn('Backup',async()=>{await flush();if(await api.backup())setStatus('Backup created');}),btn('Restore',async()=>{if(!confirm('Replace all current Review data with this backup? Trading data is not affected.'))return;await flush();if(await api.restore()){db=await api.load();if(migrateDatabase(db))await save();render();setStatus('Review restored');}}),picker,btn('+ New Review',async()=>{if(!picker.value)throw Error('Choose a week date');const w=monday(picker.value);db.weeks[w]??={createdAt:new Date().toISOString()};const k=reviewKey(w,0);db.reviews[k]??=makeReview(w,0);await save();open(w,0);},'rv-primary'));
 add(root,header('Market Review','Weekly outlook & daily market analysis · Global',tools),statusEl());
 const weeks=Object.keys(db.weeks).sort().reverse();if(!weeks.length)add(root,txt('Choose the target week and select New Review to start.','rv-empty'));
 for(const w of weeks){const section=$('section','rv-week'),top=$('div','rv-row'),left=$('div','rv-grow');add(left,txt('WEEK '+weekNumber(w),'rv-weekno'),$('h3','',period(w)));const count=[1,2,3,4,5].filter(i=>meaningful(db.reviews[reviewKey(w,i)])).length;const progress=$('div','rv-progress'),bar=$('span');bar.style.width=count*20+'%';progress.append(bar);const right=$('div');add(right,txt(count+' / 5 Days'),progress);add(top,left,right);section.append(top);
 const board=$('div','rv-board');
 for(let i=0;i<6;i++){const r=db.reviews[reviewKey(w,i)],filled=meaningful(r),card=$('button','rv-card '+(i===0?'weekly ':'')+(filled?'':'empty'));card.type='button';card.onclick=()=>open(w,i).catch(error);
 const top=$('div','rv-cardtop'),left=$('div');add(left,$('strong','',['Weekly Review','Monday','Tuesday','Wednesday','Thursday','Friday'][i]),txt(fmt(i===0?plus(w,-1):plus(w,i-1))));add(top,left,txt(filled?'●':'○'));card.append(top);
 const imgs=r?allImages(r):[],cover=imgs.find(x=>x.id===r?.cover)||imgs[0];
 if(cover)card.append(image(cover.id,true,'rv-preview'));else {const ph=$('div','rv-placeholder');add(ph,txt(filled?'▤':'+','rv-plus'),txt(filled?'Text review':'Add Review'));card.append(ph);}
 const foot=$('div','rv-footer');if(filled){for(const a of Object.keys(r.assets).filter(a=>assetHasContent(r.assets[a]))){const tag=$('span','rv-tag',a);tag.style.color=a==='DXY'?'#67e8f9':a==='NQ'?'#c4b5fd':a==='GOLD'?'#fcd34d':'#a7d9be';foot.append(tag);}foot.append(txt(imgs.length+' Charts'));}else foot.append(txt('Empty Review'));card.append(foot);board.append(card);}
 section.append(board);root.append(section);}
}
async function open(w,i){await flush();const k=reviewKey(w,i);db.reviews[k]??=makeReview(w,i);active=k;asset=Object.hasOwn(current().assets,'NQ')?'NQ':Object.keys(current().assets)[0]||null;await save();render();}
function renderEditor(){const r=current();if(!Object.hasOwn(r.assets,asset))asset=Object.keys(r.assets)[0]||null;const a=data();const actions=$('div','rv-tools');add(actions,btn('← Board',async()=>{await flush();active=null;render();}),btn('Compare charts',()=>comparePicker()),btn('Delete review',async()=>{if(!confirm('Delete this entire review? Export a backup first if you want to keep it.'))return;delete db.reviews[active];active=null;await save();render();},'rv-danger'));
 add(root,header(r.type+' Review',r.type==='Weekly'?period(r.week):fmt(r.day)+' · '+period(r.week),actions),statusEl());
 const panel=$('div','rv-editor');root.append(panel);
 const ar=$('div','rv-tabs rv-asset-tabs');for(const [name,value] of Object.entries(r.assets)){const b=btn(name,()=>{asset=name;render();},name===asset?'rv-active':'');b.title=(value.charts.length)+' charts';ar.append(b);}
 const addButton=btn('+ Asset',()=>showAddAsset(r,addButton));ar.append(addButton);panel.append(ar);
 if(!a){panel.append(txt('No assets. Use + Asset to add a pair or instrument.','rv-empty'));return;}
 const list=a.charts,title=$('div','rv-row');add(title,$('h3','rv-grow',asset+' Analysis'),txt(list.length+' Screenshots'),btn('Remove asset',()=>{if(!confirm('Remove '+asset+' from this review?\nIts charts and notes will be retained and restored if you add the same symbol again.'))return;removeAsset(r,asset);asset=Object.keys(r.assets)[0]||null;changed();render();},'rv-danger'));panel.append(title);
 const grid=$('div','rv-chart-grid');
 for(const [i,b] of list.entries()){const block=$('div','rv-block rv-chart-card');const titleInput=$('input','rv-input rv-chart-title');titleInput.type='text';titleInput.placeholder='Screenshot '+(i+1)+' — add title';titleInput.value=b.title||'';titleInput.setAttribute('aria-label','Screenshot '+(i+1)+' title');titleInput.oninput=()=>{b.title=titleInput.value;changed();};block.append(titleInput);
 const pic=image(b.image,true,'rv-chart-image');pic.alt=chartLabel(asset,b,i);pic.onclick=()=>showViewer([{id:b.image,label:asset+' · '+chartLabel(asset,b,i)}]);block.append(pic);
 const tools=$('div','rv-tools');const up=btn('↑',()=>{[list[i-1],list[i]]=[list[i],list[i-1]];changed();render();});up.title='Move earlier';up.disabled=i===0;const down=btn('↓',()=>{[list[i+1],list[i]]=[list[i],list[i+1]];changed();render();});down.title='Move later';down.disabled=i===list.length-1;add(tools,up,down,btn(r.cover===b.image?'★ Cover':'☆ Cover',()=>{r.cover=b.image;changed();render();}),btn('Copy',()=>api.copyImage(b.image)),btn('Replace',()=>chooseFiles(b)),btn('Fullscreen',()=>showViewer([{id:b.image,label:asset+' · '+chartLabel(asset,b,i)}])),btn('Remove',()=>{if(!confirm('Remove this screenshot from the review?'))return;list.splice(i,1);ensureCover(r);changed();render();},'rv-danger'));block.append(tools);grid.append(block);}
 const drop=$('div','rv-drop rv-grid-drop');add(drop,txt('＋ Add Screenshot'),txt('Ctrl + V · Drag & Drop · Browse'),btn('Browse',()=>chooseFiles()));drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};drop.ondragleave=()=>drop.classList.remove('over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');upload([...e.dataTransfer.files]).catch(error);};grid.append(drop);panel.append(grid);
 const label=$('label','rv-notes-label','ANALYSIS NOTES — OPTIONAL'),notes=$('textarea','rv-text');notes.id='rv-simple-notes';label.htmlFor=notes.id;notes.placeholder='Write your market analysis…';notes.value=a.notes||'';notes.oninput=()=>{a.notes=notes.value;changed();};add(panel,label,notes);
 const bar=$('div','rv-tools rv-savebar');add(bar,btn('Save Review',()=>save(),'rv-primary'));panel.append(bar);
}
function chooseFiles(replace){const context={r:current(),a:data(),name:asset};if(!context.a)return;const input=$('input');input.type='file';input.accept='image/png,image/jpeg,image/webp,image/gif,image/bmp';input.multiple=!replace;input.onchange=()=>upload([...input.files],replace,context).catch(error);input.click();}
async function upload(files,replace,context){if(!active&&!context)return;const {r,a,name}=context||{r:current(),a:data(),name:asset};if(!a)return;const list=a.charts;for(const f of files){if(!f.type.startsWith('image/')&&!/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name||''))continue;const id=await api.addImage(await f.arrayBuffer());if(db.reviews[r.id]!==r||r.assets[name]!==a)throw Error('Review or asset was removed or restored');if(replace){if(!list.includes(replace))throw Error('Screenshot was removed');if(r.cover===replace.image)r.cover=id;replace.image=id;changed();break;}list.push({id:uid(),kind:'image',image:id,title:''});changed();}await save();if(active===r.id)render();}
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
function newOverlay(title){closeOverlay();overlay=$('div','rv-overlay');const h=$('div','rv-row');add(h,$('h3','rv-grow',title),btn('Close ×',closeOverlay));overlay.append(h);root.append(overlay);return overlay;}
function comparePicker(){const items=[];for(const x of Object.values(db.reviews).sort((a,b)=>b.day.localeCompare(a.day))){const prefix=x.type+' '+x.day+' · ';for(const [name,a] of Object.entries(x.assets))for(const [i,b] of a.charts.entries())items.push({id:b.image,label:prefix+name+' · '+chartLabel(name,b,i)});}
 const chosen=new Set(),p=newOverlay('Compare charts · select up to 3'),body=$('div','rv-compare-list');body.style.overflow='auto';const go=btn('Open selected charts',()=>showViewer([...chosen].map(i=>items[i])),'rv-primary');go.disabled=true;const search=$('input','rv-input');search.type='search';search.placeholder='Search date, asset or screenshot title…';const count=txt('0 selected');
 function draw(){body.replaceChildren();const q=search.value.toLowerCase().trim();for(const [i,x] of items.entries()){if(q&&!x.label.toLowerCase().includes(q))continue;const label=$('label','rv-row');const cb=$('input');cb.type='checkbox';cb.checked=chosen.has(i);cb.onchange=()=>{if(cb.checked&&chosen.size>=3){cb.checked=false;return;}if(cb.checked)chosen.add(i);else chosen.delete(i);go.disabled=!chosen.size;count.textContent=chosen.size+' selected';};add(label,cb,txt(x.label));body.append(label);}if(!body.children.length)body.append(txt('No matching charts'));}
 search.oninput=draw;const bar=$('div','rv-tools');add(bar,search,count,go);add(p,bar,body);draw();}
function showViewer(items){if(!items.length)return;const p=newOverlay('Chart viewer'),row=$('div','rv-compare');p.append(row);for(const x of items){const pane=$('div'),tools=$('div','rv-tools'),pic=image(x.id);let scale=1;const update=()=>{pic.style.width=scale*100+'%';};add(tools,txt(x.label,'rv-grow'),btn('−',()=>{scale=Math.max(.5,scale-.25);update();}),btn('+',()=>{scale=Math.min(5,scale+.25);update();}),btn('Fit',()=>{scale=1;update();}));update();let drag;pic.draggable=false;pic.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,l:pane.scrollLeft,t:pane.scrollTop};pic.setPointerCapture(e.pointerId);};pic.onpointermove=e=>{if(drag){pane.scrollLeft=drag.l+drag.x-e.clientX;pane.scrollTop=drag.t+drag.y-e.clientY;}};pic.onpointerup=pic.onpointercancel=()=>drag=null;add(pane,tools,pic);row.append(pane);}}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&overlay){e.stopPropagation();closeOverlay();}});
window.addEventListener('beforeunload',()=>{if(dirty)save().catch(()=>{});});
})();
