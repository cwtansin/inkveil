import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookup } from 'node:dns';
import { EnvHttpProxyAgent, fetch as dispatcherFetch } from 'undici';
import ipaddr from 'ipaddr.js';
import { sqlite, snapshot } from './sqlite.mjs';
import { database, event } from './db.mjs';
import { addUser } from './auth.mjs';
import { handle } from './http.mjs';
import { seed } from './demo.mjs';
import { tick } from './jobs.mjs';
import { clamp } from './core.mjs';

const publicFolder=fileURLToPath(new URL('../public/assets/',import.meta.url));
const assetType={css:'text/css',js:'text/javascript',webp:'image/webp',woff2:'font/woff2',svg:'image/svg+xml',zip:'application/zip'};
function lookupPublic(host,options,callback){
  lookup(host,{...options,all:true},(error,addresses)=>{
    if(error) return callback(error);
    const publicAddresses=addresses.filter(({address})=>{
      try{return ipaddr.process(address).range()==='unicast';}catch{return false;}
    });
    if(!publicAddresses.length) return callback(new Error('Source resolved to a non-public network.'));
    if(options.all)return callback(null,publicAddresses);
    return callback(null,publicAddresses[0].address,publicAddresses[0].family);
  });
}
const sourceDispatcher=new EnvHttpProxyAgent({connect:{lookup:lookupPublic}});
const usesProxy=Boolean(process.env.HTTPS_PROXY||process.env.https_proxy||process.env.HTTP_PROXY||process.env.http_proxy);
async function sourceFetch(url,opts,env){
  const {hostname}=new URL(url);
  if(env.RUNTIME==='test' && ['localhost','127.0.0.1'].includes(hostname))return fetch(url,opts);
  // Direct connections pin a public DNS result. Check the target before
  // forwarding it through a deployment's configured outbound proxy, too.
  if(usesProxy)await new Promise((resolve,reject)=>lookupPublic(hostname,{all:true},error=>error?reject(error):resolve()));
  return dispatcherFetch(url,{...opts,dispatcher:sourceDispatcher});
}
function originFor(request,env){
  if(env.PUBLIC_URL)return new URL(env.PUBLIC_URL).origin;
  const forwarded=env.TRUST_PROXY==='1' ? request.headers['x-forwarded-proto'] : '';
  const scheme=forwarded==='https'?'https':'http';
  const host=request.headers.host;
  try{return new URL(scheme+'://'+host).origin;}catch{return scheme+'://localhost';}
}
async function asset(request,path){
  const match=path.match(/^\/assets\/([a-z0-9.-]+)\.([a-z0-9]+)$/i);
  if(!match||!assetType[match[2]])return new Response('Missing asset',{status:404});
  try{
    const file=resolve(publicFolder,match[1]+'.'+match[2]);
    const disk=await stat(file);
    const tag='"'+disk.size+'-'+Math.round(disk.mtimeMs)+'"';
    const headers={'Content-Type':assetType[match[2]],'Content-Length':String(disk.size),'X-Content-Type-Options':'nosniff',
      'Cache-Control':'public, max-age=3600', 'ETag':tag,
      ...(match[2]==='zip'?{'Content-Disposition':'attachment; filename="'+match[1]+'.zip"'}:{})};
    if(request.headers['if-none-match']===tag)return new Response(null,{status:304,headers});
    return new Response(request.method==='HEAD'?null:await readFile(file),{headers});
  }catch{return new Response('Missing asset',{status:404});}
}
export async function start({port=Number(process.env.PORT)||3000,host=process.env.BIND_HOST||'0.0.0.0', ...overrides}={}){
  const config={...process.env,RUNTIME:'node',...overrides};
  const DB=sqlite(config.DATABASE_PATH||'data/inkveil.sqlite'), db=database(DB);
  if(config.DEMO_DATA!=='0')await seed(db);
  if(config.ADMIN_EMAIL&&config.ADMIN_PASSWORD && !(await db.first("SELECT id FROM users WHERE role='admin' LIMIT 1"))){
    await addUser(db,{email:config.ADMIN_EMAIL,name:config.ADMIN_NAME||'Library administrator',password:config.ADMIN_PASSWORD},'admin');
  }
  let busy=false, closed=false, cycle=0, backupTask;
  const pending=new Set();
  function defer(task){
    const settled=Promise.resolve(task).catch(error=>console.error(error.message)).finally(()=>pending.delete(settled));
    pending.add(settled);
  }
  const takeSnapshot=()=>{
    if(!backupTask)backupTask=snapshot(DB.db,config.BACKUP_DIR,Math.round(clamp(config.BACKUP_KEEP||14,1,365)))
      .finally(()=>{backupTask=undefined;});
    return backupTask;
  };
  async function work(){
    if(busy||closed)return;
    busy=true;
    try{
      await tick(db,env,{maxJobs:Math.round(clamp(config.JOBS_PER_TICK||3,1,12)),maintenance:cycle++%6===0});
    }catch(error){console.error('Queue worker:',error.message);}
    finally{busy=false;}
  }
  const env={...config,DB,sourceFetch:(url,opts)=>sourceFetch(url,opts,config),defer,
    ...(config.DATABASE_PATH===':memory:'?{}:{backup:takeSnapshot})};
  const server=createServer(async(req,res)=>{
    try{
      const origin=originFor(req,env);
      const url=new URL(req.url,origin);
      if(url.origin!==origin)throw new Error('Invalid request target.');
      let response;
      if(url.pathname.startsWith('/assets/')) response=await asset(req,url.pathname);
      else{
        const forwarded=env.TRUST_PROXY==='1'&&req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
        const remoteAddress=forwarded||req.socket.remoteAddress;
        const headers=new Headers(req.headers);
        headers.delete('cf-connecting-ip');
        const hasBody=!['GET','HEAD'].includes(req.method);
        const request=new Request(url,{
          method:req.method,headers,...(hasBody?{body:Readable.toWeb(req),duplex:'half'}:{})
        });
        response=await handle(request,{...env,remoteAddress});
      }
      res.writeHead(response.status,Object.fromEntries(response.headers));
      if(req.method==='HEAD'||!response.body)res.end();
      else Readable.fromWeb(response.body).on('error',()=>res.destroy()).pipe(res);
    }catch(error){
      console.error('HTTP handler:',error.message);
      if(!res.headersSent)res.writeHead(500,{'Content-Type':'text/plain'});
      res.end('Request could not be processed.');
    }
  });
  server.headersTimeout=15000;
  server.requestTimeout=180000;
  server.maxHeadersCount=64;
  await new Promise((done,fail)=>{
    server.once('error',fail);
    server.listen(port,host,()=>{server.off('error',fail);done();});
  });
  const timer=config.WORKER_ENABLED==='0'?null:setInterval(()=>defer(work()),clamp(config.WORKER_INTERVAL_SECONDS||10,2,300)*1000);
  if(timer)defer(work());
  const interval=Number(config.BACKUP_HOURS??24);
  const backups=env.backup&&interval>0?setInterval(()=>defer(takeSnapshot().then(file=>event(db,'info','backups','Snapshot created: '+file))),Math.max(1,interval)*3600000):null;
  async function close(){
    closed=true;
    clearInterval(timer);clearInterval(backups);
    await new Promise(done=>server.close(done));
    await Promise.allSettled(pending);
    DB.close();
  }
  return {server,close,db,env,url:'http://'+(host==='0.0.0.0'?'127.0.0.1':host)+':'+server.address().port};
}
if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const portFlag=process.argv.indexOf('--port');
  const hostFlag=process.argv.indexOf('--host');
  const app=await start({
    ...(portFlag>0?{port:Number(process.argv[portFlag+1])}:{}),
    ...(hostFlag>0?{host:process.argv[hostFlag+1]}:{})
  });
  console.log('Inkveil is running at '+app.url);
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
}
