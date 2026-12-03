import { parseDocument } from 'htmlparser2';
import { selectAll, selectOne } from 'css-select';
import { textContent } from 'domutils';
import { franc } from 'franc-min';
import { limit } from './auth.mjs';
import { database } from './db.mjs';
import { AppError, clamp, cleanUrl, s, list, parse, now, id, truth, requireValue } from './core.mjs';
import { automaticCatalogue, htmlChapter } from './auto-source.mjs';

const limitBytes = 2_000_000;
const automaticAccept = 'text/html, application/xhtml+xml, application/json;q=0.9';
export const isFanqie = value => {
  const url=cleanUrl(value);
  return Boolean(url && /^(?:www\.)?fanqienovel\.com$/i.test(new URL(url).hostname));
};
const codes = { cmn:'zh', jpn:'ja', kor:'ko', eng:'en', spa:'es', fra:'fr', deu:'de', rus:'ru', ita:'it', por:'pt',
  arb:'ar', hin:'hi', vie:'vi', ind:'id', tha:'th', tur:'tr', ukr:'uk', nld:'nl', pol:'pl', heb:'he', zsm:'ms', swe:'sv',
  fin:'fi', dan:'da', nob:'no', pes:'fa' };
export function language(text, declared = '') {
  const explicit = s(declared, 32).toLowerCase().split('-')[0];
  if (explicit && explicit !== 'und') return codes[explicit] || explicit;
  if (/[\u3040-\u30ff]/u.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  return codes[franc(text,{minLength:20, only:Object.keys(codes)})] || 'und';
}
export function originAllowed(origin, env) {
  const local=(env.TEST_SOURCE_ORIGINS ?? '').split(',').map(value=>value.trim()).filter(Boolean);
  const u=new URL(origin);
  if (env.RUNTIME === 'test' && local.includes(origin) && ['localhost','127.0.0.1'].includes(u.hostname)) return true;
  return ['https:','http:'].includes(u.protocol) && !u.port &&
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(u.hostname) &&
    !/^\d+(?:\.\d+)+$|\.(?:localhost|local|internal|test|invalid|onion|arpa)$/i.test(u.hostname);
}
const siteHost = url => new URL(url).hostname.replace(/^www\./,'');
export function sourceUrl(value, env, origin) {
  const raw=cleanUrl(value);
  if (!raw) throw new AppError('Enter a valid source URL.');
  const url=new URL(raw);
  if(url.hostname.endsWith('.'))url.hostname=url.hostname.slice(0,-1);
  if (!originAllowed(url.origin,env)) throw new AppError('Enter a public website address using HTTP or HTTPS.',403);
  if (origin && (siteHost(url)!==siteHost(origin) || (env.RUNTIME==='test' && url.port && url.origin!==origin))) {
    throw new AppError('This chapter or directory links to a different website.',403);
  }
  url.hash='';
  return url.href;
}
const relative = (value, url) => {
  if(typeof value!=='string'||!value.trim())return '';
  try { return new URL(String(value),url).href; }
  catch { return ''; }
};
export async function limitedText(response, max=limitBytes, encoding='utf-8') {
  if (Number(response.headers.get('content-length'))>max) throw new AppError('Source response is too large.');
  const reader=response.body?.getReader();
  if (!reader) return '';
  let decoder;
  try { decoder=new TextDecoder(encoding); } catch { decoder=new TextDecoder(); }
  let total=0, result='';
  while (true) {
    const {done,value}=await reader.read();
    if (done) return result+decoder.decode();
    total+=value.byteLength;
    if(total>max) {
      await reader.cancel();
      throw new AppError('Source response exceeds the size limit.');
    }
    result+=decoder.decode(value,{stream:true});
  }
}
async function getSource(env, url, accepts, origin) {
  const signal=AbortSignal.timeout(20000);
  let current=sourceUrl(url,env,origin);
  for(let redirects=0;redirects<=5;redirects++){
    if(env.DB){
      try{
        await limit(database(env.DB),'source:'+new URL(current).origin,Math.round(clamp(env.SOURCE_REQUESTS_PER_MINUTE||30,1,240)),1);
      }catch(error){
        if(error.status===429)throw new AppError('Source request limit reached. The worker can retry shortly.',429,true);
        throw error;
      }
    }
    let response;
    try {
      response=await (env.sourceFetch||fetch)(current,{
        headers:{Accept:accepts,'User-Agent':'InkveilLibrary/1.0'},redirect:'manual',signal
      });
    }catch { throw new AppError('Inkveil could not connect to the source website.',502,true); }
    if([301,302,303,307,308].includes(response.status)){
      await response.body?.cancel();
      const location=relative(response.headers.get('location'),current);
      if(!location)throw new AppError('The source redirected without a destination.',502);
      current=sourceUrl(location,env,origin);
      continue;
    }
    if(!response.ok){
      await response.body?.cancel();
      const message=[401,403,451].includes(response.status)
        ? 'The source website refused access (HTTP '+response.status+').' : 'Source returned HTTP '+response.status+'.';
      throw new AppError(message,502,response.status===429||response.status>=500);
    }
    const type=response.headers.get('content-type')||'';
    const encoding=type.match(/charset\s*=\s*["']?([\w.-]+)/i)?.[1];
    return {url:current,raw:await limitedText(response,limitBytes,encoding)};
  }
  throw new AppError('The source redirected too many times.',502);
}
export function blocksOf(raw) {
  const provided = Array.isArray(raw) ? raw : String(raw ?? '').split(/\r?\n\s*\r?\n/);
  if (provided.length > 1600) throw new AppError('Source chapter has too many blocks.');
  const blocks=provided.map(block=>{
    const kind=['p','quote','break','heading'].includes(block?.kind) ? block.kind : 'p';
    const text=String(block?.text ?? block ?? '').replace(/\u0000/g,'').trim();
    return { kind,text:kind==='break' ? '' : text };
  }).filter(block=>block.text || block.kind==='break');
  const length=blocks.reduce((sum, b)=>sum+b.text.length,0);
  if (length>200000 || blocks.some(b=>b.text.length>12000)) throw new AppError('Source chapter exceeds the supported text size.');
  if (length<20) throw new AppError('Chapter content is empty or incomplete.',422);
  const encoded=blocks.reduce((sum,block)=>sum+(block.text.match(/\p{Co}/gu)||[]).length,0);
  if(encoded>=4&&encoded/length>.05){
    throw new AppError('The source uses an encoded font for this chapter. Open the original on its website or add a readable text copy in Inkveil.',422);
  }
  return blocks;
}
function htmlCatalogue(raw, url, config) {
  const document=parseDocument(raw);
  const value=(selector, attribute) => {
    const node=selector && selectOne(selector,document);
    return node ? (attribute ? node.attribs?.[attribute] : textContent(node)) : '';
  };
  const values=selector => selector ? selectAll(selector,document).map(textContent) : [];
  return {
    title:value(config.title), original:value(config.original), author:value(config.author), summary:value(config.summary),
    cover:value(config.cover,config.coverAttribute || 'src'), language:value('html','lang'), status:value(config.status),
    aliases:values(config.aliases), genres:values(config.genres), tags:values(config.tags),
    chapters:selectAll(config.chapters,document).map((node,index)=>({
      key:node.attribs?.['data-id'] || node.attribs?.href, url:node.attribs?.href,
      title:textContent(node), ordinal:Number(node.attribs?.['data-chapter']) || (config.ordinalRegex ? Number(textContent(node).match(new RegExp(config.ordinalRegex))?.[1]) : index+1)
    }))
  };
}
const adapters = {
  auto:{accepts:automaticAccept,chapter:(raw,_url,config)=>parse(raw)||htmlChapter(raw,config)},
  manifest: {
    accepts:'application/json',
    catalogue:raw=>parse(raw),
    chapter:raw=>parse(raw)
  },
  html: {
    accepts:'text/html',
    catalogue:htmlCatalogue,
    chapter:(raw,_url,config)=>htmlChapter(raw,config)
  }
};
export function normalizeSource(input, env) {
  const url=new URL(sourceUrl(input.origin,env));
  if(url.pathname!=='/' || url.search) throw new AppError('Use only the source origin, such as https://books.example.');
  const adapter= requireValue(Object.hasOwn(adapters,input.adapter) && input.adapter,'Choose a supported adapter.');
  const rights=s(input.rights,2000);
  const name= requireValue(s(input.name,100),'Enter a source name.');
  const config= typeof input.config==='object' && input.config ? input.config : parse(String(input.config||'{}'));
  if(!config || Array.isArray(config) || JSON.stringify(config).length>10000) throw new AppError('Enter a JSON configuration object.');
  if(adapter==='html'){
    for(const selector of ['title','chapters','content']) if(typeof config[selector]!=='string' || !config[selector].trim()) throw new AppError('The HTML adapter needs title, chapters and content selectors.');
    if(config.ordinalRegex) throw new AppError('Use stable data-chapter attributes or an oldest-first directory.');
  }
  return { origin:url.origin, adapter, rights, name, config:JSON.stringify(config), enabled:Number(truth(input.enabled)) };
}
function safeChapterLink(value,url,env,origin) {
  try { return sourceUrl(relative(value,url),env,origin); } catch { return ''; }
}
async function discoverCatalogue(env,source,first) {
  const manifest=parse(first.raw);
  if(manifest)return manifest;
  const resolve=(href,url)=>safeChapterLink(href,url,env,source.origin);
  const novel=automaticCatalogue(first.raw,first.url,resolve,{fanqie:isFanqie(first.url)});
  const chapters=new Map(novel.chapters.map(chapter=>[chapter.url,chapter]));
  const visited=new Set([first.url]);
  const issues=[];
  let next=novel.nextUrl||novel.directoryUrl;
  while(next&&!visited.has(next)&&visited.size<8&&chapters.size<10000){
    visited.add(next);
    try{
      const page=await getSource(env,next,automaticAccept,source.origin);
      const data=automaticCatalogue(page.raw,page.url,resolve,{fanqie:isFanqie(page.url)});
      for(const chapter of data.chapters)if(!chapters.has(chapter.url))chapters.set(chapter.url,chapter);
      next=data.nextUrl;
    }catch(error){
      if(!chapters.size)throw error;
      issues.push('Part of the chapter directory could not be loaded: '+error.message);
      next='';
    }
  }
  if(next&&!visited.has(next))issues.push('The directory has more pages than this preview could load.');
  const ordered=[...chapters.values()];
  const numbered=ordered.map(chapter=>chapter.ordinal).filter(number=>Number.isSafeInteger(number)&&number>0);
  if(numbered.length<ordered.length||new Set(numbered).size<numbered.length){
    if(numbered.length>1&&numbered[0]>numbered.at(-1))ordered.reverse();
    ordered.forEach((chapter,index)=>{chapter.ordinal=index+1;});
    if(ordered.length)issues.push('Some chapter numbers were assigned from directory order.');
  }
  return {...novel,chapters:ordered,issues};
}
export async function catalogue(env,source,url,first=null) {
  const adapter=adapters[source.adapter];
  const page=first||await getSource(env,url,adapter.accepts,source.origin);
  const data=source.adapter==='auto' ? await discoverCatalogue(env,source,page)
    : adapter.catalogue(page.raw,page.url,parse(source.config,{}));
  if (!data || !Array.isArray(data.chapters) || !data.chapters.length || data.chapters.length>10000) {
    throw new AppError('No chapter links were found. Try the novel page or its chapter directory URL.',422);
  }
  const seenKeys=new Set(), seenOrdinals=new Set(), seenUrls=new Set(), issues=[...(Array.isArray(data.issues)?data.issues:[])];
  const chapters=[];
  for(const ch of data.chapters) {
    if(!ch || !ch.url || !Number.isSafeInteger(Number(ch.ordinal)) || Number(ch.ordinal)<1 || Number(ch.ordinal)>10000000) {
      issues.push('An entry has a missing URL or invalid chapter number.');
      continue;
    }
    const chapterUrl=safeChapterLink(ch.url,page.url,env,source.origin);
    if(!chapterUrl){
      issues.push('An entry does not point to a chapter on this site.');
      continue;
    }
    const key=s(ch.key || chapterUrl,1000), ordinal=Number(ch.ordinal);
    if(seenKeys.has(key) || seenOrdinals.has(ordinal) || seenUrls.has(chapterUrl)){
      issues.push('Duplicate chapter entry at '+ordinal+'.');
      continue;
    }
    seenKeys.add(key); seenOrdinals.add(ordinal); seenUrls.add(chapterUrl);
    chapters.push({ key, ordinal, url:chapterUrl, title:s(ch.title,250) || 'Chapter '+ordinal });
  }
  chapters.sort((a,b)=>a.ordinal-b.ordinal);
  chapters.forEach((ch,index)=>{
    if(ch.ordinal>(chapters[index-1]?.ordinal ?? 0)+1) issues.push('Possible gap before chapter '+ch.ordinal+'.');
  });
  if(!chapters.length) throw new AppError('No valid chapters were found.',422);
  const title=requireValue(s(data.title,250),'The source returned no novel title.');
  return {
    title, original:s(data.original,250), aliases:list(data.aliases), author:s(data.author,180) || 'Unknown author',
    summary:s(data.summary,8000), cover:data.cover ? cleanUrl(relative(data.cover,page.url)) : '',
    language:language([data.original,data.summary,title].filter(Boolean).join(' '),data.language),
    genres:list(data.genres), tags:list(data.tags), status:/complet|finish|完结|完結/i.test(s(data.status)) ? 'Completed' : /hiatus|pause/i.test(s(data.status)) ? 'Hiatus' : 'Ongoing',
    issues:[...new Set(issues)].slice(0,100), chapters
  };
}
export async function extractChapter(env,source,chapter,novel) {
  const adapter=adapters[source.adapter];
  const page=await getSource(env,chapter.source_url,adapter.accepts,source.origin);
  const config=parse(source.config,{});
  const fanqie=isFanqie(page.url);
  const result=adapter.chapter(page.raw,page.url,fanqie?{
    ...config,fanqie:true,content:config.content||'.muye-reader-content',chapterTitle:config.chapterTitle||'.muye-reader-head-title, h1'
  }:config);
  if(result?.accessRequired)throw new AppError('Fanqie requires access for this chapter. Open it on Fanqie or add a readable text copy in Inkveil.',422);
  if (!result) throw new AppError('Inkveil could not find readable chapter text on the source page.',422);
  const blocks=blocksOf(result.blocks || result.content);
  const text=blocks.map(block=>block.text).join('\n');
  const detected=language(text,result.language);
  return { title:s(result.title,250) || chapter.source_title, blocks, language:detected==='und' ? novel.language : detected };
}
export async function previewImport(db,env,user,input) {
  const entered=sourceUrl(input.url,env);
  const openSaved=novel=>{
    if(truth(input.openExisting))return {redirect:'/admin/catalogue?novel='+encodeURIComponent(novel.id)};
    throw new AppError('This novel is already in the catalogue.',409);
  };
  const saved=await db.first('SELECT id FROM novels WHERE source_url=?',entered);
  if(saved)return openSaved(saved);
  let source=await db.first('SELECT * FROM sources WHERE origin=?',new URL(entered).origin);
  if(source&&!source.enabled)throw new AppError('This source is disabled in Sources.',403);
  const first=await getSource(env,entered,source?adapters[source.adapter].accepts:automaticAccept,source?.origin);
  const url=first.url;
  if(!source)source=await db.first('SELECT * FROM sources WHERE origin=?',new URL(url).origin);
  if(source&&!source.enabled)throw new AppError('This source is disabled in Sources.',403);
  const existing=url!==entered?await db.first('SELECT id FROM novels WHERE source_url=?',url):null;
  if(existing)return openSaved(existing);
  const autoSource={origin:new URL(url).origin,name:new URL(url).hostname,adapter:'auto',config:'{}',rights:''};
  let data;
  try{
    data=await catalogue(env,source||autoSource,url,first);
  }catch(error){
    if(source)await db.run('UPDATE sources SET checked=?,health=? WHERE id=?',now(),error instanceof AppError?error.message:'Source extraction failed.',source.id);
    throw error;
  }
  if(!source){
    await db.run(`INSERT INTO sources(id,origin,adapter,config,name,rights) VALUES (?,?,?,?,?,?)
      ON CONFLICT(origin) DO NOTHING`,id(),autoSource.origin,autoSource.adapter,autoSource.config,autoSource.name,autoSource.rights);
    source=await db.first('SELECT * FROM sources WHERE origin=?',autoSource.origin);
  }
  if(!source?.enabled)throw new AppError('This source is disabled in Sources.',403);
  await db.run('UPDATE sources SET checked=?,health=? WHERE id=?',now(),'OK',source.id);
  const ticket=id();
  await db.run('INSERT INTO previews VALUES (?,?,?,?,?,?)',ticket,user.id,source.id,url,JSON.stringify(data),now()+15*60000);
  return {ticket, source:source.name, rights:source.rights, ...data};
}
