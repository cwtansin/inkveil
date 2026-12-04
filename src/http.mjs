import { AppError, clamp, day, equalSecret, json, languageName, now, parse, redirect, requireValue, s, shelves, truth, id, esc } from './core.mjs';
import { database, bookBySlug, browse, bookShape, headlines, readingRows, settings } from './db.mjs';
import { addUser, authenticate, checkOrigin, currentSitesOwner, currentUser, limit, logout, requireUser, session } from './auth.mjs';
import { adminData, adminMutation } from './admin.mjs';
import { adminView } from './admin-views.mjs';
import * as view from './views.mjs';
import { tick } from './jobs.mjs';
import { limitedText } from './sources.mjs';

const prefsBase={theme:'light',font:'serif',size:21,spacing:1.8,width:720};
const htmlHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'};
const html=(content,status=200)=>new Response(content,{status,headers:htmlHeaders});
const pick=(value,values,fallback)=>values.includes(value)?value:fallback;
const safeNext=value=>/^\/(?!\/)[^\\\r\n]*$/.test(value||'')?value:'/';
function harden(response,env,base){
  const h=new Headers(response.headers);
  const host=new URL(base).hostname;
  const chatgptPreview=(env.RUNTIME==='worker' && host.endsWith('.chatgpt.site')) ||
    host.endsWith('--preview.chatgpt.site');
  const frames=chatgptPreview?"'self' https://chatgpt.com":"'self'";
  h.set('X-Content-Type-Options','nosniff');
  h.set('Referrer-Policy','strict-origin-when-cross-origin');
  if(!chatgptPreview)h.set('X-Frame-Options','SAMEORIGIN');
  h.set('Permissions-Policy','geolocation=(), camera=(), microphone=()');
  h.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: http:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'; frame-ancestors "+frames);
  if(env.FORCE_HTTPS==='1')h.set('Strict-Transport-Security','max-age=31536000');
  return new Response(response.body,{status:response.status,headers:h});
}
async function prefs(db,user){
  return user?{...prefsBase,...parse((await db.first('SELECT data FROM preferences WHERE user_id=?',user.id))?.data,{})}:prefsBase;
}
function thePrefs(input){
  return {
    theme:pick(input.theme,['light','sepia','dark'],'light'),
    font:pick(input.font,['serif','sans','system'],'serif'),
    size:Math.round(clamp(input.size||21,16,32)),spacing:Math.round(clamp(input.spacing||1.8,1.3,2.4)*10)/10,
    width:Math.round(clamp(input.width||720,480,980)/20)*20
  };
}
async function body(request){
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new AppError('Use a JSON request body.',415);
  const a=parse(await limitedText(request,400000));
  if(!a || Array.isArray(a) || typeof a!=='object')throw new AppError('Invalid request body.');
  return a;
}
async function publicBook(db,slug,config){
  const book=await bookBySlug(db,slug);
  if(!book || (config.hideDemo&&book.demo) || !book.first_chapter) throw new AppError('This novel is unavailable.',404);
  return book;
}
async function publicChapter(db,chapterId,config){
  const record=await db.first(`SELECT c.id,c.novel_id FROM chapters c JOIN novels n ON c.novel_id=n.id
    WHERE c.id=? AND c.published_version IS NOT NULL AND n.hidden=0 AND (?=0 OR n.demo=0)`,s(chapterId,150),Number(config.hideDemo));
  if(!record)throw new AppError('This chapter is unavailable.',404);
  return record;
}
async function directory(db,book,limitValue,offset=0,query=''){
  if(!query)return db.all('SELECT id,ordinal,title,published FROM chapters WHERE novel_id=? AND published_version IS NOT NULL ORDER BY ordinal LIMIT ? OFFSET ?',
    book.id,limitValue,offset);
  if(/^\d+$/.test(query))return db.all('SELECT id,ordinal,title,published FROM chapters WHERE novel_id=? AND published_version IS NOT NULL AND (CAST(ordinal AS TEXT) LIKE ? OR title LIKE ?) ORDER BY ordinal LIMIT ?',
    book.id,query+'%','%'+query+'%',limitValue);
  return db.all('SELECT id,ordinal,title,published FROM chapters WHERE novel_id=? AND published_version IS NOT NULL AND title LIKE ? ORDER BY ordinal LIMIT ?',
    book.id,'%'+query+'%',limitValue);
}
async function genres(db,config){
  const rows=await db.all(`SELECT value,COUNT(*) total FROM novels n,json_each(n.genres) WHERE n.hidden=0
    AND (?=0 OR n.demo=0) AND EXISTS(SELECT 1 FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL)
    GROUP BY value ORDER BY total DESC,value LIMIT 50`,Number(config.hideDemo));
  return rows.map(row=>row.value);
}
function activityDays(rows){
  const counts=new Map(rows.map(row=>[row.day,row.total]));
  return Array.from({length:7},(_,index)=>{
    const date=new Date(now()-(6-index)*86400000);
    return {label:date.toLocaleDateString('en-GB',{weekday:'short',timeZone:'UTC'}),count:counts.get(date.toISOString().slice(0,10))||0};
  });
}
async function homeData(db,user,config){
  const [popular,trending,featured,newly,completed,latest,allGenres,progress,days]=await Promise.all([
    browse(db,{sort:'popular',limit:5},config),browse(db,{sort:'trending',limit:5},config),
    browse(db,{featured:true,sort:'featured',limit:1},config),browse(db,{sort:'newest',limit:5},config),
    browse(db,{status:'Completed',limit:5},config),headlines(db,5,0,config.hideDemo),
    genres(db,config),readingRows(db,user),
    user?db.all(`SELECT day,COUNT(*) total FROM user_reading_days WHERE user_id=?
      AND day>=? GROUP BY day`,user.id,day(now()-6*86400000)):[]
  ]);
  const visible=await filterReading(db,progress,config);
  const continued=[...new Map(visible.slice().reverse().map(r=>[r.slug,r])).values()].sort((a,b)=>b.updated-a.updated).slice(0,2);
  const favoriteGenre=parse(visible[0]?.genres,[])[0];
  const relevant=favoriteGenre?await browse(db,{genre:favoriteGenre,sort:'trending',limit:5},config):[];
  const personalized=relevant.find(n=>!visible.some(r=>r.slug===n.slug));
  return {featured:featured[0]||popular[0],popular,trending,newly,completed,latest,genres:allGenres,progress:continued,
    days:activityDays(days),pick:personalized||completed[0]||trending[1],personalized:Boolean(personalized),showDemo:!config.hideDemo&&popular.some(book=>book.demo),sections:config.homeSections||{}};
}
async function filterReading(db,rows,config){
  if(!config.hideDemo||!rows.length)return rows;
  const names=new Set((await db.all('SELECT slug FROM novels WHERE demo=1')).map(row=>row.slug));
  return rows.filter(row=>!names.has(row.slug));
}
async function personalData(db,ctx,config){
  const user=ctx.user, notifications=ctx.path==='/notifications';
  const page=Math.round(clamp(ctx.url.searchParams.get('page'),1,1000));
  let rows=[], books=[], filter='All', more=false;
  if(ctx.path==='/updates'){
    rows=await headlines(db,31,(page-1)*30,config.hideDemo);
    more=rows.length>30; rows=rows.slice(0,30);
  }else if(user){
    if(ctx.path==='/library'){
      filter=pick(ctx.url.searchParams.get('list'),['All','Favourites',...shelves],'All');
      books=(await db.all(`SELECT n.*, (SELECT COUNT(*) FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL) chapter_count
        FROM library l JOIN novels n ON n.id=l.novel_id WHERE l.user_id=? AND n.hidden=0 AND (?=0 OR n.demo=0)
        AND ((?='All' AND (l.status<>'' OR l.favorite=1)) OR (?='Favourites' AND l.favorite=1) OR l.status=?)
        AND EXISTS(SELECT 1 FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL)
        ORDER BY l.updated DESC LIMIT 200`,user.id,Number(config.hideDemo),filter,filter,filter)).map(bookShape);
    }else if(notifications){
      rows=await db.all(`SELECT c.ordinal,c.title,n.slug,n.title novel_title,n.cover,a.created published FROM notifications a
        JOIN chapters c ON c.id=a.chapter_id JOIN novels n ON n.id=c.novel_id WHERE a.user_id=? AND n.hidden=0
        AND c.published_version IS NOT NULL AND (?=0 OR n.demo=0) ORDER BY a.created DESC LIMIT 100`,user.id,Number(config.hideDemo));
    }else rows=await filterReading(db,await readingRows(db,user,ctx.path==='/bookmarks'?'bookmarks':'progress'),config);
  }else if(ctx.path==='/library') filter=pick(ctx.url.searchParams.get('list'),['All','Favourites',...shelves],'All');
  return {rows,books,filter,unread:ctx.unread,more,page};
}
async function readerData(db,book,ordinal,user,config){
  const chapter=await db.first(`SELECT c.*,v.blocks FROM chapters c JOIN versions v ON v.id=c.published_version
    WHERE c.novel_id=? AND c.ordinal=?`,book.id,ordinal);
  if(!chapter)throw new AppError('This chapter is unavailable.',404);
  const [prev,next,dir,pos,mark,preferences,comments]=await Promise.all([
    db.first('SELECT ordinal FROM chapters WHERE novel_id=? AND published_version IS NOT NULL AND ordinal<? ORDER BY ordinal DESC LIMIT 1',book.id,ordinal),
    db.first('SELECT ordinal FROM chapters WHERE novel_id=? AND published_version IS NOT NULL AND ordinal>? ORDER BY ordinal LIMIT 1',book.id,ordinal),
    directory(db,book,60),user?db.first('SELECT position FROM progress WHERE user_id=? AND chapter_id=?',user.id,chapter.id):null,
    user?db.first('SELECT position FROM bookmarks WHERE user_id=? AND chapter_id=?',user.id,chapter.id):null,prefs(db,user),
    config.comments?db.all(`SELECT c.body,c.created,u.name FROM comments c JOIN users u ON c.user_id=u.id
      WHERE c.chapter_id=? AND c.hidden=0 ORDER BY c.created DESC LIMIT 50`,chapter.id):[]
  ]);
  return {book,chapter,prev,next,directory:dir,blocks:parse(chapter.blocks,[]),position:pos?.position??0,
    bookmarked:Boolean(mark),prefs:preferences,comments,commentsEnabled:config.comments};
}
async function readingMetric(db,chapter){
  await db.batch([
    ['UPDATE chapters SET views=views+1 WHERE id=?',chapter.id],
    [`INSERT INTO reading_metrics VALUES (?,?,1) ON CONFLICT(day,chapter_id) DO UPDATE SET views=reading_metrics.views+1`,day(),chapter.id]
  ]);
}
async function novelData(db,book,ctx,config){
  const page=Math.round(clamp(ctx.url.searchParams.get('page'),1,10000));
  const [chapters,reviews,progress,saved,myReview,related]=await Promise.all([
    directory(db,book,51,(page-1)*50),
    db.all(`SELECT r.id,r.rating,r.body,r.created,u.name FROM reviews r JOIN users u ON u.id=r.user_id
      WHERE r.novel_id=? AND r.hidden=0 ORDER BY r.created DESC LIMIT 30`,book.id),
    ctx.user?db.first(`SELECT c.ordinal FROM progress p JOIN chapters c ON p.chapter_id=c.id
      WHERE p.user_id=? AND c.novel_id=? AND c.published_version IS NOT NULL ORDER BY p.updated DESC LIMIT 1`,ctx.user.id,book.id):null,
    ctx.user?db.first('SELECT * FROM library WHERE user_id=? AND novel_id=?',ctx.user.id,book.id):null,
    ctx.user?db.first('SELECT rating,body FROM reviews WHERE user_id=? AND novel_id=?',ctx.user.id,book.id):null,
    browse(db,{genre:book.genres[0],sort:'popular',limit:6},config)
  ]);
  return {book,chapters:chapters.slice(0,50),directoryMore:chapters.length>50,directoryPage:page,reviews,progress,saved,myReview,
    related:related.filter(item=>item.id!==book.id).slice(0,5)};
}
async function apiGet(db,ctx,config,path){
  if(path==='/api/search'){
    const q=s(ctx.url.searchParams.get('q'),150);
    const books=q.length>=2?await browse(db,{q,limit:7},config):[];
    return json({books:books.map(({title,author,slug})=>({title,author,slug}))});
  }
  if(path.startsWith('/api/chapters/')){
    const book=await publicBook(db,decodeURIComponent(path.slice(14)),config);
    return json({chapters:await directory(db,book,100,0,s(ctx.url.searchParams.get('q'),150))});
  }
  throw new AppError('API route not found.',404);
}
async function apiPost(db,env,ctx,request,config,path,secure){
  checkOrigin(request,env);
  const input=await body(request);
  const ip=ctx.remote;
  const user=ctx.user;
  if(path==='/api/login'||path==='/api/register'){
    await limit(db,'auth:'+ip,path.endsWith('register')?8:18,15);
    if(path.endsWith('register')&&env.OPEN_REGISTRATION==='0')throw new AppError('Registration is currently closed.',403);
    const account=path.endsWith('register')?await addUser(db,input):await authenticate(db,input);
    return new Response(JSON.stringify({ok:true}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store',
      'Set-Cookie':await session(db,request,account,secure)}});
  }
  if(path==='/api/logout'){
    return new Response('{"ok":true}',{headers:{'Content-Type':'application/json','Cache-Control':'no-store',
      'Set-Cookie':await logout(db,request,secure)}});
  }
  if(path==='/api/reports'){
    await limit(db,'reports:'+(user?.id||ip),8,30);
    const kind=pick(input.kind,['rights','translation'],'translation');
    const chapter=kind==='translation'?await publicChapter(db,input.chapter,config):null;
    const details=requireValue(s(input.details,2000),'Describe the issue or removal request.');
    const contact=s(input.contact,254);
    if(kind==='rights'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))throw new AppError('Enter a valid contact email.');
    await db.run('INSERT INTO reports VALUES (?,?,?,?,?,?,?,?,?)',id(),user?.id??null,chapter?.novel_id??null,chapter?.id??null,
      kind,details,contact,'open',now());
    return json({message:'Your report was sent.'});
  }
  if(path.startsWith('/api/admin/')){
    requireUser(user,true);
    await limit(db,'admin:'+user.id,120,1);
    return json(await adminMutation(path.slice(11),db,env,user,input));
  }
  requireUser(user);
  await limit(db,'user:'+user.id,140,1);
  if(path==='/api/profile'){
    const name=requireValue(s(input.name,80),'Enter a display name.');
    await db.run('UPDATE users SET name=? WHERE id=?',name,user.id);
  }else if(path==='/api/preferences'){
    await db.run(`INSERT INTO preferences VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data`,user.id,JSON.stringify(thePrefs(input)));
  }else if(path==='/api/progress'||path==='/api/bookmarks'){
    const chapter=await publicChapter(db,input.chapter,config);
    const table=path.endsWith('progress')?'progress':'bookmarks';
    if(table==='bookmarks'&&!truth(input.active))await db.run('DELETE FROM bookmarks WHERE user_id=? AND chapter_id=?',user.id,chapter.id);
    else{
      const writes=[[`INSERT INTO ${table} VALUES (?,?,?,?) ON CONFLICT(user_id,chapter_id) DO UPDATE SET position=excluded.position,updated=excluded.updated`,
        user.id,chapter.id,clamp(input.position,0,1),now()]];
      if(table==='progress')writes.push(['INSERT INTO user_reading_days VALUES (?,?,?) ON CONFLICT DO NOTHING',user.id,day(),chapter.id]);
      await db.batch(writes);
    }
  }else if(path==='/api/library'){
    const book=await publicBook(db,s(input.novel,120),config);
    const fields=[];
    if(Object.hasOwn(input,'status'))fields.push(['status',pick(input.status,['',...shelves],'')]);
    if(Object.hasOwn(input,'favorite'))fields.push(['favorite',Number(truth(input.favorite))]);
    if(Object.hasOwn(input,'following'))fields.push(['following',Number(truth(input.following))]);
    if(!fields.length)throw new AppError('Select a library action.');
    await db.run(`INSERT INTO library(user_id,novel_id,updated,${fields.map(f=>f[0]).join(',')})
      VALUES (?,?,?,${fields.map(()=>'?').join(',')}) ON CONFLICT(user_id,novel_id)
      DO UPDATE SET updated=excluded.updated,${fields.map(f=>f[0]+'=excluded.'+f[0]).join(',')}`,user.id,book.id,now(),...fields.map(f=>f[1]));
  }else if(path==='/api/notifications/read'){
    await db.run('UPDATE notifications SET seen=1 WHERE user_id=?',user.id);
  }else if(path==='/api/reviews'){
    await limit(db,'reviews:'+user.id,12,60);
    const book=await publicBook(db,s(input.novel,120),config);
    const rating=Number(input.rating);
    if(![1,2,3,4,5].includes(rating))throw new AppError('Choose a rating between 1 and 5.');
    await db.run(`INSERT INTO reviews(id,user_id,novel_id,rating,body,created) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id,novel_id) DO UPDATE SET rating=excluded.rating,body=excluded.body,created=excluded.created`,
      id(),user.id,book.id,rating,s(input.body,2000),now());
  }else if(path==='/api/comments'){
    if(!config.comments)throw new AppError('Comments are disabled.',403);
    await limit(db,'comments:'+user.id,20,60);
    const ch=await publicChapter(db,input.chapter,config);
    await db.run('INSERT INTO comments(id,user_id,chapter_id,body,created) VALUES (?,?,?,?,?)',id(),user.id,ch.id,
      requireValue(s(input.body,2000),'Write a comment first.'),now());
  }else throw new AppError('API route not found.',404);
  return json({ok:true});
}
async function sitemap(db,ctx){
  const section=Math.round(clamp(ctx.url.searchParams.get('part'),0,100000)), size=10000;
  const base=ctx.base;
  const head='<?xml version="1.0" encoding="UTF-8"?>';
  if(!section){
    const row=await db.first(`SELECT (SELECT COUNT(*) FROM novels n WHERE n.demo=0 AND n.hidden=0 AND EXISTS(
      SELECT 1 FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL)) +
      (SELECT COUNT(*) FROM chapters c JOIN novels n ON n.id=c.novel_id WHERE c.published_version IS NOT NULL AND n.demo=0 AND n.hidden=0) total`);
    if(row.total>size){
      const parts=Array.from({length:Math.ceil(row.total/size)},(_,i)=>'<sitemap><loc>'+esc(base+'/sitemap.xml?part='+(i+1))+'</loc></sitemap>').join('');
      return new Response(head+'<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+parts+'</sitemapindex>',{headers:{'Content-Type':'application/xml'}});
    }
  }
  const records=await db.all(`SELECT n.slug,0 ordinal,n.updated AS lastmod FROM novels n WHERE n.demo=0 AND n.hidden=0 AND EXISTS(
      SELECT 1 FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL)
    UNION ALL SELECT n.slug,c.ordinal,c.published FROM chapters c JOIN novels n ON n.id=c.novel_id
      WHERE c.published_version IS NOT NULL AND n.demo=0 AND n.hidden=0 ORDER BY slug,ordinal LIMIT ? OFFSET ?`,size,Math.max(0,section-1)*size);
  const urls=['/','/discover','/updates',...records.map(r=>'/novel/'+encodeURIComponent(r.slug)+(r.ordinal?'/chapter/'+r.ordinal:''))];
  return new Response(head+'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(p=>'<url><loc>'+esc(base+p)+'</loc></url>').join('')+'</urlset>',{headers:{'Content-Type':'application/xml'}});
}
async function route(db,env,ctx,request){
  const path=ctx.path, config=await settings(db,env);
  if(path==='/api/ops/tick'){
    if(request.method!=='POST'||!env.WORKER_SECRET||env.WORKER_SECRET.length<24 ||
      !equalSecret(request.headers.get('authorization'),'Bearer '+env.WORKER_SECRET))throw new AppError('Not found.',404);
    const jobs=await tick(db,env,{maxJobs:Math.round(clamp(ctx.url.searchParams.get('limit')||1,1,5))});
    return json({jobs});
  }
  if(path.startsWith('/api/')){
    if(request.method==='GET')return apiGet(db,ctx,config,path);
    if(request.method==='POST')return apiPost(db,env,ctx,request,config,path,ctx.base.startsWith('https:'));
    throw new AppError('Method not allowed.',405);
  }
  if(!['GET','HEAD'].includes(request.method))throw new AppError('Method not allowed.',405);
  const media=path.match(/^\/media\/([a-f0-9-]{36})\.webp$/);
  if(media){
    const asset=await db.first('SELECT base64 FROM cover_media WHERE id=?',media[1]);
    if(!asset)throw new AppError('Cover not found.',404);
    const raw=Uint8Array.from(atob(asset.base64),char=>char.charCodeAt(0));
    return new Response(raw,{headers:{'Content-Type':'image/webp','Cache-Control':'public, max-age=86400'}});
  }
  if(path==='/healthz')return json({ok:true,service:'Inkveil'});
  if(path==='/robots.txt')return new Response('User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: '+ctx.base+'/sitemap.xml\n',{headers:{'Content-Type':'text/plain; charset=utf-8'}});
  if(path==='/sitemap.xml')return sitemap(db,ctx);
  if(path==='/')return html(view.home(ctx,await homeData(db,ctx.user,config)));
  if(path==='/discover'){
    const p=ctx.url.searchParams, page=Math.round(clamp(p.get('page'),1,10000));
    const recent=Number(p.get('recent'))||0;
    const filters={q:s(p.get('q'),150),genre:s(p.get('genre'),100),language:s(p.get('language'),8),status:s(p.get('status'),30),
      rating:Number(p.get('rating'))||0,chapters:Number(p.get('chapters'))||0,sort:s(p.get('sort'),20)||'latest',
      recent,since:recent?now()-clamp(recent,1,365)*86400000:0};
    ctx.query=filters.q;
    const results=await browse(db,{...filters,limit:25,offset:(page-1)*24},config);
    return html(view.discover(ctx,{books:results.slice(0,24),filters,genres:await genres(db,config),page,more:results.length>24}));
  }
  const match=path.match(/^\/novel\/([^/]+)(?:\/chapter\/(\d+))?$/);
  if(match){
    const book=await publicBook(db,decodeURIComponent(match[1]),config);
    if(!match[2])return html(view.novel(ctx,await novelData(db,book,ctx,config)));
    const data=await readerData(db,book,Number(match[2]),ctx.user,config);
    if(request.method==='GET'){
      const metric=readingMetric(db,data.chapter).catch(error=>console.error('reading metric:',error.message));
      if(env.defer)env.defer(metric);else await metric;
    }
    return html(view.reader(ctx,data));
  }
  if(['/library','/history','/bookmarks','/updates','/notifications'].includes(path))return html(view.personal(ctx,await personalData(db,ctx,config)));
  if(['/profile','/settings','/login','/register'].includes(path)){
    const next=safeNext(ctx.url.searchParams.get('next'));
    if(ctx.user&&['/login','/register'].includes(path))return redirect(next);
    return html(view.account(ctx,{next,prefs:await prefs(db,ctx.user)}));
  }
  if(path==='/rights')return html(view.rights(ctx));
  if(path==='/admin'||path.startsWith('/admin/')){
    if(!ctx.user)return redirect('/login?next='+encodeURIComponent(path+ctx.url.search));
    requireUser(ctx.user,true);
    return html(adminView(ctx,await adminData(db,env,ctx.url,path==='/admin'?'overview':path.slice(7))));
  }
  throw new AppError('The page you requested could not be found.',404);
}
export async function handle(request,env){
  const url=new URL(request.url);
  const path=url.pathname.replace(/\/$/,'')||'/';
  const base=env.PUBLIC_URL?new URL(env.PUBLIC_URL).origin:url.origin;
  const ctx={url,path,base,user:null,unread:0,remote:request.headers.get('cf-connecting-ip')||env.remoteAddress||'unknown'};
  try{
    const db=database(env.DB);
    ctx.user=await currentSitesOwner(db,request,env) ?? await currentUser(db,request);
    if(ctx.user&&!path.startsWith('/api/'))ctx.unread=(await db.first('SELECT COUNT(*) count FROM notifications WHERE user_id=? AND seen=0',ctx.user.id)).count;
    return harden(await route(db,env,ctx,request),env,base);
  }catch(error){
    if(!(error instanceof AppError)){console.error('request error:',error.message);error=new AppError('The service could not complete this request.',500);}
    return harden(path.startsWith('/api/')?json({error:error.message},error.status):html(view.errorPage(ctx,error),error.status),env,base);
  }
}
