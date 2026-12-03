'use strict';
const {app,ipcMain,nativeImage,dialog}=require('electron');
const fs=require('fs/promises'), path=require('path'), {createHash,randomUUID}=require('crypto'),{pathToFileURL}=require('url');
const root=()=>path.join(app.getPath('userData'),'market-review-v1');
const images=()=>path.join(root(),'images');
const thumbs=()=>path.join(root(),'thumbs');
const db=()=>path.join(root(),'reviews.json');
const empty=()=>({schema:1,weeks:{},reviews:{}});
const idOK=id=>typeof id==='string'&&/^[a-f0-9]{64}\.(png|jpg|webp|gif|bmp)$/.test(id);
const maxImage=40*1024*1024;
function validate(data){
 if(!data||data.schema!==1||!data.weeks||Array.isArray(data.weeks)||!data.reviews||Array.isArray(data.reviews))throw Error('Invalid review database');
 const refs=new Set();
 function walk(x){if(!x||typeof x!=='object')return;if(x.kind==='image'){if(!idOK(x.image))throw Error('Invalid image reference');refs.add(x.image);}for(const v of Object.values(x))walk(v);}
 walk(data);return refs;
}
async function atomic(file,bytes){await fs.mkdir(path.dirname(file),{recursive:true});const tmp=file+'.'+randomUUID()+'.tmp';try{await fs.writeFile(tmp,bytes);await fs.rename(tmp,file);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}}
async function load(){try{const d=JSON.parse(await fs.readFile(db(),'utf8'));validate(d);return d;}catch(e){if(e.code==='ENOENT')return empty();throw e;}}
let chain=Promise.resolve();
function serial(fn){const p=chain.then(fn);chain=p.catch(()=>{});return p;}
function inspect(bytes){if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>maxImage)throw Error('Image must be smaller than 40 MB');let ext;
 if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))ext='png';
 else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)ext='jpg';
 else if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')ext='webp';
 else if(/^GIF8[79]a$/.test(bytes.toString('ascii',0,6)))ext='gif';
 else if(bytes.toString('ascii',0,2)==='BM')ext='bmp';
 else throw Error('Unsupported image format');
 const img=nativeImage.createFromBuffer(bytes);if(img.isEmpty())throw Error('Invalid image');return {ext,img};
}
async function store(bytes){const {ext}=inspect(bytes);const id=createHash('sha256').update(bytes).digest('hex')+'.'+ext;const dest=path.join(images(),id);try{await fs.access(dest);}catch{await atomic(dest,bytes);}return id;}
ipcMain.handle('review:load',()=>serial(load));
ipcMain.handle('review:save',(_e,data)=>serial(async()=>{const refs=validate(data);for(const id of refs)await fs.access(path.join(images(),id));await atomic(db(),JSON.stringify(data));return true;}));
ipcMain.handle('review:image-add',(_e,data)=>serial(()=>store(Buffer.from(data))));
ipcMain.handle('review:image-url',async(_e,id,small)=>{if(!idOK(id))throw Error('Invalid image ID');const src=path.join(images(),id);await fs.access(src);if(!small)return pathToFileURL(src).href;
 const dest=path.join(thumbs(),id+'.png');try{await fs.access(dest);}catch{const img=nativeImage.createFromPath(src);if(img.isEmpty())throw Error('Image unavailable');const size=img.getSize();const thumb=size.width>600?img.resize({width:600,quality:'good'}):img;await atomic(dest,thumb.toPNG());}return pathToFileURL(dest).href;});
ipcMain.handle('review:copy-image',async(_e,id)=>{if(!idOK(id))throw Error('Invalid image ID');const img=nativeImage.createFromPath(path.join(images(),id));if(img.isEmpty())throw Error('Image unavailable');require('electron').clipboard.writeImage(img);return true;});
ipcMain.handle('review:backup',()=>serial(async()=>{const d=await load();const refs=validate(d);const pick=await dialog.showSaveDialog({title:'Back up Market Review',defaultPath:'BYOB-Review-backup.json',filters:[{name:'Review backup',extensions:['json']}]});if(pick.canceled)return false;const files={};for(const id of refs)files[id]=(await fs.readFile(path.join(images(),id))).toString('base64');await atomic(pick.filePath,JSON.stringify({format:'BYOB-Review',data:d,files}));return true;}));
ipcMain.handle('review:restore',()=>serial(async()=>{const pick=await dialog.showOpenDialog({title:'Restore Market Review',properties:['openFile'],filters:[{name:'Review backup',extensions:['json']}]});if(pick.canceled)return false;const backup=JSON.parse(await fs.readFile(pick.filePaths[0],'utf8'));if(backup.format!=='BYOB-Review')throw Error('Not a Review backup');const refs=validate(backup.data);const checked=[];for(const id of refs){const value=backup.files?.[id];if(typeof value!=='string'||value.length>maxImage*1.4)throw Error('Missing or oversized backup image');const bytes=Buffer.from(value,'base64');const {ext}=inspect(bytes);if(createHash('sha256').update(bytes).digest('hex')+'.'+ext!==id)throw Error('Corrupt backup image');checked.push(bytes);}const old=await load();await atomic(path.join(root(),'before-restore.json'),JSON.stringify(old));for(const bytes of checked)await store(bytes);await atomic(db(),JSON.stringify(backup.data));return true;}));
