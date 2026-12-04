import { AppError, clamp, digest, id, imageUrl, list, now, parse, requireValue, s, slugify, truth } from './core.mjs';
import { event, settings, bookShape } from './db.mjs';
import { blocksOf, isFanqie, language, normalizeSource, previewImport } from './sources.mjs';
import { publish, confirmImport, queueSync, repairFanqieDraftOrder, tick } from './jobs.mjs';
import { providers, checkTranslation, translationConnection } from './translate.mjs';
import { checkGeminiKey, encryptedGeminiKey, geminiKeyRecord, geminiKeyStorage, geminiModelName, geminiProvider } from './gemini.mjs';
import { isSiteOwnerAccount } from './auth.mjs';

const requiredText=(value,label,max=250)=>requireValue(s(value,max),label+' is required.');
async function find(db, table, value) {
  const row=await db.first(`SELECT * FROM ${table} WHERE id=?`,s(value,120));
  if(!row)throw new AppError('The selected record no longer exists.',404);
  return row;
}
const metadata=input=>({
  title:requiredText(input.title,'Title'), original:s(input.original,250), aliases:JSON.stringify(list(input.aliases)),
  author:requiredText(input.author,'Author',180), summary:s(input.summary,8000), language:s(input.language,8)||'und',
  genres:JSON.stringify(list(input.genres)), tags:JSON.stringify(list(input.tags)),
  status:['Ongoing','Completed','Hiatus'].includes(input.status)?input.status:'Ongoing',cover:imageUrl(input.cover)||'',
  rights:s(input.rights,2000),featured:Number(truth(input.featured)),hidden:Number(truth(input.hidden)),
  autoUpdate:Number(truth(input.autoUpdate)),autoPublish:Number(truth(input.autoPublish)),
  poll:Math.round(clamp(input.pollMinutes||60,5,10080))
});
const keys=['title','original','aliases','author','summary','language','genres','tags','status','cover','rights','featured','hidden'];
function chapterBlocks(input) {
  const source=String(input.blocks??'').trim();
  const raw=parse(source);
  if(!Array.isArray(raw) || !raw.length || raw.length>1600 || source.length>350000) throw new AppError('Enter a valid JSON array of chapter blocks.');
  const blocks=raw.map(block=>{
    if(!block || !['p','quote','break','heading'].includes(block.kind) || typeof block.text!=='string' ||
      (block.kind==='break'?block.text.trim():!block.text.trim())) throw new AppError('Each block needs a valid kind and text.');
    return {kind:block.kind,text:block.text};
  });
  return blocks;
}
export async function adminMutation(path, db, env, user, input) {
  switch(path){
    case 'import/preview': return previewImport(db,env,user,input);
    case 'import/confirm': {
      const imported=await confirmImport(db,user,input);
      return {...imported,redirect:'/admin/catalogue?novel='+encodeURIComponent(imported.id)};
    }
    case 'cover':{
      const base64=String(input.base64||'');
      if(base64.length>280000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64))throw new AppError('Upload a WebP cover under 205 KB.');
      let binary;
      try{binary=atob(base64);}catch{throw new AppError('The cover could not be decoded.');}
      if(binary.length<24 || binary.slice(0,4)!=='RIFF' || binary.slice(8,12)!=='WEBP' ||
        !['VP8 ','VP8L','VP8X'].includes(binary.slice(12,16)))throw new AppError('Choose a valid WebP image.');
      const media=id();
      await db.run('INSERT INTO cover_media VALUES (?,?,?)',media,base64,now());
      return {url:'/media/'+media+'.webp',message:'Cover uploaded. Save the novel to apply it.'};
    }
    case 'source':{
      const source=normalizeSource(input,env);
      const current=await db.first('SELECT * FROM sources WHERE origin=?',source.origin);
      await db.batch([
        [`INSERT INTO sources(id,origin,adapter,config,name,rights,enabled) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(origin) DO UPDATE SET adapter=excluded.adapter,config=excluded.config,name=excluded.name,
          rights=excluded.rights,enabled=excluded.enabled`,current?.id||id(),source.origin,source.adapter,source.config,source.name,source.rights,source.enabled],
        [`UPDATE jobs SET status='paused',lease_token=NULL,lease_until=NULL,error='Source disabled.',updated=?
          WHERE ?=0 AND status='running' AND novel_id IN (SELECT n.id FROM novels n JOIN sources s ON s.id=n.source_id WHERE s.origin=?)`,now(),source.enabled,source.origin]
      ]);
      await event(db,'info','sources',(source.enabled?'Enabled ':'Disabled ')+source.origin);
      return {message:'Source configuration saved.'};
    }
    case 'novel':{
      const n=metadata(input), existing=input.id?await find(db,'novels',input.id):null, time=now();
      if(existing){
        await db.batch([
          [`UPDATE novels SET ${keys.map(key=>key+'=?').join(',')},auto_update=?,auto_publish=?,poll_minutes=?,
            next_check=CASE WHEN poll_minutes<>? OR auto_update<>? THEN ? ELSE COALESCE(next_check,?) END WHERE id=?`,
            ...keys.map(key=>n[key]),n.autoUpdate,n.autoPublish,n.poll,n.poll,n.autoUpdate,time+n.poll*60000,time+n.poll*60000,existing.id],
          [`UPDATE jobs SET status='paused',lease_token=NULL,lease_until=NULL,updated=? WHERE novel_id=? AND status='running' AND ?=1`,time,existing.id,n.hidden]
        ]);
        return {message:'Novel saved.'};
      }
      const novelId=id();
      const titleSlug=slugify(n.title)||'novel';
      const slug=await db.first('SELECT id FROM novels WHERE slug=?',titleSlug)?titleSlug+'-'+novelId.slice(0,8):titleSlug;
      await db.run(`INSERT INTO novels(id,slug,${keys.join(',')},created,updated,auto_update) VALUES (?,?,${keys.map(()=>'?').join(',')},?,?,0)`,
        novelId,slug,...keys.map(key=>n[key]),time,time);
      return {redirect:'/admin/catalogue?novel='+encodeURIComponent(novelId)};
    }
    case 'novel/delete':{
      const n=await find(db,'novels',input.id);
      if(input.confirm!==n.slug) throw new AppError('Type the exact novel slug to delete it.');
      await db.run('DELETE FROM novels WHERE id=?',n.id);
      await event(db,'warning','catalogue','Deleted '+n.title);
      return {redirect:'/admin/catalogue'};
    }
    case 'novel/priority':{
      const n=await find(db,'novels',input.id);
      await db.run("UPDATE jobs SET priority=?,updated=? WHERE novel_id=? AND status IN ('queued','paused','failed')",
        Math.trunc(clamp(input.priority,-100,100)),now(),n.id);
      return {message:'Priority updated for the novel’s waiting jobs.'};
    }
    case 'novel/sync':{
      const n=await find(db,'novels',input.id);
      if(!n.source_id||n.hidden) throw new AppError('A visible, source-backed novel is required.');
      await queueSync(db,n.id,now(),50);
      return {message:'Source check queued.'};
    }
    case 'chapter/new':{
      const n=await find(db,'novels',input.novel);
      const ordinal=Number(input.ordinal), title=requiredText(input.title,'Chapter title');
      if(!Number.isSafeInteger(ordinal)||ordinal<1||ordinal>10000000)throw new AppError('Enter a positive chapter number.');
      if(await db.first('SELECT id FROM chapters WHERE novel_id=? AND ordinal=?',n.id,ordinal))throw new AppError('This chapter number already exists.',409);
      const c=id(), v=id(), time=now(), blocks=chapterBlocks(input);
      await db.batch([
        [`INSERT INTO chapters(id,novel_id,ordinal,title,source_title,source_key,state) VALUES (?,?,?,?,?,?,'review')`,c,n.id,ordinal,title,title,'manual:'+ordinal],
        [`INSERT INTO versions(id,chapter_id,title,blocks,model,checks,created) VALUES (?,?,?,?,?,'{"errors":[],"warnings":[]}',?)`,
          v,c,title,JSON.stringify(blocks),'Manual edit',time]
      ]);
      return {redirect:'/admin/chapters?chapter='+encodeURIComponent(c)};
    }
    case 'chapter/text':{
      const ch=await find(db,'chapters',input.chapter);
      const title=requiredText(input.title,'Chapter title');
      if(!['original','english'].includes(input.textKind))throw new AppError('Choose the type of chapter text.');
      const blocks=blocksOf(String(input.text||'').split(/\r?\n/));
      const time=now();
      const free=`NOT EXISTS (SELECT 1 FROM jobs WHERE chapter_id=? AND status='running')`;
      const updates=[];
      if(input.textKind==='original'){
        if(!ch.source_url)throw new AppError('Choose a chapter imported from a source website.');
        const novel=await find(db,'novels',ch.novel_id);
        const detected=language(blocks.map(block=>block.text).join('\n'));
        const original={title,blocks,language:detected==='und'?novel.language:detected,manual:true};
        const text=JSON.stringify(original);
        updates.push([`UPDATE chapters SET source_text=?,source_digest=? WHERE id=? AND `+free,text,await digest(text),ch.id,ch.id]);
      }else{
        const original=parse(ch.source_text);
        const numbered=entries=>entries.map((entry,i)=>({...entry,id:i+1}));
        const checks=original?checkTranslation(numbered(original.blocks),numbered(blocks),{english:original.language==='en'}):{errors:[],warnings:[]};
        updates.push(
          [`INSERT INTO versions(id,chapter_id,title,blocks,model,checks,source_digest,created)
            SELECT ?,?,?,?,?,?,?,? WHERE `+free,id(),ch.id,title,JSON.stringify(blocks),'Manual translation',JSON.stringify(checks),ch.source_digest,time,ch.id],
          [`UPDATE chapters SET state='review',publish_after=NULL WHERE id=? AND `+free,ch.id,ch.id]
        );
      }
      updates.push([`UPDATE jobs SET status='paused',error=NULL,force=0,updated=? WHERE chapter_id=? AND status IN ('queued','failed','paused')`,time,ch.id]);
      const [result]=await db.batch(updates);
      if(!result.meta.changes)throw new AppError('Translation is running. Refresh the chapter before saving another version.',409);
      return {redirect:'/admin/chapters?chapter='+encodeURIComponent(ch.id)};
    }
    case 'chapter/translate':{
      const ch=await find(db,'chapters',input.chapter);
      const novel=await find(db,'novels',ch.novel_id);
      if(!novel.source_id||novel.hidden||!ch.source_url)throw new AppError('Choose a visible chapter imported from a source.');
      const source=await find(db,'sources',novel.source_id);
      if(!source.enabled)throw new AppError('Enable this source under Sources first.');
      const original=parse(ch.source_text);
      if(!['en','und'].includes(original?.language||novel.language)&&!await translationConnection(db,env,await settings(db,env))){
        throw new AppError('Connect a translation provider under Translation settings first. You can also save an English draft on this page.',409);
      }
      const time=now();
      const result=await db.run(`UPDATE jobs SET status='queued',attempts=0,ready=?,updated=?,error=NULL,
        force=CASE WHEN status='done' THEN 1 ELSE 0 END WHERE chapter_id=? AND status<>'running'`,time,time,ch.id);
      if(!result.meta.changes)throw new AppError('Translation is already running or the job is unavailable. Refresh the chapter.',409);
      const work=tick(db,env,{chapterId:ch.id,maintenance:false});
      if(env.defer)env.defer(work);else await work;
      return {redirect:'/admin/chapters?chapter='+encodeURIComponent(ch.id)};
    }
    case 'chapter/edit':{
      const ch=await find(db,'chapters',input.chapter);
      const blocks=chapterBlocks(input);
      const title=requiredText(input.title,'Chapter title');
      const original=parse(ch.source_text);
      const numbered=entries=>entries.map((entry,i)=>({...entry,id:i+1}));
      const checks=original?checkTranslation(numbered(original.blocks),numbered(blocks),{english:original.language==='en'}):{errors:[],warnings:[]};
      await db.batch([
        [`INSERT INTO versions(id,chapter_id,title,blocks,model,checks,source_digest,created) VALUES (?,?,?,?,?,?,?,?)`,
          id(),ch.id,title,JSON.stringify(blocks),'Manual edit',JSON.stringify(checks),ch.source_digest,now()],
        [`UPDATE chapters SET state='review',publish_after=NULL WHERE id=?`,ch.id]
      ]);
      return {message:'New version saved.'};
    }
    case 'chapter/publish':
    case 'chapter/schedule':{
      const ch=await find(db,'chapters',input.chapter), version=await find(db,'versions',input.version);
      if(version.chapter_id!==ch.id)throw new AppError('This version belongs to a different chapter.');
      const info=parse(version.checks,{errors:[],warnings:[]});
      if(info.errors?.length && !truth(input.override))throw new AppError('Review the quality errors and record an explicit override.');
      if(path.endsWith('schedule')){
        const time=Date.parse(String(input.date||''));
        if(!Number.isFinite(time)||time<=now())throw new AppError('Enter a future date and time.');
        const latest=await db.first('SELECT id FROM versions WHERE chapter_id=? ORDER BY created DESC LIMIT 1',ch.id);
        if(latest?.id!==version.id)throw new AppError('Only the newest revision can be scheduled.');
        await db.run("UPDATE chapters SET state='scheduled',publish_after=? WHERE id=?",time,ch.id);
        return {message:'Chapter publication scheduled.'};
      }
      await publish(db,ch.id,version.id);
      await db.run(`UPDATE jobs SET status='done',error=NULL,force=0,updated=? WHERE chapter_id=? AND status IN ('queued','paused','failed')`,now(),ch.id);
      return {message:'Chapter published.'};
    }
    case 'chapter/unpublish':{
      const ch=await find(db,'chapters',input.chapter);
      await db.batch([
        [`UPDATE chapters SET state='review',published_version=NULL,published=NULL,publish_after=NULL WHERE id=?`,ch.id],
        ['DELETE FROM notifications WHERE chapter_id=?',ch.id]
      ]);
      return {message:'Chapter unpublished.'};
    }
    case 'chapter/regenerate':{
      const ch=await find(db,'chapters',input.chapter);
      if(!ch.source_url)throw new AppError('This chapter has no source URL to regenerate from.');
      const result=await db.run(`UPDATE jobs SET status='queued',attempts=0,force=1,ready=?,updated=?,error=NULL
        WHERE chapter_id=? AND status<>'running'`,now(),now(),ch.id);
      if(!result.meta.changes)throw new AppError('An active job already owns this chapter.',409);
      return {message:'Regeneration queued.'};
    }
    case 'job':{
      const job=await find(db,'jobs',input.id);
      const action=s(input.action,40);
      if(action==='priority'){
        await db.run('UPDATE jobs SET priority=?,updated=? WHERE id=?',Math.trunc(clamp(input.priority,-100,100)),now(),job.id);
      }else{
        const state={pause:'paused',cancel:'cancelled',resume:'queued',retry:'queued'}[action];
        if(!state||job.status==='done')throw new AppError('This transition is unavailable.');
        await db.run(`UPDATE jobs SET status=?,ready=?,updated=?,lease_token=NULL,lease_until=NULL,
          attempts=CASE WHEN ?='queued' THEN 0 ELSE attempts END,error=NULL WHERE id=? AND status=?`,state,now(),now(),state,job.id,job.status);
      }
      return {message:'Job updated.'};
    }
    case 'tick':{
      if(env.defer) {env.defer(tick(db,env,{maxJobs:1}));return {message:'Worker pass started. Refresh the queue to see results.'};}
      const count=await tick(db,env,{maxJobs:1});
      return {message:count?'Processed one job.':'No ready jobs.'};
    }
    case 'glossary':{
      const n=await find(db,'novels',input.novel);
      const original=requiredText(input.original,'Original term',120);
      if(truth(input.remove)){
        await db.run('DELETE FROM glossary WHERE novel_id=? AND original=?',n.id,original);
      }else await db.run(`INSERT INTO glossary VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(novel_id,original) DO UPDATE SET english=excluded.english,kind=excluded.kind,notes=excluded.notes,
        locked=excluded.locked,updated=excluded.updated`,n.id,original,requiredText(input.english,'English term',120),
        s(input.kind,50)||'Term',s(input.notes,500),Number(truth(input.locked)),now());
      return {message:'Glossary updated.'};
    }
    case 'translation/gemini/connect':{
      if(env.GEMINI_API_KEY?.trim())throw new AppError('This deployment manages the Gemini key in its server environment.',409);
      if(!geminiKeyStorage(env))throw new AppError('Configure secure key storage on the server first.',503);
      const cfg=await settings(db,env);
      const switching=cfg.provider!==geminiProvider;
      const model=(!switching&&cfg.model)||providers(env)[geminiProvider].model;
      const key=typeof input.apiKey==='string'?input.apiKey.trim():'';
      await checkGeminiKey(env,key,model);
      const update=switching?{provider:geminiProvider,model:'',inputRate:0,outputRate:0}:{provider:geminiProvider};
      await db.batch([
        ["INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          geminiKeyRecord,await encryptedGeminiKey(env,key)],
        [`INSERT INTO settings VALUES ('settings',?)
          ON CONFLICT(key) DO UPDATE SET value=json_patch(settings.value,excluded.value)`,JSON.stringify(update)]
      ]);
      return {message:'Google Gemini is connected.'};
    }
    case 'translation/gemini/disconnect':{
      await db.run('DELETE FROM settings WHERE key=?',geminiKeyRecord);
      return {message:'Gemini key removed.'};
    }
    case 'settings':{
      const provider=s(input.provider,40)||'default';
      if(!Object.hasOwn(providers(env),provider))throw new AppError('Choose a server-configured provider.');
      const model=s(input.model,100);
      if(provider===geminiProvider&&model&&!geminiModelName(model))throw new AppError('Enter a valid Gemini model name, or leave the model blank.');
      const config={provider,model,prompt:s(input.prompt,8000),
        daily:clamp(input.daily,0,1000000),monthly:clamp(input.monthly,0,10000000),
        inputRate:clamp(input.inputRate,0,1000000),outputRate:clamp(input.outputRate,0,1000000),
        maxOutputTokens:Math.round(clamp(input.maxOutputTokens,512,16000)),
        comments:truth(input.comments),discovery:truth(input.discovery),hideDemo:truth(input.hideDemo),
        homeSections:Object.fromEntries(['continue','popular','genres','updates','newly','completed'].map(key=>[key,truth(input['home_'+key])]))};
      await db.run("INSERT INTO settings VALUES ('settings',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(config));
      return {message:'Settings saved.'};
    }
    case 'moderate':{
      const table={review:'reviews',comment:'comments'}[input.kind];
      if(!table)throw new AppError('Choose a valid item.');
      await db.run(`UPDATE ${table} SET hidden=? WHERE id=?`,Number(truth(input.hidden)),s(input.id,100));
      return {message:'Moderation saved.'};
    }
    case 'report':{
      const status=['open','resolved','dismissed'].includes(input.status)?input.status:null;
      if(!status)throw new AppError('Choose a valid report status.');
      await db.run('UPDATE reports SET status=? WHERE id=?',status,s(input.id,100));
      return {message:'Report updated.'};
    }
    case 'user':{
      const person=await find(db,'users',input.id);
      if(isSiteOwnerAccount(person))throw new AppError('Manage Site owner access in ChatGPT Sites.',403);
      if(person.id===user.id)throw new AppError('You cannot change your own administrator access.');
      const role=input.role==='admin'?'admin':'reader';
      const disabled=Number(truth(input.disabled));
      await db.batch([['UPDATE users SET role=?,disabled=? WHERE id=?',role,disabled,person.id],
        ['DELETE FROM sessions WHERE user_id=?',person.id]]);
      await event(db,'info','accounts','Changed account permissions for '+person.id);
      return {message:'Account permissions saved.'};
    }
    case 'backup':{
      if(!env.backup)throw new AppError('This runtime uses provider-managed backups.',409);
      const backup=await env.backup();
      await event(db,'info','backups','Snapshot created: '+backup);
      return {message:'Database snapshot created.'};
    }
    default:throw new AppError('Admin action not found.',404);
  }
}
export async function adminData(db,env,url,section){
  const selected=s(url.searchParams.get('novel'),120), chapter=s(url.searchParams.get('chapter'),120);
  const page=Math.round(clamp(url.searchParams.get('page'),1,10000)), offset=(page-1)*50;
  const base={section,page};
  if(section==='sources')return {...base, sources:await db.all('SELECT * FROM sources ORDER BY name')};
  if(section==='import')return {...base,recent:await db.all(`SELECT n.id,n.title,n.source_url,
    (SELECT COUNT(*) FROM chapters c WHERE c.novel_id=n.id) AS chapters,
    (SELECT COUNT(*) FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL) AS published
    FROM novels n WHERE n.source_id IS NOT NULL AND n.hidden=0 ORDER BY n.created DESC LIMIT 5`)};
  if(section==='catalogue'){
    const novel=selected?bookShape(await find(db,'novels',selected)):null;
    if(!novel)return {...base,novel,novels:await db.all('SELECT * FROM novels ORDER BY created DESC LIMIT 51 OFFSET ?',offset)};
    const fanqieStart=await repairFanqieDraftOrder(db,env,novel);
    const [chapters,progress,next,config]=await Promise.all([
      db.all(`SELECT c.*,j.status AS job_status FROM chapters c LEFT JOIN jobs j ON j.chapter_id=c.id
        WHERE c.novel_id=? ORDER BY c.ordinal LIMIT 51 OFFSET ?`,novel.id,offset),
      db.first(`SELECT COUNT(*) AS chapters,COUNT(c.published_version) AS published,
        COALESCE(SUM(j.status='failed'),0) AS failed FROM chapters c LEFT JOIN jobs j ON j.chapter_id=c.id WHERE c.novel_id=?`,novel.id),
      db.first('SELECT id,ordinal FROM chapters WHERE novel_id=? AND published_version IS NULL ORDER BY ordinal LIMIT 1',novel.id),
      settings(db,env)
    ]);
    return {...base,novel,chapters,progress,next,fanqieStart,fanqie:isFanqie(novel.source_url),
      translationReady:Boolean(await translationConnection(db,env,config))};
  }
  if(section==='chapters'){
    const ch=await find(db,'chapters',chapter);
    const novel=await find(db,'novels',ch.novel_id);
    const versions=await db.all('SELECT id,title,model,checks,created FROM versions WHERE chapter_id=? ORDER BY created DESC LIMIT 100',ch.id);
    const versionId=s(url.searchParams.get('version'),120)||versions[0]?.id;
    const version=versionId?await db.first('SELECT * FROM versions WHERE id=? AND chapter_id=?',versionId,ch.id):null;
    return {...base,ch,novel,version,versions,fanqie:isFanqie(ch.source_url),
      job:await db.first('SELECT status,error FROM jobs WHERE chapter_id=?',ch.id),
      translationReady:Boolean(await translationConnection(db,env,await settings(db,env)))};
  }
  if(section==='jobs'){
    const status=s(url.searchParams.get('status'),20);
    return {...base,status, jobs:await db.all(`SELECT j.*,n.title as novel_title,c.ordinal FROM jobs j JOIN novels n ON n.id=j.novel_id
      LEFT JOIN chapters c ON c.id=j.chapter_id WHERE (?='' OR j.status=?) ORDER BY j.updated DESC LIMIT 51 OFFSET ?`,status,status,offset)};
  }
  if(section==='glossary'){
    const novel=selected?await find(db,'novels',selected):null;
    return {...base, novel,novels:await db.all('SELECT id,title FROM novels ORDER BY title LIMIT 1000'),
      terms:novel?await db.all('SELECT * FROM glossary WHERE novel_id=? ORDER BY locked DESC,original LIMIT 51 OFFSET ?',novel.id,offset):[]};
  }
  if(section==='settings'){
    const config=await settings(db,env);
    const choices=providers(env);
    const options=await Promise.all(Object.keys(choices).map(async name=>({
      name,available:Boolean(await translationConnection(db,env,{provider:name,model:name===config.provider?config.model:''}))
    })));
    return {...base,config,managed:env.RUNTIME==='worker',
      translationReady:options.find(option=>option.name===config.provider)?.available,
      providers:options,gemini:{available:options.find(option=>option.name===geminiProvider).available,
        active:config.provider===geminiProvider,storage:geminiKeyStorage(env),
        environment:Boolean(env.GEMINI_API_KEY?.trim()),model:(config.provider===geminiProvider&&config.model)||choices[geminiProvider].model}};
  }
  if(section==='people'){
    return {...base, users:await db.all('SELECT id,email,name,role,disabled,created FROM users ORDER BY created DESC LIMIT 51 OFFSET ?',offset)};
  }
  if(section==='moderation'){
    const reports=await db.all('SELECT r.*,n.title AS novel FROM reports r LEFT JOIN novels n ON n.id=r.novel_id ORDER BY r.created DESC LIMIT 51 OFFSET ?',offset);
    const moderation=await db.all(`SELECT 'review' AS kind,r.id,r.body,r.hidden,r.created,u.name FROM reviews r JOIN users u ON u.id=r.user_id
      UNION ALL SELECT 'comment',c.id,c.body,c.hidden,c.created,u.name FROM comments c JOIN users u ON u.id=c.user_id
      ORDER BY 5 DESC LIMIT 51 OFFSET ?`,offset);
    return {...base,reports,moderation};
  }
  if(section==='activity'){
    return {...base, events:await db.all('SELECT * FROM events ORDER BY created DESC LIMIT 51 OFFSET ?',offset), backup:Boolean(env.backup),
      usage:await db.all(`SELECT model,state,COUNT(*) calls,SUM(input_tokens) input,SUM(output_tokens) output,SUM(cost_micro) micro
        FROM usage WHERE created>=? GROUP BY model,state ORDER BY micro DESC`,Date.parse(new Date().toISOString().slice(0,7)+'-01'))};
  }
  if(section!=='overview')throw new AppError('Admin page not found.',404);
  const snapshot=await db.first(`SELECT (SELECT COUNT(*) FROM novels WHERE hidden=0) novels,
    (SELECT COUNT(*) FROM chapters WHERE published_version IS NOT NULL) chapters,
    (SELECT COUNT(*) FROM jobs WHERE status IN ('queued','running')) jobs,
    (SELECT COUNT(*) FROM jobs WHERE status='failed') failed,
    (SELECT COUNT(*) FROM chapters WHERE state='review') review,
    (SELECT COUNT(*) FROM reports WHERE status='open') reports,
    (SELECT COUNT(*) FROM users) users,
    (SELECT COALESCE(SUM(views),0) FROM chapters) views,
    (SELECT COALESCE(SUM(cost_micro),0) FROM usage WHERE created>=?) micro`,
    Date.parse(new Date().toISOString().slice(0,7)+'-01'));
  return {...base, snapshot, events:await db.all('SELECT * FROM events ORDER BY created DESC LIMIT 8'),
    daily:await db.all('SELECT day,SUM(views) views FROM reading_metrics GROUP BY day ORDER BY day DESC LIMIT 7')};
}
