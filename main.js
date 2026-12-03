// ══════════════════════════════════════════════════════════════
// BYOB Journal — Electron Main Process
// Manages the native desktop window lifecycle.
// ══════════════════════════════════════════════════════════════
const { app, BrowserWindow, ipcMain, nativeImage, Notification, shell } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const { setupUpdater } = require('./updater');

let mainWindow = null;
let didShowMainWindow = false;

function getWorkspacesRoot() {
    return path.join(app.getPath('documents'), 'BYOB Journal Workspaces');
}

function sanitizeWorkspaceName(name) {
    const cleaned = String(name || '')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[. ]+$/g, '');

    const safeName = cleaned || 'Workspace';
    const reservedWindowsName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

    return reservedWindowsName.test(safeName) ? `${safeName} Workspace` : safeName;
}

function sanitizeFileName(name) {
    const cleaned = String(name || '')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[. ]+$/g, '');

    return cleaned || 'screenshot';
}

function extensionFromMime(type) {
    const map = {
        'image/png': '.png',
        'image/jpeg': '.jpg',
        'image/webp': '.webp',
        'image/gif': '.gif',
        'image/bmp': '.bmp'
    };

    return map[String(type || '').toLowerCase()] || '';
}

function resolveInsideWorkspacesRoot(targetPath) {
    const rootPath = path.resolve(getWorkspacesRoot());
    const resolvedPath = path.resolve(String(targetPath || ''));
    const rootPrefix = rootPath.endsWith(path.sep) ? rootPath : `${rootPath}${path.sep}`;

    if (!resolvedPath.toLowerCase().startsWith(rootPrefix.toLowerCase())) {
        throw new Error('Workspace folder path is outside the workspace root.');
    }

    return { rootPath, resolvedPath };
}

async function createUniqueDirectory(root, baseName) {
    const rootPath = path.resolve(root);
    let suffix = 1;

    while (suffix < 1000) {
        const folderName = suffix === 1 ? baseName : `${baseName} ${suffix}`;
        const folderPath = path.resolve(rootPath, folderName);
        const rootPrefix = rootPath.endsWith(path.sep) ? rootPath : `${rootPath}${path.sep}`;

        if (!folderPath.toLowerCase().startsWith(rootPrefix.toLowerCase())) {
            throw new Error('Workspace folder path is outside the workspace root.');
        }

        try {
            await fs.mkdir(folderPath, { recursive: false });
            return { folderName, folderPath };
        } catch (error) {
            if (!error || error.code !== 'EEXIST') {
                throw error;
            }
            suffix += 1;
        }
    }

    throw new Error('Could not find a free workspace folder name.');
}

async function renameWorkspaceDirectory(oldPath, newBaseName) {
    const { rootPath, resolvedPath } = resolveInsideWorkspacesRoot(oldPath);
    let suffix = 1;

    try {
        const stat = await fs.stat(resolvedPath);
        if (!stat.isDirectory()) {
            throw new Error('Workspace path is not a folder.');
        }
    } catch (error) {
        if (error && error.code === 'ENOENT') {
            return createUniqueDirectory(rootPath, newBaseName);
        }
        throw error;
    }

    while (suffix < 1000) {
        const folderName = suffix === 1 ? newBaseName : `${newBaseName} ${suffix}`;
        const nextPath = path.resolve(rootPath, folderName);

        if (nextPath.toLowerCase() === resolvedPath.toLowerCase()) {
            return { folderName, folderPath: resolvedPath };
        }

        try {
            await fs.rename(resolvedPath, nextPath);
            return { folderName, folderPath: nextPath };
        } catch (error) {
            if (!error || error.code !== 'EEXIST') {
                throw error;
            }
            suffix += 1;
        }
    }

    throw new Error('Could not find a free workspace folder name.');
}

async function ensureWorkspaceDirectory(workspace) {
    const root = getWorkspacesRoot();
    await fs.mkdir(root, { recursive: true });

    if (workspace && workspace.folderPath) {
        const { resolvedPath } = resolveInsideWorkspacesRoot(workspace.folderPath);
        await fs.mkdir(resolvedPath, { recursive: true });

        return {
            root,
            folderName: path.basename(resolvedPath),
            folderPath: resolvedPath
        };
    }

    const created = await createUniqueDirectory(root, sanitizeWorkspaceName(workspace && workspace.name));

    return {
        root,
        folderName: created.folderName,
        folderPath: created.folderPath
    };
}

function bufferFromAttachmentData(data) {
    if (!data) {
        return null;
    }

    if (Buffer.isBuffer(data)) {
        return data;
    }

    if (data instanceof ArrayBuffer) {
        return Buffer.from(new Uint8Array(data));
    }

    if (ArrayBuffer.isView(data)) {
        return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    }

    if (Array.isArray(data.data)) {
        return Buffer.from(data.data);
    }

    return null;
}

async function saveAttachment(workspace, file) {
    const allowedExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
    const workspaceInfo = await ensureWorkspaceDirectory(workspace);
    const attachmentsDir = path.join(workspaceInfo.folderPath, 'Attachments');

    await fs.mkdir(attachmentsDir, { recursive: true });

    const originalName = sanitizeFileName(file && file.name);
    const originalExt = path.extname(originalName).toLowerCase();
    const ext = allowedExtensions.has(originalExt) ? originalExt : extensionFromMime(file && file.type);

    if (!ext || !allowedExtensions.has(ext)) {
        throw new Error('Only image files can be attached.');
    }

    const baseName = sanitizeFileName(path.basename(originalName, path.extname(originalName))).slice(0, 80) || 'screenshot';
    const storedName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${baseName}${ext}`;
    const destination = path.join(attachmentsDir, storedName);

    if (file && file.path) {
        await fs.copyFile(file.path, destination);
    } else {
        const buffer = bufferFromAttachmentData(file && file.data);
        if (!buffer) {
            throw new Error('Could not read the selected image.');
        }
        await fs.writeFile(destination, buffer);
    }

    const stat = await fs.stat(destination);

    return {
        workspace: workspaceInfo,
        attachment: {
            path: destination,
            url: pathToFileURL(destination).href,
            name: originalName,
            storedName,
            type: file && file.type ? file.type : '',
            size: stat.size,
            createdAt: new Date().toISOString()
        }
    };
}

ipcMain.handle('workspace:create-folder', async (_event, workspace) => {
    const root = getWorkspacesRoot();
    const baseName = sanitizeWorkspaceName(workspace && workspace.name);

    await fs.mkdir(root, { recursive: true });
    const created = await createUniqueDirectory(root, baseName);

    return {
        root,
        folderName: created.folderName,
        path: created.folderPath
    };
});

ipcMain.handle('workspace:rename-folder', async (_event, workspace) => {
    const root = getWorkspacesRoot();
    const baseName = sanitizeWorkspaceName(workspace && workspace.name);

    await fs.mkdir(root, { recursive: true });

    if (!workspace || !workspace.folderPath) {
        const created = await createUniqueDirectory(root, baseName);

        return {
            root,
            folderName: created.folderName,
            path: created.folderPath
        };
    }

    const renamed = await renameWorkspaceDirectory(workspace.folderPath, baseName);

    return {
        root,
        folderName: renamed.folderName,
        path: renamed.folderPath
    };
});

ipcMain.handle('workspace:ensure-folder', async (_event, workspace) => {
    const ensured = await ensureWorkspaceDirectory(workspace);

    return {
        root: ensured.root,
        folderName: ensured.folderName,
        path: ensured.folderPath
    };
});

ipcMain.handle('workspace:save-attachment', async (_event, payload) => {
    return saveAttachment(payload && payload.workspace, payload && payload.file);
});

// Gallery thumbnails: persistent derived cache, no change to original files.
const { createHash } = require('crypto');
const galleryThumbRoot = () => path.join(app.getPath('userData'), 'gallery-thumbnails-v1');
const galleryThumbKey = p => createHash('sha256').update(path.resolve(p)).digest('hex');
async function galleryThumbnail(payload) {
    const { resolvedPath } = resolveInsideWorkspacesRoot(payload && payload.path);
    const [root, source] = await Promise.all([fs.realpath(getWorkspacesRoot()), fs.realpath(resolvedPath)]);
    const rel = path.relative(root, source);
    if (!rel || rel.startsWith('..'+path.sep) || path.isAbsolute(rel) || rel==='..' || path.basename(path.dirname(source)).toLowerCase() !== 'attachments' || !/\.(png|jpe?g|webp|gif|bmp)$/i.test(source)) throw new Error('Invalid attachment path');
    const stat = await fs.stat(source);
    if (!stat.isFile() || stat.size > 5*1024*1024) throw new Error('Invalid attachment size');
    const dir = galleryThumbRoot(), dest = path.join(dir, galleryThumbKey(resolvedPath)+'.png');
    await fs.mkdir(dir,{recursive:true});
    try { const cached=await fs.stat(dest); if(cached.isFile() && cached.mtimeMs>=stat.mtimeMs) return {url:pathToFileURL(dest).href}; } catch (_) {}
    const image = nativeImage.createFromPath(source);
    if (image.isEmpty()) return {url:pathToFileURL(source).href};
    const {width,height}=image.getSize();
    if (!width || !height) throw new Error('Invalid image');
    const scale=Math.min(1,720/width,480/height);
    const thumbnail=scale<1?image.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale)),quality:'good'}):image;
    const png=thumbnail.toPNG();
    // A deleted or replaced file may disappear while a thumbnail is being generated.
    await fs.access(source);
    await fs.writeFile(dest,png);
    try { await fs.access(source); } catch (err) { await fs.rm(dest,{force:true}); throw err; }
    return {url:pathToFileURL(dest).href};
}
ipcMain.handle('workspace:gallery-thumbnail', (_event,payload)=>galleryThumbnail(payload));

ipcMain.handle('workspace:delete-attachment', async (_event, attachment) => {
    if (!attachment || !attachment.path) {
        return { ok: true };
    }

    const { resolvedPath } = resolveInsideWorkspacesRoot(attachment.path);

    try {
        const stat = await fs.stat(resolvedPath);
        if (stat.isFile()) {
            await fs.unlink(resolvedPath);
        }
    } catch (error) {
        if (!error || error.code !== 'ENOENT') {
            throw error;
        }
    }

    await fs.rm(path.join(galleryThumbRoot(), galleryThumbKey(resolvedPath)+'.png'), {force:true}).catch(err=>console.error('Thumbnail cleanup failed:',err));
    return { ok: true };
});

// Economic Calendar — fixed official weekly export, local cache, no renderer URLs.
const https = require('https');
// Optional services start disabled until the renderer supplies the union of workspaces.
let moduleNews=false,moduleAI=false;
let moduleNewsAbort=new AbortController(),moduleAIAbort=new AbortController();
const NEWS_ENDPOINT = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const newsDay = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(ms);
let newsCache = null, newsLoaded = false, newsPending = null, newsLastAttempt = 0, newsError = '';
function newsFile() { return path.join(app.getPath('userData'), 'economic-calendar-cache.json'); }
function normalizeNews(rows) {
    if (!Array.isArray(rows) || rows.length > 10000) throw new Error('Unexpected calendar format');
    const clean = rows.filter(r => r && typeof r.title === 'string' && typeof r.country === 'string' && /^[A-Z]{3}$/.test(r.country) && typeof r.date === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(r.date) && Number.isFinite(Date.parse(r.date)) && ['High','Medium','Low','Holiday'].includes(r.impact)).map(r => ({title:r.title.slice(0,300),country:r.country,date:new Date(r.date).toISOString(),impact:r.impact,forecast:String(r.forecast ?? '').slice(0,80),previous:String(r.previous ?? '').slice(0,80)}));
    if (rows.length && !clean.length) throw new Error('No valid calendar events');
    return clean.sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
}
function requestNews() {
    if(!moduleNews)return Promise.reject(new Error('News module disabled'));
    return new Promise((resolve,reject)=>{
        const req=https.get(NEWS_ENDPOINT,{signal:moduleNewsAbort.signal,headers:{Accept:'application/json'}},res=>{
            if(res.statusCode!==200){res.resume(); reject(new Error('Calendar source HTTP '+res.statusCode));return;}
            let size=0; const chunks=[];
            res.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024){req.destroy(new Error('Calendar response too large'));return;}chunks.push(chunk);});
            res.on('error',reject);res.on('aborted',()=>reject(new Error('Calendar response interrupted')));
            res.on('end',()=>{try{resolve(normalizeNews(JSON.parse(Buffer.concat(chunks).toString('utf8'))));}catch(e){reject(e);}});
        });
        const timer=setTimeout(()=>req.destroy(new Error('Calendar request timed out')),12000);
        req.on('close',()=>clearTimeout(timer));req.on('error',reject);
    });
}
async function readNews(force) {
    if(newsPending) return newsPending;
    newsPending=(async()=>{
        if(!newsLoaded){newsLoaded=true;try{const saved=JSON.parse(await fs.readFile(newsFile(),'utf8'));if(Number.isFinite(saved.fetchedAt)&&saved.fetchedAt<=Date.now()){newsCache={fetchedAt:saved.fetchedAt,events:normalizeNews(saved.events)};}}catch(_){} }
        const now=Date.now();
        const needed=(!newsCache||newsDay(newsCache.fetchedAt)!==newsDay(now))&&(!newsLastAttempt||newsDay(newsLastAttempt)!==newsDay(now));
        let cooldown=false;
        if(moduleNews&&(force||needed)&&(!newsLastAttempt||now-newsLastAttempt>=60000)){
            newsLastAttempt=now;
            try{
                const events=await requestNews();
                newsCache={fetchedAt:Date.now(),events};newsError='';
                try{const file=newsFile();await fs.writeFile(file+'.tmp',JSON.stringify(newsCache),'utf8');await fs.rename(file+'.tmp',file);}catch(e){newsError='Calendar loaded, but offline cache could not be saved.';}
            }catch(e){newsError=String(e.message||'Calendar unavailable').slice(0,200);}
        }else if(force){cooldown=true;}
        return {events:newsCache?.events||[],fetchedAt:newsCache?.fetchedAt||null,error:newsError,cooldown};
    })();
    try{return await newsPending;}finally{newsPending=null;}
}
ipcMain.handle('news:calendar', (event, force) => {
    if(!mainWindow || event.sender!==mainWindow.webContents) throw new Error('Unauthorized calendar request');
    if(!moduleNews)throw new Error('News module disabled');
    return readNews(force===true);
});

// AI Daily Briefing — shared read-only endpoint, isolated from journal data.
const AI_ENDPOINT = 'https://script.google.com/macros/s/AKfycbzXRZKUzj8gE0NVkdtGXz_v237CU0iNiyZT71XuUklh-aOMlnIG7Z6icuWV0Muofs38/exec';
const AI_USER_ID = 'byob_shared';
// Set once on the developer's machine BEFORE packaging. This is a read-only
// shared credential, not a secret from users of the distributed application.
const AI_SHARED_TOKEN = '18a45dd705ed45f28ad997b884d16380490aee6dca544ea6a8571a414e53f010';
const AI_POLL_MS = 5 * 60 * 1000;
const aiDateValid = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
const aiToday = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tbilisi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const aiConfigured = () => /^[a-f0-9]{64}$/i.test(AI_SHARED_TOKEN);
const aiCacheFile = () => path.join(app.getPath('userData'),'ai-briefing-cache-v1.json');
let aiState = {version:1, latestDate:null, dates:[], items:{}, nextBefore:null, lastNotified:null, lastRead:null, fetchedAt:null, serverDate:null, catchupAfter:null,catchupBefore:null};
let aiReady, aiQueue = Promise.resolve(), aiSyncPending, aiLastAttempt=0, aiError='', aiBusy=false, aiTimer, aiListed=false;
function aiSource(s) {
    if (!s || typeof s.url!=='string' || s.url.length>8192) return null;
    try { const u=new URL(s.url); if(u.protocol!=='https:' || u.username || u.password) return null; return {title:String(s.title||u.hostname).slice(0,200),url:u.href}; } catch(_) { return null; }
}
function aiNormalize(b) {
    if (!b || b.schemaVersion!==1 || !aiDateValid(b.date) || b.timezone!=='Asia/Tbilisi' || b.language!=='ka' || !Number.isFinite(Date.parse(b.generatedAt))) throw new Error('Invalid briefing format');
    const part=(p,withSources)=>{ if(!p||typeof p.text!=='string'||!p.text.trim()||p.text.length>60000) throw new Error('Invalid briefing text'); const out={text:p.text}; if(withSources)out.sources=(Array.isArray(p.sources)?p.sources:[]).slice(0,12).map(aiSource).filter(Boolean); return out; };
    return {schemaVersion:1,date:b.date,generatedAt:new Date(b.generatedAt).toISOString(),timezone:b.timezone,language:'ka',gold:part(b.gold,true),nq:part(b.nq,true),summary:part(b.summary,false)};
}
function aiMergeDates(dates) { aiState.dates=[...new Set([...aiState.dates,...dates.filter(aiDateValid)])].sort().reverse(); }
function aiStore(b) { const clean=aiNormalize(b); aiState.items[clean.date]=clean; aiMergeDates([clean.date]); return clean; }
async function aiLoad() {
    if(!aiReady) aiReady=(async()=>{try{
        const raw=JSON.parse(await fs.readFile(aiCacheFile(),'utf8'));
        if(raw.version!==1) return;
        for(const b of Object.values(raw.items||{})){try{aiStore(b);}catch(_){}}
        aiMergeDates(Array.isArray(raw.dates)?raw.dates:[]);
        for(const k of ['latestDate','lastNotified','lastRead','serverDate','nextBefore','catchupAfter','catchupBefore']) if(aiDateValid(raw[k])) aiState[k]=raw[k];
        if(!aiState.items[aiState.latestDate]) aiState.latestDate=Object.keys(aiState.items).sort().pop()||null;
        if(Number.isFinite(raw.fetchedAt)) aiState.fetchedAt=raw.fetchedAt;
    }catch(_){} })();
    return aiReady;
}
async function aiSave(){const f=aiCacheFile();await fs.writeFile(f+'.tmp',JSON.stringify(aiState),'utf8');await fs.rename(f+'.tmp',f);}
function aiSerial(fn){const signal=moduleAIAbort.signal;const p=aiQueue.then(async()=>{if(!moduleAI||signal.aborted)throw new Error('Briefing module disabled');await aiLoad();if(!moduleAI||signal.aborted)throw new Error('Briefing module disabled');return fn();});aiQueue=p.catch(()=>{});return p;}
function aiSnapshot(){return {configured:aiConfigured(),latest:aiState.items[aiState.latestDate]||null,dates:aiState.dates,cachedDates:Object.keys(aiState.items),nextBefore:aiState.nextBefore,unread:!!aiState.latestDate&&(!aiState.lastRead||aiState.latestDate>aiState.lastRead),fetchedAt:aiState.fetchedAt,serverDate:aiToday(),error:aiError,busy:aiBusy};}
function aiBroadcast(){if(moduleAI&&mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('ai:state',aiSnapshot());}
// Apps Script ContentService redirects POST results to a one-time Google-hosted
// GET URL. Never forward the token or POST body to any redirect target.
function aiRequest(action, extra={}) {
    if(!moduleAI)return Promise.reject(new Error('Briefing module disabled'));
    const signal=moduleAIAbort.signal;
    if(!aiConfigured())return Promise.reject(new Error('Shared Token is not configured.'));
    const payload=JSON.stringify({userId:AI_USER_ID,token:AI_SHARED_TOKEN,action,...extra});
    return new Promise((resolve,reject)=>{
        let active,done=false;
        const finish=(err,data)=>{if(done)return;done=true;clearTimeout(timer);if(err)reject(err);else resolve(data);};
        const timer=setTimeout(()=>{finish(new Error('Briefing request timed out.'));active?.destroy();},30000);
        function send(url,method,redirects){
            if(done)return;
            if(signal.aborted){finish(new Error('Briefing module disabled'));return;}
            const headers={Accept:'application/json'};
            if(method==='POST'){headers['Content-Type']='application/json';headers['Content-Length']=Buffer.byteLength(payload);}
            active=https.request(url,{method,headers,signal},res=>{
                if([301,302,303,307,308].includes(res.statusCode)){
                    res.resume();let target;try{target=new URL(res.headers.location,url);}catch(_){finish(new Error('Invalid API redirect.'));return;}
                    if(redirects>=3||target.protocol!=='https:'||target.hostname!=='script.googleusercontent.com'||target.username||target.password||target.port){finish(new Error('Unexpected API redirect. Check deployment access.'));return;}
                    send(target,'GET',redirects+1);return;
                }
                if(res.statusCode!==200){res.resume();finish(new Error('Briefing API HTTP '+res.statusCode));return;}
                let size=0;const chunks=[];
                res.on('data',c=>{size+=c.length;if(size>1024*1024){finish(new Error('Briefing response too large.'));res.destroy();return;}chunks.push(c);});
                res.on('error',()=>finish(new Error('Briefing response interrupted.')));
                res.on('aborted',()=>finish(new Error('Briefing response interrupted.')));
                res.on('end',()=>{if(done)return;try{const r=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(r.ok!==true)throw new Error(r.error==='UNAUTHORIZED'?'Shared Token rejected.':r.error==='NOT_FOUND'?'Briefing not found.':'Briefing API returned an error.');if(r.schemaVersion!==1)throw new Error('Unsupported API version.');finish(null,r);}catch(e){finish(e instanceof SyntaxError?new Error('Invalid API response.'):e);}});
            });
            active.on('error',()=>finish(new Error('Could not connect to briefing API.')));
            active.end(method==='POST'?payload:undefined);
        }
        send(new URL(AI_ENDPOINT),'POST',0);
    });
}
async function aiList(before,track=true){const r=await aiRequest('history',{limit:30,...(before?{before}:{})});if(!Array.isArray(r.dates)||r.dates.some(d=>!aiDateValid(d))||(r.nextBefore!==null&&!aiDateValid(r.nextBefore)))throw new Error('Invalid history response.');aiMergeDates(r.dates);if(track)aiState.nextBefore=r.nextBefore;return r;}
function aiNotify(date){
    if(!moduleAI||!Notification.isSupported())return;
    try{const n=new Notification({title:'BYOB Journal · AI',body:'New daily market briefing · '+date,icon:path.join(__dirname,'icon.ico')});n.on('click',()=>{if(mainWindow&&!mainWindow.isDestroyed()){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();mainWindow.webContents.send('ai:open');}});n.show();}catch(_){}
}
function aiSync(force=false){
    if(!moduleAI)return Promise.resolve(aiSnapshot());
    const signal=moduleAIAbort.signal;
    if(aiSyncPending)return aiSyncPending;
    aiSyncPending=aiSerial(async()=>{
        if(!moduleAI||signal.aborted)return aiSnapshot();
        if(!aiConfigured()){aiError='Shared Token is not configured.';aiBroadcast();return aiSnapshot();}
        if(Date.now()-aiLastAttempt<60000)return aiSnapshot();
        aiLastAttempt=Date.now();aiBusy=true;aiBroadcast();
        try{
            const old=aiState.latestDate;
            const r=await aiRequest('latest');
            if(signal.aborted)return aiSnapshot();
            if(r.briefing!==null){const b=aiStore(r.briefing);aiState.latestDate=b.date;}
            // Preserve the last locally saved briefing when the server has no data.
            aiState.fetchedAt=Date.now();aiState.serverDate=aiDateValid(r.serverDate)?r.serverDate:null;aiError='';
            let notify=false;
            if(aiState.latestDate&&r.briefing&&(!aiState.lastNotified||aiState.latestDate>aiState.lastNotified)){aiState.lastNotified=aiState.latestDate;notify=true;}
            if(old&&aiState.latestDate>old&&!aiState.catchupAfter){aiState.catchupAfter=old;aiState.catchupBefore=null;}
            await aiSave();if(signal.aborted)return aiSnapshot();if(notify)aiNotify(aiState.latestDate);aiBroadcast();
            if(!aiListed||force||old!==aiState.latestDate){if(signal.aborted)return aiSnapshot();const first=await aiList();if(aiState.catchupAfter&&(!aiState.catchupBefore||old!==aiState.latestDate))aiState.catchupBefore=first.nextBefore;aiListed=true;await aiSave();}
            // Download missed days in bounded batches; older archive entries are
            // fetched on demand. First installation does not download all history.
            if(signal.aborted)return aiSnapshot();
            if(aiState.catchupAfter){
                const after=aiState.catchupAfter;
                if(aiState.catchupBefore&&aiState.catchupBefore>after){const page=await aiList(aiState.catchupBefore,false);aiState.catchupBefore=page.nextBefore;}
                const missing=aiState.dates.filter(d=>d>after&&!aiState.items[d]);
                for(const date of missing.slice(0,3)){if(signal.aborted)return aiSnapshot();const item=await aiRequest('get',{date});if(!item.briefing||item.briefing.date!==date)throw new Error('Invalid archived briefing.');aiStore(item.briefing);await aiSave();}
                if(missing.length<=3&&(!aiState.catchupBefore||aiState.catchupBefore<=after)){aiState.catchupAfter=null;aiState.catchupBefore=null;}
                await aiSave();
            }
        }catch(e){aiError=String(e.message||'Briefing unavailable.').slice(0,160);}
        finally{aiBusy=false;aiBroadcast();}
        return aiSnapshot();
    }).catch(()=>aiSnapshot()).finally(()=>{aiSyncPending=null;});return aiSyncPending;
}
function aiSender(e){if(!mainWindow||mainWindow.isDestroyed()||e.sender!==mainWindow.webContents)throw new Error('Unauthorized AI request');if(!moduleAI)throw new Error('Briefing module disabled');}
ipcMain.handle('ai:snapshot',async e=>{aiSender(e);await aiLoad();return aiSnapshot();});
ipcMain.handle('ai:refresh',e=>{aiSender(e);return aiSync(true);});
ipcMain.handle('ai:history',e=>{aiSender(e);return aiSerial(async()=>{try{if(aiState.nextBefore){await aiList(aiState.nextBefore);await aiSave();}aiError='';}catch(err){aiError=String(err.message||'History unavailable.').slice(0,160);}aiBroadcast();return aiSnapshot();});});
ipcMain.handle('ai:get',(e,date)=>{aiSender(e);if(!aiDateValid(date))throw new Error('Invalid date');return aiSerial(async()=>{if(aiState.items[date])return aiState.items[date];const r=await aiRequest('get',{date});if(!r.briefing||r.briefing.date!==date)throw new Error('Invalid archived briefing.');const b=aiStore(r.briefing);await aiSave();aiBroadcast();return b;});});
ipcMain.handle('ai:read',(e,date)=>{aiSender(e);return aiSerial(async()=>{if(date===aiState.latestDate&&(!aiState.lastRead||date>aiState.lastRead)){aiState.lastRead=date;try{await aiSave();}catch(_){}aiBroadcast();}return aiSnapshot();});});
ipcMain.handle('ai:source',async(e,url)=>{aiSender(e);await aiLoad();const source=aiSource({url});if(!source||!Object.values(aiState.items).some(b=>[...b.gold.sources,...b.nq.sources].some(s=>s.url===source.url)))throw new Error('Invalid source URL');await shell.openExternal(source.url);});
function aiStart(){if(moduleAI&&!aiTimer){const current=moduleAIAbort.signal;Promise.resolve(aiSyncPending).catch(()=>{}).then(()=>{if(moduleAI&&!current.aborted)aiSync();});aiTimer=setInterval(()=>aiSync(),AI_POLL_MS);aiTimer.unref?.();}}
function aiStop(){if(aiTimer){clearInterval(aiTimer);aiTimer=null;}}

// Window buttons (minimize / maximize / close) follow the app theme
const WINDOW_THEMES = {
    navy:   { background: '#0F1117', overlay: '#131723', symbol: '#A8AFC0' },
    amoled: { background: '#000000', overlay: '#0A0A0C', symbol: '#B4B3B8' }
};

ipcMain.on('theme:set', (_event, name) => {
    if (!mainWindow) return;
    const theme = WINDOW_THEMES[name] || WINDOW_THEMES.navy;
    mainWindow.setBackgroundColor(theme.background);
    if (process.platform !== 'darwin' && mainWindow.setTitleBarOverlay) {
        mainWindow.setTitleBarOverlay({
            color: theme.overlay,
            symbolColor: theme.symbol,
            height: 38
        });
    }
});

function showMainWindow() {
    if (!mainWindow || didShowMainWindow) {
        return;
    }

    didShowMainWindow = true;
    mainWindow.center();
    mainWindow.show();
    mainWindow.focus();
}

function createWindow() {
    didShowMainWindow = false;

    mainWindow = new BrowserWindow({
        width: 1480,
        height: 940,
        minWidth: 1024,
        minHeight: 700,
        backgroundColor: '#0F1117',
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: '#131723',
            symbolColor: '#A8AFC0',
            height: 38
        },
        autoHideMenuBar: true,
        show: false,
        icon: path.join(__dirname, 'icon.ico'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            spellcheck: false
        }
    });

    mainWindow.loadFile('index.html').catch((error) => {
        console.error('Failed to load index.html:', error);
        showMainWindow();
    });

    // Prevent white flash — show only when content is painted
    mainWindow.once('ready-to-show', showMainWindow);
    mainWindow.webContents.once('did-finish-load', showMainWindow);
    setTimeout(showMainWindow, 3000);

    mainWindow.webContents.on('did-start-navigation',(_e,_url,inPlace,isMainFrame)=>{if(isMainFrame&&!inPlace)setModuleServices(false,false);});
    mainWindow.webContents.on('render-process-gone',()=>setModuleServices(false,false));
    mainWindow.on('closed', () => {
        setModuleServices(false,false);
        mainWindow = null;
    });
}

// ── App Lifecycle ────────────────────────────────────────────
app.whenReady().then(() => {
    setupUpdater(() => mainWindow);
    if(process.platform==='win32') app.setAppUserModelId('com.byob.journal');
    createWindow();
});

app.on('before-quit',()=>setModuleServices(false,false));

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});
// Global Market Review (isolated storage and IPC)
require("./review-main");

// Optional service IPC: one shared instance of each service per app.
function setModuleServices(news,ai){
 if(news!==moduleNews){moduleNews=news;if(news){moduleNewsAbort=new AbortController();newsLastAttempt=0;}else{moduleNewsAbort.abort();}}
 if(ai!==moduleAI){moduleAI=ai;if(ai){moduleAIAbort=new AbortController();aiStart();}else{aiStop();moduleAIAbort.abort();}}
}
ipcMain.handle('modules:set-services',async(e,state)=>{if(!mainWindow||mainWindow.isDestroyed()||e.sender!==mainWindow.webContents||e.senderFrame!==mainWindow.webContents.mainFrame)throw new Error('Unauthorized module request');if(!state||typeof state.news!=='boolean'||typeof state.ai!=='boolean')throw new Error('Invalid module configuration');const previousNews=!moduleNews&&state.news?newsPending:null;setModuleServices(state.news,state.ai);if(previousNews)await previousNews.catch(()=>{});return {ok:true};});
