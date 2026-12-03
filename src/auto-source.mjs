import { parseDocument } from 'htmlparser2';
import { selectAll, selectOne } from 'css-select';
import { textContent } from 'domutils';
import { parse, s } from './core.mjs';

const chapterRegions = [
  '.chapter-list', '#chapter-list', '.chapters-list', '.list-chapter', '.chapter-directory',
  '.chapter-links', '.chapter-index', '#chapters', '.chapters', '.toc', '#toc',
  '.eplister', '.listing-chapters', '.main .list-chapter'
].join(',');
const contentRegions = [
  '[itemprop="articleBody"]', '#chapter-content', '#chapterContent', '#chapter-body',
  '#chapter-text', '#chr-content', '#content-read', '.chapter-content', '.chapter-body',
  '.chapter-text', '.reading-content', '.read-content', '.text-reader', '.entry-content', '.muye-reader-content'
];
const omittedTags = new Set(['script','style','template','noscript','iframe','nav','header','footer','aside','form','button']);
const omittedSelector = 'script,style,template,noscript,iframe,nav,header,footer,aside,form,button,[hidden],[aria-hidden="true"],.chapter-nav,.chapter-navigation,.comments,.advertisement,.adsbygoogle';
const blockKinds = {p:'p',blockquote:'quote',hr:'break',h2:'heading',h3:'heading',pre:'p'};

function cleanText(node) {
  return node ? textContent(node).replace(/\s+/g,' ').trim() : '';
}
function value(document, selectors, attribute) {
  for(const selector of selectors){
    const element=selectOne(selector,document);
    if(!element)continue;
    const result=attribute ? element.attribs?.[attribute] : cleanText(element);
    if(result)return result;
  }
  return '';
}
function meta(document,...keys) {
  const entries=selectAll('meta[content]',document);
  for(const key of keys){
    const tag=entries.find(node=>[node.attribs?.property,node.attribs?.name,node.attribs?.itemprop].includes(key));
    if(tag?.attribs?.content)return tag.attribs.content.trim();
  }
  return '';
}
function structures(document){
  return selectAll('script[type="application/ld+json"]',document).flatMap(node=>{
    const payload=parse(textContent(node));
    return (Array.isArray(payload)?payload:[payload]).flatMap(item=>item ? [item,...(Array.isArray(item['@graph'])?item['@graph']:[])] : []);
  });
}
function kinds(node) {
  return [node?.['@type']].flat().filter(Boolean);
}
function chapterNumber(label) {
  const input=String(label??'').normalize('NFKC');
  const match=input.match(/(?:\b(?:chapter|ch|episode|ep|cap[ií]tulo)\.?[\s/_-]*|第\s*|제\s*)(\d{1,7})(?:\s*[章节節話화장])?(?!\d|\.\d)/i) ||
    input.match(/(?:^|\s)(\d{1,7})\s*[章节節話화장](?!\d)/);
  return match?Number(match[1]):null;
}
function fileChapterNumber(url) {
  const path=new URL(url).pathname.replace(/\.(?:html?|php|aspx)$/i,'');
  return path.match(/(?:^|\/)(?:chapters?|ch|episodes?|ep)[\/_-]?(\d{1,7})(?:$|[\/_-])/i)?.[1] ?? null;
}
function sameDocument(link,url){
  const page=new URL(url), target=new URL(link);
  return page.pathname===target.pathname && page.search===target.search;
}
function directoryControl(label) {
  return /^(?:(?:view|show|see|read)\s+(?:all\s+)?chapters|all chapters|chapters|chapter (?:list|index)|table of contents|contents|目录|目錄|章节目录|章節目錄|目次)[\s:›»]*$/i.test(label);
}
function pagingControl(label){
  return /^(?:first|last|previous|prev|next|older|newer)(?:(?:\s+page)?[\s:›»«‹]*)$/i.test(label) || /^[\s‹›«»→←]+$/.test(label);
}
function inPagination(node){
  for(let parent=node.parent;parent;parent=parent.parent){
    if(/\bpagination\b|\bpager\b|\bwp-pagenavi\b/i.test(parent.attribs?.class||'')||
       /\bpages?\b/i.test(parent.attribs?.['aria-label']||''))return true;
  }
  return false;
}
function linksIn(document, selector){
  return selectAll(selector,document).filter(node=>node.attribs?.href && !node.attribs.href.startsWith('#'));
}
export function automaticCatalogue(raw,url,resolve,{fanqie=false}={}){
  const document=parseDocument(raw);
  const structured=structures(document);
  const book=structured.find(node=>kinds(node).some(type=>['Book','Novel','CreativeWorkSeries'].includes(type)));
  const author=book?.author;
  const chapterLists=[
    ...[book?.hasPart].flat(),
    ...structured.filter(node=>kinds(node).includes('ItemList')).flatMap(node=>node.itemListElement??[])
  ];
  const links=new Map();
  const link=(href,label,ordinal,known=false)=>{
    const target=resolve(href,url);
    if(!target || sameDocument(target,url) || directoryControl(label) || pagingControl(label))return;
    const number=Number(ordinal) || chapterNumber(label) || Number(fileChapterNumber(target)) || null;
    if(!number&&!known)return;
    const previous=links.get(target);
    if(!previous || (!previous.ordinal&&number))links.set(target,{url:target,key:target,title:label,ordinal:number});
  };
  const anchors=linksIn(document,'a[href]');
  const fanqieDirectory=fanqie?linksIn(document,'.page-directory-content .chapter-item a[href*="/reader/"]'):[];
  const directoryAnchors=new Set(fanqieDirectory.length?fanqieDirectory:
    linksIn(document,chapterRegions.split(',').map(region=>region+' a[href]').join(',')));
  for(const node of fanqieDirectory.length?fanqieDirectory:anchors){
    const label=cleanText(node);
    const known=directoryAnchors.has(node);
    const numericLabel=/^\d+$/.test(label);
    const descriptor=node.attribs?.['data-chapter'] || node.parent?.attribs?.['data-chapter'] || (known&&numericLabel?label:null);
    if(!label&&!descriptor)continue;
    if(inPagination(node) || numericLabel&&!descriptor)continue;
    link(node.attribs.href,label,descriptor,known);
  }
  for(const entry of chapterLists){
    const item=entry?.item||entry;
    if(!item)continue;
    const label=item.name||item.headline||'';
    const href=typeof item==='string'?item:item.url||item['@id'];
    const chapter=kinds(item).includes('Chapter')||Boolean(chapterNumber(label));
    const relatedToBook=[book?.hasPart].flat().includes(entry);
    if(chapter||relatedToBook)link(href,label,entry.position||item.position,chapter||relatedToBook);
  }

  const directory=anchors.find(node=>{
    const label=cleanText(node);
    if(!directoryControl(label))return false;
    const target=resolve(node.attribs.href,url);
    return target&&!sameDocument(target,url);
  });
  const next=selectOne('link[rel~="next"][href],a[rel~="next"][href]',document)||
    linksIn(document,'.pagination a[href],.pager a[href],.wp-pagenavi a[href]').find(node=>/^next(?:\s+page)?\b/i.test(cleanText(node)));
  const directoryUrl=directory?resolve(directory.attribs.href,url):'';
  let nextUrl=next?resolve(next.attribs.href,url):'';
  if(nextUrl&&new URL(nextUrl).pathname!==new URL(url).pathname&&
      !/[?&](?:page|paged|p)=\d|\/page\/\d+\/?(?:\?|$)/i.test(nextUrl))nextUrl='';

  const authorName=Array.isArray(author)?author.map(item=>item?.name||item).filter(item=>typeof item==='string').join(', '):author?.name||(typeof author==='string'?author:'');
  const title=book?.name||meta(document,'og:title','twitter:title')||value(document,['[itemprop="name"]','h1','title']);
  const image=[book?.image].flat()[0];
  return {
    title,author:authorName||meta(document,'book:author','author')||value(document,['[itemprop="author"]','.novel-author','.author']),
    summary:book?.description||meta(document,'og:description','description')||value(document,['[itemprop="description"]','.synopsis','.summary','.novel-description']),
    cover:typeof image==='string'?image:image?.url||meta(document,'og:image','twitter:image'),
    language:book?.inLanguage||value(document,['html'],'lang'),
    genres:book?.genre||[],tags:typeof book?.keywords==='string'?book.keywords.split(','):book?.keywords||[],
    aliases:book?.alternateName?[book.alternateName].flat():[],status:book?.creativeWorkStatus,
    chapters:[...links.values()],directoryUrl,nextUrl
  };
}

function nodeText(node,omit) {
  if(!node||omit.has(node)||omittedTags.has(node.name))return '';
  if(node.type==='text')return node.data;
  if(node.name==='br')return '\n';
  const content=(node.children??[]).map(child=>nodeText(child,omit)).join('');
  if(['em','i'].includes(node.name)&&content.trim())return '⟪i⟫'+content+'⟪/i⟫';
  if(['strong','b'].includes(node.name)&&content.trim())return '⟪b⟫'+content+'⟪/b⟫';
  return content;
}
function blocked(node,root,omitted){
  for(let ancestor=node;ancestor&&ancestor!==root;ancestor=ancestor.parent){
    if(omitted.has(ancestor))return true;
  }
  return false;
}
export function htmlChapter(raw,config={}){
  const document=parseDocument(raw);
  if(config.fanqie&&selectOne('.muye-to-vip',document))return {accessRequired:true};
  const selectable=config.content?[config.content]:[...contentRegions,'main article','article','main'];
  for(const selector of selectable){
    const main=selectOne(selector,document);
    if(!main)continue;
    const omitted=new Set(selectAll(omittedSelector,main));
    const nodes=selectAll('p,blockquote,hr,h2,h3,pre',main).filter(node=>{
      if(blocked(node,main,omitted))return false;
      for(let parent=node.parent;parent&&parent!==main;parent=parent.parent)if(blockKinds[parent.name])return false;
      return true;
    });
    const blocks=nodes.length?nodes.map(node=>({kind:blockKinds[node.name],text:nodeText(node,omitted)})):nodeText(main,omitted);
    const length=Array.isArray(blocks)?blocks.reduce((total,block)=>total+block.text.trim().length,0):blocks.trim().length;
    if(length>=20)return {
      title:value(document,[config.chapterTitle||'h1'])||meta(document,'og:title'),
      language:value(document,['html'],'lang'),
      blocks
    };
  }
  return null;
}
