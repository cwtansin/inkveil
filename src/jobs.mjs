import { AppError, now, id, parse, truth, clamp, s, slugify, digest } from './core.mjs';
import { settings, event } from './db.mjs';
import { catalogue, extractChapter, isFanqie } from './sources.mjs';
import { translate, translationConnection } from './translate.mjs';

const leaseMs=240000;
const activeLease=`EXISTS(SELECT 1 FROM jobs WHERE id=? AND lease_token=? AND status='running')`;
function importSteps(novelId, chapters, time) {
  const bundle=JSON.stringify(chapters.map(c=>[id(),c.ordinal,c.title,c.key,c.url]));
  return [
    [`INSERT INTO chapters(id,novel_id,ordinal,title,source_title,source_key,source_url)
      SELECT json_extract(value,'$[0]'),?,json_extract(value,'$[1]'),json_extract(value,'$[2]'),
      json_extract(value,'$[2]'),json_extract(value,'$[3]'),json_extract(value,'$[4]') FROM json_each(?)
      WHERE 1 ON CONFLICT DO NOTHING`,novelId,bundle],
    [`INSERT INTO jobs(id,novel_id,chapter_id,kind,status,ready,created,updated)
      SELECT 'translate:'||id,novel_id,id,'translate','queued',?,?,? FROM chapters
      WHERE novel_id=? AND state='queued' ON CONFLICT(chapter_id) DO NOTHING`,time,time,time,novelId]
  ];
}
export async function confirmImport(db,user,input) {
  const preview=await db.first(`SELECT p.*,s.rights FROM previews p JOIN sources s ON s.id=p.source_id
    WHERE p.id=? AND p.user_id=? AND p.expires>? AND s.enabled=1`,s(input.ticket,100),user.id,now());
  if(!preview) throw new AppError('Import preview expired or source is disabled. Create a new preview.',409);
  if(await db.first('SELECT id FROM novels WHERE source_url=?',preview.url)) throw new AppError('This novel is already in the catalogue.',409);
  const data=parse(preview.payload);
  const novelId=id(), time=now(), title=s(input.title,250)||data.title;
  const base=slugify(title)||'novel';
  const slug=await db.first('SELECT id FROM novels WHERE slug=?',base) ? base+'-'+novelId.slice(0,8) : base;
  const poll=Math.round(clamp(input.pollMinutes||60,5,10080));
  const autoUpdate=Number(truth(input.autoUpdate)), autoPublish=Number(truth(input.autoPublish));
  const novel=[`INSERT INTO novels(id,slug,source_id,source_url,title,original,aliases,author,summary,language,genres,tags,status,cover,
      rights,created,updated,next_check,poll_minutes,auto_update,auto_publish,sync_state)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    novelId,slug,preview.source_id,preview.url,title,data.original,JSON.stringify(data.aliases),data.author,data.summary,
      data.language,JSON.stringify(data.genres),JSON.stringify(data.tags),data.status,data.cover,preview.rights,
      time,time,time+poll*60000,poll,autoUpdate,autoPublish,data.issues.join(' ').slice(0,2000)];
  await db.batch([novel,...importSteps(novelId,data.chapters,time),['DELETE FROM previews WHERE id=?',preview.id]]);
  await event(db,'info','import',`Imported ${title} with ${data.chapters.length} chapters.`);
  return {id:novelId,slug,chapters:data.chapters.length};
}
export async function queueSync(db,novelId,time=now(),priority=0) {
  return db.run(`INSERT INTO jobs(id,novel_id,kind,status,priority,ready,created,updated)
    VALUES (?,?,'sync','queued',?,?,?,?)
    ON CONFLICT(novel_id) WHERE kind='sync' DO UPDATE SET status='queued',ready=excluded.ready,
    attempts=0,priority=excluded.priority,error=NULL,updated=excluded.updated
    WHERE jobs.status IN ('done','failed','cancelled')`,'sync:'+novelId,novelId,priority,time,time,time);
}
const fanqieChapterOne=title=>/^第\s*(?:1|一)\s*[章节節話话回]/u.test(title.normalize('NFKC').trim());
export async function repairFanqieDraftOrder(db,env,novel) {
  if(!isFanqie(novel.source_url)||!novel.sync_state?.includes('Some chapter numbers were assigned from directory order.'))return null;
  const first=await db.first('SELECT id,source_title FROM chapters WHERE novel_id=? AND ordinal=1',novel.id);
  if(!first||fanqieChapterOne(first.source_title))return null;
  const saved=await db.all('SELECT id,ordinal,source_title,source_url FROM chapters WHERE novel_id=? ORDER BY ordinal',novel.id);
  const starts=saved.filter(ch=>fanqieChapterOne(ch.source_title));
  if(starts.length!==1)return null;
  const chapterOne=starts[0];
  const untouched=`NOT EXISTS(SELECT 1 FROM chapters sc LEFT JOIN versions v ON v.chapter_id=sc.id
    WHERE sc.novel_id=? AND (sc.source_text IS NOT NULL OR sc.published_version IS NOT NULL OR v.id IS NOT NULL))
    AND NOT EXISTS(SELECT 1 FROM jobs WHERE novel_id=? AND status='running')`;
  if(!await db.first('SELECT 1 WHERE '+untouched,novel.id,novel.id))return chapterOne;
  const source=await db.first("SELECT * FROM sources WHERE id=? AND enabled=1 AND adapter='auto'",novel.source_id);
  if(!source)return chapterOne;
  let data;
  try{data=await catalogue(env,source,novel.source_url);}
  catch(error){if(error instanceof AppError)return chapterOne;throw error;}
  const byUrl=new Map(saved.map(ch=>[ch.source_url,ch]));
  const ordered=data.chapters.slice(0,saved.length);
  if(ordered[0].url!==chapterOne.source_url||ordered.length!==saved.length||ordered.some(ch=>!byUrl.has(ch.url)))return chapterOne;
  const order=JSON.stringify(ordered.map(ch=>[byUrl.get(ch.url).id,ch.ordinal]));
  // Chapter entry points cap ordinals at ten million. Shift out of that range before assigning final positions.
  const offset=10000000;
  const [shifted]=await db.batch([
    [`UPDATE chapters SET ordinal=ordinal+? WHERE novel_id=? AND ${untouched}
      AND (SELECT COUNT(*) FROM chapters WHERE novel_id=?)=?
      AND EXISTS(SELECT 1 FROM chapters WHERE id=? AND ordinal=1)`,
      offset,novel.id,novel.id,novel.id,novel.id,saved.length,first.id],
    [`UPDATE chapters AS c SET ordinal=CAST(json_extract(entry.value,'$[1]') AS INTEGER)
      FROM json_each(?) AS entry WHERE c.id=json_extract(entry.value,'$[0]') AND c.novel_id=? AND c.ordinal>?`,
      order,novel.id,offset]
  ]);
  return shifted.meta.changes?null:chapterOne;
}
async function claim(db,chapterId,translationAvailable) {
  const time=now(), token=id();
  return db.first(`UPDATE jobs SET status='running',attempts=attempts+1,lease_token=?,lease_until=?,updated=? WHERE id=(
    SELECT j.id FROM jobs j JOIN novels n ON n.id=j.novel_id JOIN sources s ON s.id=n.source_id
    LEFT JOIN chapters c ON c.id=j.chapter_id
    WHERE n.hidden=0 AND s.enabled=1 AND j.status='queued' AND j.ready<=?
    AND (? IS NULL OR j.chapter_id=?)
    AND (?=1 OR j.kind='sync' OR COALESCE(json_extract(c.source_text,'$.language'),n.language) IN ('en','und'))
    AND NOT EXISTS(SELECT 1 FROM jobs active WHERE active.novel_id=j.novel_id AND active.status='running')
    ORDER BY j.priority DESC,j.kind DESC,CASE WHEN j.kind='translate' THEN c.ordinal ELSE 0 END,j.created LIMIT 1)
    RETURNING *`,token,time+leaseMs,time,time,chapterId,chapterId,Number(translationAvailable));
}
async function sync(db,env,job,novel,source) {
  const time=now(), data=await catalogue(env,source,novel.source_url);
  const stillRunning=await db.first('SELECT id FROM jobs WHERE id=? AND lease_token=? AND status=\'running\'',job.id,job.lease_token);
  if(!stillRunning) return;
  const previous=await db.all('SELECT ordinal,source_key,source_url FROM chapters WHERE novel_id=?',novel.id);
  const byKey=new Map(previous.map(c=>[c.source_key,c]));
  const byOrdinal=new Map(previous.map(c=>[c.ordinal,c]));
  const seen=new Set(data.chapters.map(c=>c.key));
  const issues=[...data.issues];
  for(const chapter of data.chapters) {
    const match=byKey.get(chapter.key) || byOrdinal.get(chapter.ordinal);
    if(match && (match.ordinal!==chapter.ordinal || match.source_key!==chapter.key || match.source_url!==chapter.url)) {
      issues.push('Source identity changed at chapter '+chapter.ordinal+'.');
    }
  }
  for(const chapter of previous) if(!seen.has(chapter.source_key)) issues.push('Source listing no longer includes chapter '+chapter.ordinal+'.');
  const next=data.chapters.filter(c=>!byKey.has(c.key)&&!byOrdinal.has(c.ordinal));
  await db.batch([
    ...importSteps(novel.id,next,time),
    [`UPDATE novels SET status=?,sync_state=?,next_check=? WHERE id=?`,data.status,issues.slice(0,30).join(' ').slice(0,2000),
      time+novel.poll_minutes*60000,novel.id],
    ['UPDATE sources SET checked=?,health=? WHERE id=?',time,'OK',source.id]
  ]);
  if(next.length || issues.length) await event(db,issues.length?'warning':'info','discovery',
    novel.title+': '+next.length+' new chapter(s). '+issues.slice(0,4).join(' '));
}
export async function publish(db,chapterId,versionId,job=null) {
  const time=now();
  const guard=job ? ' AND '+activeLease : '';
  const params=job ? [job.id,job.lease_token] : [];
  await db.batch([
    [`UPDATE chapters SET state='published',published_version=?,title=(SELECT title FROM versions WHERE id=?),
      published=COALESCE(published,?),publish_after=NULL WHERE id=? AND EXISTS(
      SELECT 1 FROM versions v JOIN novels n ON n.id=chapters.novel_id
      LEFT JOIN sources s ON s.id=n.source_id WHERE v.id=? AND v.chapter_id=chapters.id AND n.hidden=0
      AND (n.source_id IS NULL OR s.enabled=1))`+guard,versionId,versionId,time,chapterId,versionId,...params],
    [`UPDATE novels SET updated=? WHERE id=(SELECT novel_id FROM chapters WHERE id=? AND published_version=?)`+guard,time,chapterId,versionId,...params],
    [`INSERT INTO notifications(user_id,chapter_id,created)
      SELECT l.user_id,c.id,? FROM chapters c JOIN library l ON l.novel_id=c.novel_id
      WHERE l.following=1 AND c.id=? AND c.published_version=? AND c.published=?`+guard+' ON CONFLICT DO NOTHING',
    time,chapterId,versionId,time,...params]
  ]);
  const row=await db.first('SELECT published_version FROM chapters WHERE id=?',chapterId);
  if(row?.published_version!==versionId) throw new AppError('This version could not be published. Check the source and chapter state.',409);
}
async function translateJob(db,env,job,novel,source,config) {
  const chapter=await db.first('SELECT * FROM chapters WHERE id=?',job.chapter_id);
  if(!chapter) throw new AppError('Chapter no longer exists.',404);
  const keepLease=async()=>{
    const time=now();
    const res=await db.run(`UPDATE jobs SET lease_until=?,updated=? WHERE id=? AND lease_token=? AND status='running'`,time+leaseMs,time,job.id,job.lease_token);
    if(!res.meta.changes) throw new AppError('The job is no longer active.',409);
  };
  const saved=parse(chapter.source_text);
  const original=saved?.manual?saved:await extractChapter(env,source,chapter,novel);
  const hash=await digest(JSON.stringify(original));
  const existing=await db.first('SELECT id,checks FROM versions WHERE chapter_id=? AND source_digest=? ORDER BY created DESC LIMIT 1',chapter.id,hash);
  let version, warnings;
  if (existing && !job.force) {
    version=existing.id;
    warnings=parse(existing.checks,{warnings:[]}).warnings;
  }else{
    const result=await translate(db,env,job,novel,original,config,keepLease);
    await keepLease();
    version=id(); warnings=result.checks.warnings;
    const time=now();
    await db.batch([
      [`INSERT INTO versions(id,chapter_id,title,blocks,model,checks,source_digest,created)
        SELECT ?,?,?,?,?,?,?,? WHERE `+activeLease,version,chapter.id,result.title,JSON.stringify(result.blocks),
        result.model,JSON.stringify(result.checks),hash,time,job.id,job.lease_token],
      [`UPDATE chapters SET source_digest=?,source_text=?,state='review' WHERE id=? AND `+activeLease,
        hash,JSON.stringify(original),chapter.id,job.id,job.lease_token],
      [`UPDATE novels SET language=CASE WHEN language='und' THEN ? ELSE language END,memory=? WHERE id=? AND `+activeLease,
        original.language,result.memory,novel.id,job.id,job.lease_token],
      [`INSERT INTO glossary(novel_id,original,english,kind,notes,updated)
        SELECT ?,json_extract(value,'$.original'),json_extract(value,'$.english'),
        json_extract(value,'$.kind'),json_extract(value,'$.notes'),? FROM json_each(?) WHERE `+activeLease+
        ' ON CONFLICT(novel_id,original) DO NOTHING',novel.id,time,JSON.stringify(result.terms),job.id,job.lease_token]
    ]);
  }
  if(novel.auto_publish && !chapter.published_version && !warnings?.length && !chapter.publish_after) {
    await publish(db,chapter.id,version,job);
  }
}
export async function tick(db,env,{maxJobs=1,maintenance=true,chapterId=null}={}) {
  const time=now();
  const config=await settings(db,env);
  const translationAvailable=Boolean(await translationConnection(db,env,config));
  if(maintenance) {
    await db.batch([
      [`UPDATE jobs SET status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'queued' END,
        error='Worker lease expired.',lease_token=NULL,lease_until=NULL,updated=? WHERE status='running' AND lease_until<?`,time,time],
      ['DELETE FROM sessions WHERE expires<?',time],
      ['DELETE FROM rate_limits WHERE expires<?',time],
      ['DELETE FROM previews WHERE expires<?',time]
    ]);
    if(config.discovery){
      const sources=await db.all(`SELECT n.id FROM novels n JOIN sources s ON n.source_id=s.id
        WHERE n.auto_update=1 AND n.hidden=0 AND s.enabled=1 AND n.next_check<=?
        ORDER BY n.next_check LIMIT 30`,time);
      for(const novel of sources) await queueSync(db,novel.id,time);
    }
    const scheduled=await db.all(`SELECT c.id,(SELECT v.id FROM versions v WHERE v.chapter_id=c.id ORDER BY v.created DESC LIMIT 1) version
      FROM chapters c JOIN novels n ON n.id=c.novel_id LEFT JOIN sources s ON s.id=n.source_id
      WHERE c.publish_after<=? AND c.state='scheduled' AND n.hidden=0 AND (n.source_id IS NULL OR s.enabled=1) LIMIT 30`,time);
    for(const chapter of scheduled) if(chapter.version) await publish(db,chapter.id,chapter.version);
  }
  let processed=0;
  while(processed<maxJobs) {
    const job=await claim(db,chapterId,translationAvailable);
    if(!job) break;
    processed++;
    const novel=await db.first('SELECT * FROM novels WHERE id=?',job.novel_id);
    const source=novel?.source_id ? await db.first('SELECT * FROM sources WHERE id=? AND enabled=1',novel.source_id) : null;
    try {
      if(!novel || !source) throw new AppError('Source is disabled or unavailable.',409);
      if(job.kind==='sync') await sync(db,env,job,novel,source);
      else await translateJob(db,env,job,novel,source,config);
      await db.run(`UPDATE jobs SET status='done',error=NULL,force=0,lease_until=NULL,lease_token=NULL,updated=? WHERE id=? AND lease_token=?`,now(),job.id,job.lease_token);
    }catch(error){
      const message=error instanceof AppError ? error.message : 'A worker operation failed. Check server logs.';
      if(!(error instanceof AppError)) console.error('worker error',error.message);
      const retry=error.retryable && job.attempts<4;
      const changed=await db.run(`UPDATE jobs SET status=?,error=?,ready=?,lease_token=NULL,lease_until=NULL,updated=?
        WHERE id=? AND lease_token=?`,retry?'queued':'failed',message,now()+Math.min(3600,15*2**job.attempts)*1000,now(),job.id,job.lease_token);
      if(changed.meta.changes){
        if(job.kind==='sync') await db.batch([
          ['UPDATE sources SET checked=?,health=? WHERE id=?',now(),message,source?.id??''],
          ['UPDATE novels SET next_check=?,sync_state=? WHERE id=?',now()+novel.poll_minutes*60000,message,novel.id]
        ]);
        await event(db,retry?'warning':'error',job.kind,(novel?.title||'Novel')+': '+message);
      }
    }
  }
  return processed;
}
