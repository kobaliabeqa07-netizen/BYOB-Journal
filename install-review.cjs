'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
const dir=process.cwd(),names=['index.html','main.js','preload.js','package.json'];
const assets=['review.js','review.css','review-main.js'];
function once(s,from,to,label){if(s.split(from).length!==2)throw Error('Cannot locate unique '+label+'; no files changed.');return s.replace(from,to);}
try{
 const original=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(dir,n),'utf8')]));
 if(original['index.html'].includes('workspace-review-tab'))throw Error('Review already installed. No files changed.');
 let html=original['index.html'];
 const tab='<button type="button" id="workspace-review-tab" class="workspace-view-tab workspace-view-tab--review" role="tab" aria-selected="false" aria-controls="workspace-review-panel" tabindex="-1"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>Review</button>';
 const match=html.match(/<button\b[^>]*id="workspace-ai-tab"[\s\S]*?<\/button>/g);
 if(!match||match.length!==1)throw Error('Briefing tab not found; use the current BYOB project folder.');
 html=once(html,match[0],match[0]+'\n                    '+tab,'Briefing navigation');
 html=once(html,'<section id="workspace-ai-panel"','<section id="workspace-review-panel" role="tabpanel" aria-labelledby="workspace-review-tab" hidden></section>\n            <section id="workspace-ai-panel"','Briefing panel');
 html=once(html,"['overview','log','gallery','news','ai']","['overview','log','gallery','news','ai','review']",'workspace switch');
 html=once(html,"['overview', 'log', 'gallery', 'news', 'ai']","['overview', 'log', 'gallery', 'news', 'ai', 'review']",'workspace event bindings');
 html=once(html,"else if (view === 'ai') aiRender();","else if (view === 'ai') aiRender();\n            else if (view === 'review') window.byobReviewOpen?.();",'workspace render');
 html=once(html,"if (view !== 'gallery') { galleryClear(); galleryClose(); }","if (view !== 'gallery') { galleryClear(); galleryClose(); }\n            if(view !== 'review') window.byobReviewClose?.();",'workspace exit');
 html=once(html,'</head>','<link rel="stylesheet" href="review.css">\n</head>','stylesheet');
 html=once(html,'<script src="update-ui.js"></script>','<script src="update-ui.js"></script>\n    <script src="review.js"></script>','renderer script');
 const main=original['main.js']+'\n// Global Market Review (isolated storage and IPC)\nrequire("./review-main");\n';
 const preload=original['preload.js']+`\ncontextBridge.exposeInMainWorld('byobReview', {
 load:()=>ipcRenderer.invoke('review:load'),save:data=>ipcRenderer.invoke('review:save',data),
 addImage:data=>ipcRenderer.invoke('review:image-add',data),imageUrl:(id,small)=>ipcRenderer.invoke('review:image-url',id,small),
 copyImage:id=>ipcRenderer.invoke('review:copy-image',id),backup:()=>ipcRenderer.invoke('review:backup'),restore:()=>ipcRenderer.invoke('review:restore')
});\n`;
 if(!original['main.js'].includes("ai:")||!original['preload.js'].includes("byobAI"))throw Error('Expected Briefing-enabled main/preload files; no files changed.');
 const pkg=JSON.parse(original['package.json']);if(!Array.isArray(pkg.build?.files))throw Error('Unsupported package build.files configuration');
 for(const n of assets)if(!pkg.build.files.includes(n))pkg.build.files.push(n);
 const updates={'index.html':html,'main.js':main,'preload.js':preload,'package.json':JSON.stringify(pkg,null,2)+'\n'};
 const backup=fs.mkdtempSync(path.join(os.homedir(),'.byob-review-backup-'));
 for(const n of [...names,...assets])if(fs.existsSync(path.join(dir,n)))fs.copyFileSync(path.join(dir,n),path.join(backup,n));
 const written=[];
 try{for(const [n,content] of Object.entries(updates)){written.push(n);fs.writeFileSync(path.join(dir,n),content,'utf8');}
 for(const n of assets){if(path.resolve(__dirname,n)!==path.resolve(dir,n)){written.push(n);fs.copyFileSync(path.join(__dirname,n),path.join(dir,n));}}
 }catch(e){for(const n of written){const old=path.join(backup,n);if(fs.existsSync(old))fs.copyFileSync(old,path.join(dir,n));else fs.rmSync(path.join(dir,n),{force:true});}throw e;}
 console.log('Review installed. Existing settings and Briefing credentials preserved.');console.log('Original file backup: '+backup);console.log('Run npm start to test.');
}catch(e){console.error('Installation stopped: '+e.message);process.exitCode=1;}
