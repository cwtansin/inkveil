import { handle } from './http.mjs';
import { database } from './db.mjs';
import { seed } from './demo.mjs';
import { addUser } from './auth.mjs';
import { tick } from './jobs.mjs';
import { assets } from './worker-assets.mjs';

async function initialize(env){
  const db=database(env.DB);
  if(env.DEMO_DATA!=='0') await seed(db);
  if(env.ADMIN_EMAIL&&env.ADMIN_PASSWORD&&!(await db.first("SELECT 1 admin FROM users WHERE role='admin' LIMIT 1"))){
    try {
      await addUser(db,{email:env.ADMIN_EMAIL,name:env.ADMIN_NAME||'Library administrator',password:env.ADMIN_PASSWORD},'admin');
    }catch(error){if(error.status!==409)throw error;}
  }
  return db;
}
export default {
  async fetch(request,env,context){
    const pathname=new URL(request.url).pathname;
    const asset=assets[pathname];
    if(asset) return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(asset.base64),c=>c.charCodeAt(0)),{
      headers:{'Content-Type':asset.type,'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}
    });
    if(!env.DB)return new Response('Database binding unavailable.',{status:503});
    try {
      await initialize(env);
      return handle(request,{...env,RUNTIME:'worker',defer:task=>context.waitUntil(task)});
    }catch(error){
      console.error('Runtime initialization:',error.message);
      return new Response('Service initialization failed.',{status:503});
    }
  },
  async scheduled(_event,env,ctx){
    const db=await initialize(env);
    ctx.waitUntil(tick(db,{...env,RUNTIME:'worker'},{maxJobs:3}));
  }
};
