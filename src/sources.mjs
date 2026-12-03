import { parseDocument } from 'htmlparser2';
import { selectAll, selectOne } from 'css-select';
import { textContent } from 'domutils';
import { franc } from 'franc-min';
import { limit } from './auth.mjs';
import { database } from './db.mjs';
import { AppError, clamp, cleanUrl, s, list, parse, now, id, truth, requireValue } from './core.mjs';

const limitBytes = 2_000_000;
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
  const allowed=(env.ALLOWED_SOURCE_ORIGINS ?? '').split(',').map(value=>value.trim()).filter(Boolean);
  const local=(env.TEST_SOURCE_ORIGINS ?? '').split(',').map(value=>value.trim()).filter(Boolean);
  const u=new URL(origin);
  if (env.RUNTIME === 'test' && local.includes(origin) && ['localhost','127.0.0.1'].includes(u.hostname)) return true;
  return u.protocol==='https:' && u.port==='' && u.hostname.includes('.') &&
    !/^\d|\.(?:localhost|local|internal|test|invalid)$/i.test(u.hostname) && allowed.includes(origin);
}
export function sourceUrl(value, env, origin) {
  const raw=cleanUrl(value);
  if (!raw) throw new AppError('Enter a valid source URL.');
  const url=new URL(raw);
  if (!originAllowed(url.origin,env) || (origin && url.origin!==origin)) {
    throw new AppError('This URL is outside the approved source origin.',403);
  }
  url.hash='';
  return url.href;
}
const relative = (value, url) => {
  try { return new URL(String(value),url).href; }
  catch { return ''; }
};
export async function limitedText(response, max=limitBytes) {
  if (Number(response.headers.get('content-length'))>max) throw new AppError('Source response is too large.');
  const reader=response.body?.getReader();
  if (!reader) return '';
  const decoder=new TextDecoder();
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
export async function getSource(env, source, url, accepts) {
  const checked=sourceUrl(url,env,source.origin);
  if(env.DB){
    try{
      await limit(database(env.DB),'source:'+source.origin,Math.round(clamp(env.SOURCE_REQUESTS_PER_MINUTE||30,1,240)),1);
    }catch(error){
      if(error.status===429)throw new AppError('Source request limit reached. The worker can retry shortly.',429,true);
      throw error;
    }
  }
  let response;
  try {
    response=await (env.sourceFetch || fetch)(checked,{
      headers:{ Accept:accepts, 'User-Agent':'InkveilLibrary/1.0' },
      redirect:'manual',signal:AbortSignal.timeout(15000)
    });
  } catch { throw new AppError('Source connection failed.',502,true); }
  if (!response.ok) throw new AppError('Source returned HTTP '+response.status+'.',502,response.status===429 || response.status>=500);
  return limitedText(response);
}
function nodeText(node) {
  if (!node || ['script','style','template','noscript','iframe'].includes(node.name)) return '';
  if(node.type==='text') return node.data;
  if(node.name==='br') return '\n';
  const content=(node.children ?? []).map(nodeText).join('');
  if (['em','i'].includes(node.name) && content.trim()) return '⟪i⟫'+content+'⟪/i⟫';
  if (['strong','b'].includes(node.name) && content.trim()) return '⟪b⟫'+content+'⟪/b⟫';
  return content;
}
function blocksOf(raw) {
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
function htmlChapter(raw, config) {
  const document=parseDocument(raw);
  const main=selectOne(config.content,document);
  if (!main) throw new AppError('The chapter content selector found no text.',422);
  const nodes=selectAll('p, blockquote, hr, h2, h3',main).filter(node=>{
    for(let parent=node.parent;parent && parent!==main;parent=parent.parent){
      if(['p','blockquote','h2','h3'].includes(parent.name))return false;
    }
    return true;
  });
  return {
    title:config.chapterTitle ? textContent(selectOne(config.chapterTitle,document) || []) : '',
    language:selectOne('html',document)?.attribs?.lang,
    blocks:nodes.length ? nodes.map(node=>({kind:{blockquote:'quote',hr:'break',h2:'heading',h3:'heading'}[node.name] || 'p',text:nodeText(node)})) : nodeText(main)
  };
}

const adapters = {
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
  const rights= requireValue(s(input.rights,2000),'Record the licence or written permission.');
  const name= requireValue(s(input.name,100),'Enter a source name.');
  const config= typeof input.config==='object' && input.config ? input.config : parse(String(input.config||'{}'));
  if(!config || Array.isArray(config) || JSON.stringify(config).length>10000) throw new AppError('Enter a JSON configuration object.');
  if(adapter==='html'){
    for(const selector of ['title','chapters','content']) if(typeof config[selector]!=='string' || !config[selector].trim()) throw new AppError('The HTML adapter needs title, chapters and content selectors.');
    if(config.ordinalRegex) throw new AppError('Use stable data-chapter attributes or an oldest-first directory.');
  }
  return { origin:url.origin, adapter, rights, name, config:JSON.stringify(config), enabled:Number(truth(input.enabled)) };
}
export async function catalogue(env,source,url) {
  const adapter=adapters[source.adapter];
  const raw=await getSource(env,source,url,adapter.accepts);
  const data=adapter.catalogue(raw,url,parse(source.config,{}));
  if (!data || !Array.isArray(data.chapters) || !data.chapters.length || data.chapters.length>10000) {
    throw new AppError('The source did not return a usable chapter directory.',422);
  }
  const seenKeys=new Set(), seenOrdinals=new Set(), seenUrls=new Set(), issues=[];
  const chapters=[];
  for(const ch of data.chapters) {
    if(!ch || !ch.url || !Number.isSafeInteger(Number(ch.ordinal)) || Number(ch.ordinal)<1 || Number(ch.ordinal)>10000000) {
      issues.push('An entry has a missing URL or invalid chapter number.');
      continue;
    }
    const chapterUrl=sourceUrl(relative(ch.url,url),env,source.origin);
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
    summary:s(data.summary,8000), cover:data.cover ? cleanUrl(relative(data.cover,url)) : '',
    language:language([data.original,data.summary,title].filter(Boolean).join(' '),data.language),
    genres:list(data.genres), tags:list(data.tags), status:/complet|finish|完结|完結/i.test(s(data.status)) ? 'Completed' : /hiatus|pause/i.test(s(data.status)) ? 'Hiatus' : 'Ongoing',
    issues:[...new Set(issues)].slice(0,100), chapters
  };
}
export async function extractChapter(env,source,chapter,novel) {
  const adapter=adapters[source.adapter];
  const raw=await getSource(env,source,chapter.source_url,adapter.accepts);
  const result=adapter.chapter(raw,chapter.source_url,parse(source.config,{}));
  if (!result) throw new AppError('The chapter response could not be parsed.',422);
  const blocks=blocksOf(result.blocks || result.content);
  const text=blocks.map(block=>block.text).join('\n');
  const detected=language(text,result.language);
  return { title:s(result.title,250) || chapter.source_title, blocks, language:detected==='und' ? novel.language : detected };
}
export async function previewImport(db,env,user,input) {
  const url=sourceUrl(input.url,env);
  const source=await db.first('SELECT * FROM sources WHERE origin=? AND enabled=1',new URL(url).origin);
  if(!source) throw new AppError('Enable this authorised source in Sources before importing.',403);
  const existing=await db.first('SELECT slug FROM novels WHERE source_url=?',url);
  if(existing) throw new AppError('This novel is already in the catalogue.',409);
  let data;
  try{
    data=await catalogue(env,source,url);
    await db.run('UPDATE sources SET checked=?,health=? WHERE id=?',now(),'OK',source.id);
  }catch(error){
    await db.run('UPDATE sources SET checked=?,health=? WHERE id=?',now(),error instanceof AppError?error.message:'Source extraction failed.',source.id);
    throw error;
  }
  const ticket=id();
  await db.run('INSERT INTO previews VALUES (?,?,?,?,?,?)',ticket,user.id,source.id,url,JSON.stringify(data),now()+15*60000);
  return {ticket, source:source.name, rights:source.rights, ...data};
}
