import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { start } from '../src/node.mjs';
import { repairFanqieDraftOrder, tick } from '../src/jobs.mjs';
import { checkTranslation } from '../src/translate.mjs';
import { catalogue, extractChapter, language } from '../src/sources.mjs';
import { htmlChapter } from '../src/auto-source.mjs';
import { database } from '../src/db.mjs';
import { sqlite } from '../src/sqlite.mjs';
import { geminiKeyRecord, geminiModel } from '../src/gemini.mjs';

const origin=t=>new Promise(resolve=>{
  const server=createServer(t);
  server.listen(0,'127.0.0.1',()=>resolve({server,url:'http://127.0.0.1:'+server.address().port}));
});
const account={name:'Test Reader',email:'reader@example.test',password:'a-strong-test-password'};
const admin={email:'admin@example.test',password:'another-strong-test-password'};
function client(url){
  let cookie='';
  return async(path,data)=>{
    const options={headers:cookie?{cookie}:{}};
    if(data!==undefined){
      options.method='POST';
      options.headers['content-type']='application/json';
      options.body=JSON.stringify(data);
    }
    const response=await fetch(url+path,options);
    const set=response.headers.get('set-cookie');
    if(set)cookie=set.split(';')[0];
    const type=response.headers.get('content-type')??'';
    return {status:response.status,data:type.includes('application/json')?await response.json():await response.text()};
  };
}
function ok(result,status=200){
  assert.equal(result.status,status,JSON.stringify(result.data).slice(0,400));
  return result.data;
}
test('imports authorised HTML, publishes chapters, discovers releases and syncs a reader account',async t=>{
  let count=1;
  const fixture=await origin((req,res)=>{
    res.setHeader('content-type','text/html');
    if(req.url==='/book'){
      const chapters=Array.from({length:count},(_,i)=>`<a data-chapter="${i+1}" href="/chapters/${i+1}">Chapter ${i+1}</a>`);
      return res.end('<html lang="en"><h1>The Lantern Archive</h1><p class="author">A. Bell</p><section class="summary">The town kept its memories in lanterns.</section><span class="genre">Fantasy</span><nav>'+chapters.join('')+'</nav></html>');
    }
    if(req.url?.startsWith('/chapters/')){
      return res.end('<html lang="en"><h1>A Light in Fog</h1><main><p>The lantern in the rain was older than the house around it.</p><hr><blockquote><p>“You kept the watch,” she said.</p></blockquote><p>They found the letter behind the <em>clock</em> in the hallway.</p><script>doNotRender()</script></main></html>');
    }
    res.writeHead(404);res.end();
  });
  t.after(()=>fixture.server.close());
  const app=await start({port:0,host:'127.0.0.1',RUNTIME:'test',DATABASE_PATH:':memory:',DEMO_DATA:'0',
    TEST_SOURCE_ORIGINS:fixture.url,WORKER_ENABLED:'0',ADMIN_EMAIL:admin.email,ADMIN_PASSWORD:admin.password});
  t.after(()=>app.close());
  const editor=client(app.url), reader=client(app.url), otherDevice=client(app.url);
  ok(await reader('/api/register',account));
  ok(await reader('/api/admin/source',{}),403);
  ok(await editor('/api/login',admin));
  const cover=await readFile(new URL('../public/assets/jade.webp',import.meta.url));
  const uploaded=ok(await editor('/api/admin/cover',{base64:cover.toString('base64')}));
  const image=await fetch(app.url+uploaded.url);
  assert.equal(image.headers.get('content-type'),'image/webp');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()),cover);
  ok(await editor('/api/admin/source',{origin:fixture.url,name:'Authorised integration fixture',
    adapter:'html',rights:'Original test fiction licensed by its author for this integration run.',enabled:true,
    config:{title:'h1',author:'.author',summary:'.summary',genres:'.genre',chapters:'nav a',content:'main',chapterTitle:'h1'}}));
  ok(await editor('/api/admin/import/preview',{url:'http://127.0.0.2/unknown'}),403);
  const preview=ok(await editor('/api/admin/import/preview',{url:fixture.url+'/book'}));
  assert.equal(preview.title,'The Lantern Archive');
  assert.equal(preview.chapters.length,1);
  const imported=ok(await editor('/api/admin/import/confirm',{ticket:preview.ticket,autoUpdate:true,autoPublish:true,pollMinutes:5}));
  ok(await editor('/api/admin/import/preview',{url:fixture.url+'/book'}),409);
  assert.equal(await tick(app.db,app.env),1);
  const url='/novel/'+imported.slug;
  const content=ok(await reader(url+'/chapter/1'));
  assert.match(content,/<em>clock<\/em>/);
  assert.match(content,/<blockquote>“You kept the watch,” she said.<\/blockquote>/);
  assert.doesNotMatch(content,/doNotRender/);
  const first=await app.db.first('SELECT id FROM chapters WHERE novel_id=? AND ordinal=1',imported.id);
  ok(await reader('/api/library',{novel:imported.slug,following:true,status:'Reading',favorite:true}));
  ok(await reader('/api/progress',{chapter:first.id,position:.62}));
  ok(await reader('/api/bookmarks',{chapter:first.id,active:true,position:.62}));
  ok(await reader('/api/preferences',{theme:'sepia',font:'sans',size:25,spacing:1.9,width:720}));
  ok(await reader('/api/reviews',{novel:imported.slug,rating:5,body:'An excellent opening.'}));
  ok(await reader('/api/comments',{chapter:first.id,body:'I liked the setting.'}));
  ok(await reader('/api/reports',{kind:'translation',chapter:first.id,details:'Review our paragraph spacing.'}));
  ok(await otherDevice('/api/login',account));
  assert.match(ok(await otherDevice(url+'/chapter/1')),/data-position="0.62"/);
  assert.match(ok(await otherDevice('/bookmarks')),/The Lantern Archive/);
  assert.match(ok(await otherDevice('/library?list=Favourites')),/The Lantern Archive/);
  assert.match(ok(await otherDevice(url)),/An excellent opening/);
  count=2;
  await app.db.run('UPDATE novels SET next_check=0 WHERE id=?',imported.id);
  assert.equal(await tick(app.db,app.env),1);
  assert.equal(await tick(app.db,app.env),1);
  assert.match(ok(await otherDevice(url+'/chapter/2')),/A Light in Fog/);
  assert.match(ok(await otherDevice('/notifications')),/Ch\. 2/);
  ok(await reader('/api/notifications/read',{}));
  assert.equal((await app.db.first('SELECT COUNT(*) count FROM chapters WHERE novel_id=?',imported.id)).count,2);
  assert.match(ok(await editor('/admin/catalogue?novel='+imported.id)),/A Light in Fog/);
  assert.match(ok(await editor('/admin/chapters?chapter='+first.id)),/Version history/);
  assert.match(ok(await editor('/admin/moderation')),/Review our paragraph spacing/);
  assert.match(ok(await reader('/sitemap.xml')),/the-lantern-archive\/chapter\/2/);
  const csrf=await fetch(app.url+'/api/register',{method:'POST',headers:{origin:'https://example.org','content-type':'application/json'},body:JSON.stringify(account)});
  assert.equal(csrf.status,403);
});
test('detects unconfigured HTML and JSON sources and follows a public chapter directory',async t=>{
  const fixture=await origin((req,res)=>{
    res.setHeader('content-type','text/html; charset=utf-8');
    if(req.url==='/start'){
      res.writeHead(302,{location:'/books/fog'});
      return res.end();
    }
    if(req.url==='/books/fog')return res.end(`<html lang="en"><head>
      <meta property="og:title" content="The Summer Fog"><meta name="description" content="A lighthouse keeper meets the summer fog.">
      <script type="application/ld+json">{"@type":"Book","name":"The Summer Fog","author":{"name":"Rowan Test"},"genre":"Fantasy"}</script>
      </head><body><a href="/books/fog/chapters">All chapters</a></body></html>`);
    if(req.url==='/books/fog/chapters')return res.end(`<main lang="en"><section class="chapter-list">
      <a href="/books/fog/read/2">Chapter 2. The bell</a></section>
      <nav class="pagination"><a href="?page=2" rel="next">Next page</a></nav></main>`);
    if(req.url==='/books/fog/chapters?page=2')return res.end(`<main><ul class="chapter-list">
      <li><a href="/books/fog/read/1">Chapter 1: Morning</a></li></ul></main>`);
    if(req.url?.startsWith('/books/fog/read/'))return res.end(`<html lang="en"><main><h1>The Lighthouse</h1>
      <article><div itemprop="articleBody"><p>The lighthouse keeper heard a <strong>silver bell</strong> ring in the fog.</p>
      <nav><p>Unrelated navigation and advertisements are visible here.</p></nav><p>The stairs were wet from the cold sea air.</p></div></article></main></html>`);
    if(req.url==='/manifest'||req.url==='/manifest/one'){
      res.setHeader('content-type','application/json');
      return res.end(JSON.stringify(req.url==='/manifest'
        ? {title:'The JSON Book',language:'en',chapters:[{ordinal:1,title:'Arrival',url:'/manifest/one'}]}
        : {title:'Arrival',language:'en',content:'A ferry slid across the bay and disappeared into the morning fog.'}));
    }
    if(req.url==='/outside'){
      res.writeHead(302,{location:'http://127.0.0.2/private'});
      return res.end();
    }
    res.writeHead(401);
    res.end();
  });
  t.after(()=>fixture.server.close());
  const app=await start({port:0,host:'127.0.0.1',RUNTIME:'test',DATABASE_PATH:':memory:',DEMO_DATA:'0',
    TEST_SOURCE_ORIGINS:fixture.url,WORKER_ENABLED:'0',ADMIN_EMAIL:admin.email,ADMIN_PASSWORD:admin.password});
  t.after(()=>app.close());
  const editor=client(app.url);
  ok(await editor('/api/login',admin));
  assert.equal((await app.db.first('SELECT COUNT(*) AS count FROM sources')).count,0);
  ok(await editor('/api/admin/import/preview',{url:fixture.url+'/outside'}),403);
  assert.match(ok(await editor('/api/admin/import/preview',{url:fixture.url+'/login-required'}),502).error,/refused access.*401/);
  const preview=ok(await editor('/api/admin/import/preview',{url:fixture.url+'/start'}));
  assert.equal(preview.title,'The Summer Fog');
  assert.equal(preview.author,'Rowan Test');
  assert.equal(preview.rights,'');
  assert.deepEqual(preview.chapters.map(chapter=>chapter.ordinal),[1,2]);
  const book=ok(await editor('/api/admin/import/confirm',{ticket:preview.ticket,autoPublish:true}));
  assert.equal((await app.db.first('SELECT adapter FROM sources')).adapter,'auto');
  assert.equal((await app.db.first('SELECT source_url FROM novels WHERE id=?',book.id)).source_url,fixture.url+'/books/fog');
  ok(await editor('/api/admin/import/preview',{url:fixture.url+'/start'}),409);
  assert.equal(await tick(app.db,app.env,{maxJobs:2}),2);
  const chapter=ok(await editor('/novel/'+book.slug+'/chapter/1'));
  assert.match(chapter,/<strong>silver bell<\/strong>/);
  assert.doesNotMatch(chapter,/Unrelated navigation/);
  const json=ok(await editor('/api/admin/import/preview',{url:fixture.url+'/manifest'}));
  const jsonBook=ok(await editor('/api/admin/import/confirm',{ticket:json.ticket,autoPublish:true}));
  await tick(app.db,app.env);
  assert.match(ok(await editor('/novel/'+jsonBook.slug+'/chapter/1')),/A ferry slid/);
});
test('structural checks find omitted text, formatting changes and established terminology omissions',()=>{
  const source=[{id:1,kind:'p',text:'Una frase con ⟪i⟫Mara⟪/i⟫.'},{id:2,kind:'break',text:''}];
  assert.deepEqual(checkTranslation(source,[{id:1,text:'An opening with Mara.'}]).errors,['Block count mismatch.']);
  const checked=checkTranslation(source,[{id:1,text:'An opening with Maia.'},{id:2,text:''}],{glossary:[{original:'Mara',english:'Mara'}]});
  assert.match(checked.errors.join(' '),/Formatting markers changed/);
  assert.match(checked.warnings.join(' '),/Glossary term missing/);
  assert.equal(language('雨がやむまで、彼は橋の下で待った。'),'ja');
  assert.equal(language('문을 열자 작은 새 한 마리가 날아왔다.'),'ko');
  assert.equal(language('山把钟还给了村子，村长站在桥上没有说话。'),'zh');
});
test('resumes a saved non-English novel and publishes an English chapter pasted by an editor',async t=>{
  let chapterRequests=0;
  const fixture=await origin((req,res)=>{
    res.setHeader('content-type','text/html; charset=utf-8');
    if(req.url==='/novel')return res.end('<html lang="zh"><h1>雾中的钟声</h1><div class="chapter-list"><a href="/reader/1">第1章 清晨</a></div></html>');
    if(req.url==='/reader/1'){
      chapterRequests++;
      return res.end('<html lang="zh"><h1>清晨</h1><div class="muye-reader-content"><p>雾中\uE000\uE001\uE002\uE003\uE004钟声穿过整条长街，家家户户都推开了窗。</p></div></html>');
    }
    res.writeHead(404);
    res.end();
  });
  t.after(()=>fixture.server.close());
  const app=await start({port:0,host:'127.0.0.1',RUNTIME:'test',DATABASE_PATH:':memory:',DEMO_DATA:'0',WORKER_ENABLED:'0',
    TEST_SOURCE_ORIGINS:fixture.url,ADMIN_EMAIL:admin.email,ADMIN_PASSWORD:admin.password,
    TRANSLATION_API_URL:'',TRANSLATION_MODEL:''});
  t.after(()=>app.close());
  const editor=client(app.url);
  ok(await editor('/api/login',admin));
  const preview=ok(await editor('/api/admin/import/preview',{url:fixture.url+'/novel'}));
  const imported=ok(await editor('/api/admin/import/confirm',{ticket:preview.ticket}));
  assert.match(imported.redirect,new RegExp(imported.id));
  const existing=ok(await editor('/api/admin/import/preview',{url:fixture.url+'/novel',openExisting:true}));
  assert.equal(existing.redirect,imported.redirect);
  assert.match(ok(await editor('/admin/import')),/Saved novels.*雾中的钟声/s);
  assert.equal(await tick(app.db,app.env),0);
  assert.equal(chapterRequests,0,'A Chinese chapter waits for a connected translation provider.');
  const chapter=await app.db.first('SELECT * FROM chapters WHERE novel_id=?',imported.id);
  const source=await app.db.first('SELECT * FROM sources WHERE origin=?',fixture.url);
  const chapterPage='/admin/chapters?chapter='+chapter.id;
  assert.match(ok(await editor(chapterPage)),/Add chapter text/);
  const unavailable=ok(await editor('/api/admin/chapter/translate',{chapter:chapter.id}),409);
  assert.match(unavailable.error,/Connect a translation provider/);
  await assert.rejects(extractChapter(app.env,source,chapter,{language:'zh'}),/encoded font/);
  assert.equal(htmlChapter('<div class="muye-to-vip"></div><p>A paid preview.</p>',{fanqie:true}).accessRequired,true);
  ok(await editor('/api/admin/chapter/text',{
    chapter:chapter.id,textKind:'original',title:'清晨',text:'雾中的钟声穿过整条长街，家家户户都推开了窗。'
  }));
  const stored=JSON.parse((await app.db.first('SELECT source_text FROM chapters WHERE id=?',chapter.id)).source_text);
  assert.equal(stored.manual,true);
  assert.equal(stored.language,'zh');
  ok(await editor('/api/admin/chapter/text',{
    chapter:chapter.id,textKind:'english',title:'Dawn',text:'The bell rang through the fog along the street, and the neighbours opened their windows.'
  }));
  const draft=await app.db.first('SELECT id,model FROM versions WHERE chapter_id=?',chapter.id);
  assert.equal(draft.model,'Manual translation');
  assert.match(ok(await editor(chapterPage)),/Publish English chapter/);
  ok(await editor('/api/admin/chapter/publish',{chapter:chapter.id,version:draft.id}));
  assert.match(ok(await editor('/novel/'+imported.slug+'/chapter/1')),/The bell rang through the fog/);
  assert.equal((await app.db.first('SELECT status FROM jobs WHERE chapter_id=?',chapter.id)).status,'done');
});
test('uses the Fanqie directory order and repairs untouched saved chapter positions by URL',async t=>{
  const origin='https://fanqienovel.com';
  const url=origin+'/page/1000';
  const titles=['第1章 清晨','第2章 来信','第2章 回声','第3章 归来'];
  const links=titles.map((title,i)=>`<div class="chapter-item"><a href="/reader/${1001+i}">${title}</a></div>`).join('');
  const html=`<html lang="zh"><h1>雾中的钟声</h1><div class="info-last"><a href="/reader/1004">${titles[3]}</a></div>
    <div class="page-directory-content">${links}</div></html>`;
  const env={RUNTIME:'worker',sourceFetch:async()=>new Response(html)};
  const binding=sqlite(':memory:');
  t.after(()=>binding.close());
  const db=database(binding);
  await db.run("INSERT INTO sources(id,origin,adapter,config,name,rights) VALUES ('fanqie',?,'auto','{}','Fanqie','')",origin);
  const source=await db.first("SELECT * FROM sources WHERE id='fanqie'");
  const fresh=await catalogue(env,source,url);
  assert.deepEqual(fresh.chapters.map(ch=>ch.title),titles);
  await db.run(`INSERT INTO novels(id,slug,title,author,summary,language,rights,created,updated,source_id,source_url,sync_state)
    VALUES ('book','book','Test','','','zh','',0,0,'fanqie',?,?)`,url,fresh.issues.join(' '));
  for(const [i,ordinal] of [3,2,1,4].entries()){
    const {title,key,url}=fresh.chapters[i];
    await db.run("INSERT INTO chapters(id,novel_id,ordinal,title,source_title,source_key,source_url) VALUES (?,'book',?,?,?,?,?)",
      'chapter-'+(i+1),ordinal,title,title,key,url);
  }
  const novel=await db.first("SELECT * FROM novels WHERE id='book'");
  const positions=async()=> (await db.all('SELECT id FROM chapters ORDER BY ordinal')).map(ch=>ch.id);
  await db.run("UPDATE chapters SET source_text='{}' WHERE id='chapter-2'");
  assert.equal((await repairFanqieDraftOrder(db,env,novel)).id,'chapter-1');
  assert.deepEqual(await positions(),['chapter-3','chapter-2','chapter-1','chapter-4']);
  await db.run("UPDATE chapters SET source_text=NULL WHERE id='chapter-2'");
  assert.equal(await repairFanqieDraftOrder(db,env,novel),null);
  assert.deepEqual(await positions(),['chapter-1','chapter-2','chapter-3','chapter-4']);
  assert.equal(await repairFanqieDraftOrder(db,env,novel),null);
});
test('connects a Gemini key securely and translates, reviews and publishes a Chinese chapter',async t=>{
  const fixture=await origin((req,res)=>{
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({title:'晨雾',author:'Test Author',language:'zh',
      chapters:[{ordinal:1,key:'first',title:'清晨',url:'/chapter/1'}]}));
  });
  t.after(()=>fixture.server.close());
  const fixtureKey='test_Google_key_for_inkveil_fixture';
  const requests=[];
  const app=await start({port:0,host:'127.0.0.1',RUNTIME:'test',DATABASE_PATH:':memory:',DEMO_DATA:'0',WORKER_ENABLED:'0',
    TEST_SOURCE_ORIGINS:fixture.url,ADMIN_EMAIL:admin.email,ADMIN_PASSWORD:admin.password,
    GEMINI_API_KEY:'',GEMINI_MODEL:geminiModel,TRANSLATION_CREDENTIAL_SECRET:'cd'.repeat(32),
    translationFetch:async (url,init)=>{
      requests.push({url:String(url),init});
      const key=init.headers['x-goog-api-key'];
      if(key!==fixtureKey)return new Response(null,{status:403});
      if(!init.body)return Response.json({supportedGenerationMethods:['generateContent']});
      return Response.json({
        candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'Private model reasoning'},
          {text:JSON.stringify({title:'Dawn',blocks:[{id:1,text:'The mist rolled in from the river.'}],
            terms:[],memory:'The river is shrouded in early morning mist.'})}]}}],
        usageMetadata:{promptTokenCount:600,candidatesTokenCount:90,thoughtsTokenCount:10}
      });
    }
  });
  t.after(()=>app.close());
  const editor=client(app.url), reader=client(app.url);
  ok(await editor('/api/login',admin));
  ok(await reader('/api/register',account));
  const connect='/api/admin/translation/gemini/connect';
  assert.match(ok(await editor('/admin/settings')),/Check &amp; connect Google/);
  ok(await reader(connect,{apiKey:fixtureKey}),403);
  assert.equal(requests.length,0);
  const invalid=ok(await editor(connect,{apiKey:'fixture_wrong_key_1234567'}),422);
  assert.match(invalid.error,/Google rejected the key/);
  assert.equal(await app.db.first('SELECT value FROM settings WHERE key=?',geminiKeyRecord),null);
  ok(await editor(connect,{apiKey:fixtureKey}));
  const stored=await app.db.first('SELECT value FROM settings WHERE key=?',geminiKeyRecord);
  assert.match(stored.value,/^[a-f\d]{24}\.[a-f\d]+$/);
  assert.doesNotMatch(stored.value,new RegExp(fixtureKey));
  const ui=ok(await editor('/admin/settings'));
  assert.match(ui,/Active provider/);
  assert.doesNotMatch(ui,new RegExp(fixtureKey));
  const preview=ok(await editor('/api/admin/import/preview',{url:fixture.url+'/book'}));
  const imported=ok(await editor('/api/admin/import/confirm',{ticket:preview.ticket}));
  const chapter=await app.db.first('SELECT id FROM chapters WHERE novel_id=?',imported.id);
  ok(await editor('/api/admin/chapter/text',{
    chapter:chapter.id,textKind:'original',title:'清晨',text:'晨雾从江面慢慢漫来，沿着河岸笼罩了整座村庄。'
  }));
  ok(await editor('/api/admin/chapter/translate',{chapter:chapter.id}));
  let job;
  for(let attempt=0;attempt<50;attempt++){
    job=await app.db.first('SELECT status,error FROM jobs WHERE chapter_id=?',chapter.id);
    if(['done','failed'].includes(job.status))break;
    await delay(20);
  }
  assert.equal(job.status,'done',job.error);
  const generation=requests.at(-1);
  assert.equal(generation.url,'https://generativelanguage.googleapis.com/v1beta/models/'+geminiModel+':generateContent');
  assert.equal(generation.init.headers['x-goog-api-key'],fixtureKey);
  const payload=JSON.parse(generation.init.body);
  assert.equal(payload.generationConfig.responseMimeType,'application/json');
  assert.match(payload.contents[0].parts[0].text,/晨雾从江面/);
  const version=await app.db.first('SELECT id,title,model FROM versions WHERE chapter_id=?',chapter.id);
  assert.equal(version.model,geminiModel);
  assert.equal(version.title,'Dawn');
  const usage=await app.db.first('SELECT input_tokens,output_tokens,cost_micro FROM usage');
  assert.deepEqual({...usage},{input_tokens:600,output_tokens:100,cost_micro:430});
  ok(await editor('/api/admin/chapter/publish',{chapter:chapter.id,version:version.id}));
  assert.match(ok(await reader('/novel/'+imported.slug+'/chapter/1')),/The mist rolled in from the river/);
  ok(await editor('/api/admin/translation/gemini/disconnect',{}));
  assert.equal(await app.db.first('SELECT value FROM settings WHERE key=?',geminiKeyRecord),null);
  assert.match(ok(await editor('/admin/settings')),/Check &amp; connect Google/);
});
test('real OpenAI-compatible model translates an authorised foreign-language novel end to end',
  {skip:!process.env.TEST_REAL_TRANSLATION_URL},async t=>{
    const fixture=await origin((req,res)=>{
      res.setHeader('content-type','application/json');
      const payload=req.url==='/book'?{
        title:'The Small Bell',original:'La pequeña campana',author:'Inkveil integration fixture',language:'es',
        summary:'Un relato original autorizado sobre una campana al amanecer.',chapters:[{ordinal:1,key:'first',title:'La campana',url:'/chapter/1'}]
      }:req.url==='/chapter/1'?{title:'La campana',language:'es',blocks:[
        'Al amanecer, Elena encontró una pequeña campana bajo el puente. El río estaba tranquilo.',
        '«Volveré mañana», dijo Elena. Luego cerró la puerta y se fue a casa.'
      ]}:null;
      res.statusCode=payload?200:404;
      res.end(JSON.stringify(payload));
    });
    t.after(()=>fixture.server.close());
    const app=await start({port:0,host:'127.0.0.1',RUNTIME:'test',DATABASE_PATH:':memory:',DEMO_DATA:'0',WORKER_ENABLED:'0',
      TEST_SOURCE_ORIGINS:fixture.url,ADMIN_EMAIL:admin.email,ADMIN_PASSWORD:admin.password,
      TRANSLATION_API_URL:process.env.TEST_REAL_TRANSLATION_URL,TRANSLATION_MODEL:process.env.TEST_REAL_TRANSLATION_MODEL||'qwen',
      TRANSLATION_TIMEOUT_SECONDS:'150',TRANSLATION_JSON_MODE:'schema'});
    t.after(()=>app.close());
    const editor=client(app.url);
    ok(await editor('/api/login',admin));
    ok(await editor('/api/admin/source',{origin:fixture.url,name:'Original Spanish fixture',adapter:'manifest',
      rights:'Original authorised test fiction created for this test.',enabled:true}));
    const p=ok(await editor('/api/admin/import/preview',{url:fixture.url+'/book'}));
    const result=ok(await editor('/api/admin/import/confirm',{ticket:p.ticket,autoPublish:false}));
    const processed=await tick(app.db,app.env);
    assert.equal(processed,1);
    const job=await app.db.first('SELECT status,error FROM jobs WHERE novel_id=?',result.id);
    assert.equal(job.status,'done',job.error);
    const version=await app.db.first('SELECT v.* FROM versions v JOIN chapters c ON c.id=v.chapter_id WHERE c.novel_id=?',result.id);
    const blocks=JSON.parse(version.blocks);
    assert.equal(blocks.length,2);
    assert.match(blocks[0].text,/Elena.*bell|bell.*Elena/i);
    assert.match(blocks[1].text,/tomorrow/i);
    assert.match(blocks[1].text,/home/i);
    assert.equal(JSON.parse(version.checks).errors.length,0);
    assert.ok((await app.db.first("SELECT COUNT(*) count FROM usage WHERE state='billed'")).count>0);
    if(/campana/i.test(version.title))assert.match(JSON.parse(version.checks).warnings.join(' '),/chapter title/i);
    ok(await editor('/api/admin/chapter/edit',{chapter:version.chapter_id,title:'The Bell',blocks:JSON.stringify(blocks)}));
    const edited=await app.db.first("SELECT id FROM versions WHERE chapter_id=? AND model='Manual edit'",version.chapter_id);
    ok(await editor('/api/admin/chapter/publish',{chapter:version.chapter_id,version:edited.id}));
    assert.match(ok(await editor('/novel/'+result.slug+'/chapter/1')),/<h1>The Bell<\/h1>/);
    t.diagnostic('Model title: '+version.title+'. Reviewed title: The Bell.');
    t.diagnostic(blocks.map(b=>b.text).join(' '));
  });
