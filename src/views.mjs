import { esc as e, imageUrl, cleanUrl, slugPath, chapterPath, languageName, LANGUAGES, shelves, parse, when, since } from './core.mjs';
import { icon as i } from './icons.mjs';

const nav=[
  ['/','Home','home'],['/discover','Discover','discover'],['/library','My Library','library'],
  ['/updates','Latest Updates','updates'],['/bookmarks','Bookmarks','bookmark'],['/history','Reading History','clock']
];
const initial=user=>e(user?.name?.slice(0,1).toUpperCase()||'');
const novelFromRow=row=>({slug:row.slug,title:row.novel_title,cover:row.cover,genres:parse(row.genres,[])});
const progressMeta=row=>e('Chapter '+row.ordinal+' · '+Math.round(row.position*100)+'% read');
export const cover = (book, extra='') => `<span class="cover ${extra}">${imageUrl(book.cover) ? `<img src="${e(imageUrl(book.cover))}" alt="" width="360" height="482" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : i('book',28)}</span>`;
const btn=(label,href,icon,cls='')=>`<a class="btn ${cls}" href="${href}">${icon?i(icon,17):''}${e(label)}</a>`;
const iconLink=(name,label,href,cls='')=>`<a class="icon-btn ${cls}" href="${href}" aria-label="${e(label)}" title="${e(label)}">${i(name,19)}</a>`;
const opt=(value,label,selected)=>`<option value="${e(value)}"${String(selected)===String(value)?' selected':''}>${e(label)}</option>`;
const sectionHeading=(title,href,label='View all')=>`<div class="section-heading"><h2>${e(title)}</h2>${href?`<a class="text-link" href="${href}">${e(label)}${i('right',15)}</a>`:''}</div>`;
const empty=(title,description,href,label)=>`<div class="empty"><span class="spot">${i('book',23)}</span><h3>${e(title)}</h3><p>${e(description)}</p>${href?btn(label,href,'discover','soft'):''}</div>`;

function brand() {
  return `<a class="brand" href="/" aria-label="Inkveil home"><span class="brand-mark">${i('book',24)}</span><span>Inkveil<span class="wordmark-dot">.</span></span></a>`;
}
function sidebar(ctx){
  const links=items=>items.map(([href,label,ico])=>`<a href="${href}" aria-label="${label}" title="${label}" ${ctx.path===href||ctx.path.startsWith(href+'/')&&href!=='/'?'class="active" aria-current="page"':''}>${i(ico,19)}<span>${label}</span></a>`).join('');
  return `<aside class="sidebar" id="side-nav">
    ${brand()}
    <nav class="nav-main" aria-label="Library"><p class="nav-title">LIBRARY</p>${links(nav)}</nav>
    <nav class="nav-account" aria-label="Account"><p class="nav-title">PREFERENCES</p>${links([['/settings','Settings','settings'],['/profile','Profile','user'],...(ctx.user?.role==='admin'?[['/admin','Admin','shield']]:[])])}</nav>
    <div class="side-foot">
      <a href="/profile" class="side-user" aria-label="Account profile"><span class="avatar">${ctx.user?initial(ctx.user):i('user',18)}</span>
        <span><strong>${e(ctx.user?.name||'Guest reader')}</strong><small>${ctx.user?'Your account':'Sign in to sync'}</small></span>${i('right',15,'side-chevron')}</a>
    </div>
  </aside>`;
}
function topbar(ctx){
  return `<header class="topbar"><button type="button" class="icon-btn mobile-menu" data-action="menu" aria-label="Open navigation" aria-controls="side-nav" aria-expanded="false">${i('menu',21)}</button>
    <form class="search" action="/discover" role="search" autocomplete="off">${i('search',20)}
      <input name="q" placeholder="Search novels, authors, or genres…" aria-label="Search novels, authors, or genres" value="${e(ctx.query||'')}" data-search aria-controls="suggestions" aria-autocomplete="list">
      <kbd>/</kbd><div id="suggestions" class="suggestions" hidden></div>
    </form>
    <div class="top-actions">${iconLink('bell','Notifications','/notifications','bell-link'+(ctx.unread?' unread':''))}
      <a class="avatar top-avatar" href="/profile" aria-label="Profile">${ctx.user?initial(ctx.user):i('user',19)}</a></div></header>`;
}
export function layout(ctx,{title,description,content,right='',reader=false,noindex=false,canonical='',structured}){
  const full=title==='Home'?'Inkveil · A home for web fiction':title+' · Inkveil';
  const safeCanonical=canonical && ctx.base+canonical;
  const ld=structured ? `<script type="application/ld+json">${JSON.stringify(structured).replace(/</g,'\\u003c')}</script>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${e(full)}</title><meta name="description" content="${e(description||'Discover, save and read authorised web fiction in English.') }">
    ${noindex?'<meta name="robots" content="noindex,follow">':''}${safeCanonical?`<link rel="canonical" href="${e(safeCanonical)}">`:''}
    <meta name="theme-color" content="#f8f7f2"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
    <link rel="preload" href="/assets/dm-sans.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/app.js"></script>${ld}</head>
    <body data-signed="${Boolean(ctx.user)}" data-page="${e(ctx.path)}"><a class="skip" href="#main">Skip to content</a>
    ${reader ? content : `<div class="shell ${right?'has-aside':''}">${sidebar(ctx)}<div class="workspace">${topbar(ctx)}<div class="workspace-body"><main id="main" class="main-content">${content}</main>${right?`<aside class="right-rail" aria-label="Reading room">${right}</aside>`:''}</div><footer class="footer"><span>Inkveil</span><a href="/rights">Sources &amp; rights</a></footer></div></div>`}
    <div class="toast" role="status" aria-live="polite" hidden></div></body></html>`;
}
function genrePills(genres){
  return genres.map(genre=>`<a class="pill" href="/discover?genre=${encodeURIComponent(genre)}">${e(genre)}</a>`).join('');
}
function bookCard(book) {
  return `<article class="book-card"><a class="book-art" href="${slugPath(book)}" aria-label="${e(book.title)} details">${cover(book)}
    ${book.status==='Completed'?'<span class="cover-badge">Complete</span>':''}</a>
    <a class="book-title" href="${slugPath(book)}">${e(book.title)}</a>
    <p class="book-meta"><span>${e(book.genres[0]||languageName(book.language))}</span>${book.rating?`<span class="book-rating">${i('star',13)} ${e(book.rating.toFixed(1))}</span>`:`<span>${book.chapter_count} ch</span>`}</p></article>`;
}
const shelfGrid=books=>`<div class="books-grid">${books.map(bookCard).join('')}</div>`;
function chapterRow(row,mode='updates'){
  const book=novelFromRow(row);
  return `<a class="chapter-row" href="${chapterPath(book,row)}${mode==='bookmark'?'#at='+Number(row.position).toFixed(4):''}">${cover(book,'thumb')}<span class="row-copy">
    <strong>${e(book.title)}</strong><small>Ch. ${row.ordinal} · ${e(row.title)}</small>
    </span><span class="row-date">${mode==='updates'?e(since(row.published)):e(since(row.updated))}</span>${i('right',16)}</a>`;
}
function continueCard(row){
  const book=novelFromRow(row);
  return `<a class="continue-card" href="${chapterPath(book,row)}">${cover(book,'continue-cover')}<div><strong>${e(book.title)}</strong>
    <small>${row.position===null?'Chapter '+row.ordinal+' · '+e(row.title):progressMeta(row)}</small>
    ${row.position===null?`<span class="continue-cta">Start reading ${i('right',13)}</span>`:`<progress value="${row.position}" max="1" aria-label="Reading progress"></progress>`}
    </div><span class="continue-arrow">${i('right',17)}</span></a>`;
}
function panel(ctx, data){
  const trend=data.trending.slice(0,4);
  const dayCount=data.days.reduce((a,b)=>a+Number(b.count>0),0);
  const max=Math.max(1,...data.days.map(day=>day.count));
  return `<div class="rail-head"><div class="rail-symbol">${i('book',21)}</div><div><h2>Reading room</h2><p>Your library at a glance</p></div></div>
    <section class="activity-panel"><div class="rail-section-title"><span class="rail-icon">${i('chart',17)}</span><h3>Reading activity</h3></div>
      <div class="activity-number"><strong data-activity-count>${dayCount}</strong> <span>${dayCount===1?'day':'days'} active this week</span></div>
      <div class="activity-chart" data-activity-chart>${data.days.map((d,j)=>`<div title="${d.label} · ${d.count} chapters"><span class="activity-track"><span class="bar level-${Math.max(d.count?1:0,Math.round(6*d.count/max))}"></span></span><small>${d.label}</small></div>`).join('')}</div>
      <a class="text-link small" href="/history">View reading history ${i('right',14)}</a>
    </section>
    <section class="rail-section"><div class="rail-section-title"><span class="rail-icon peach">${i('trend',17)}</span><h3>Trending now</h3></div>
      ${trend.length?`<div class="trending-list">${trend.map((book,idx)=>`<a href="${slugPath(book)}" class="trend-item"><span class="rank">${String(idx+1).padStart(2,'0')}</span>${cover(book,'trend-cover')}<span class="trend-copy"><strong>${e(book.title)}</strong><small>${e(book.genres[0]||languageName(book.language))} · ${book.chapter_count} ch</small></span></a>`).join('')}</div>`:'<p class="muted">Published novels will appear here.</p>'}
      <a class="text-link small" href="/discover?sort=trending">Explore trending ${i('right',14)}</a>
    </section>
    ${data.pick?`<a href="${slugPath(data.pick)}" class="editorial"><span class="editorial-label">${i('sparkle',17)} ${data.personalized?'A PICK FOR YOU':'EDITOR’S PICK'}</span><strong>${e(data.pick.title)}</strong><span>${e(data.pick.summary.slice(0,130))}</span><small>Discover the story ${i('right',14)}</small></a>`:''}
    ${ctx.user?'<a class="text-link small rail-notifications" href="/notifications">Chapter notifications</a>':''}`;
}
export function home(ctx,data){
  const hero=data.featured, isJade=hero?.slug==='the-jade-sovereign';
  const fallback=data.popular.slice(0,2).filter(book=>book.first_chapter).map(book=>({slug:book.slug,novel_title:book.title,cover:book.cover,ordinal:book.first_chapter,title:'First chapter',position:null}));
  const cards=data.progress.length?data.progress:fallback;
  const enabled=key=>data.sections[key]!==false;
  const feature=hero?`<section class="hero ${isJade?'jade-hero':''}">${!isJade&&imageUrl(hero.cover)?`<img class="hero-cover" src="${e(imageUrl(hero.cover))}" alt="" fetchpriority="high">`:''}
    <div class="hero-copy"><span class="hero-label">${i('sparkle',14)} FEATURED NOVEL</span>
    <h2>${e(hero.title)}</h2><p>${e(hero.summary.slice(0,200))}</p><div class="hero-actions">
    ${hero.first_chapter?btn('Start reading',chapterPath(hero,{ordinal:hero.first_chapter}),'book','cream'):''}
    ${btn('Novel details',slugPath(hero),null,'hero-secondary')}</div></div></section>`:
    `<section class="hero empty-hero"><div class="hero-copy"><h2>Find your next story.</h2><p>Explore the library as new chapters are published.</p>${btn('Browse the library','/discover','discover','cream')}</div></section>`;
  const notes=data.showDemo?`<p class="demo-note">${i('info',15)} Original sample fiction is included in this library.</p>`:'';
  return layout(ctx,{title:'Home',canonical:'/',right:panel(ctx,data),content:`
    <div class="welcome"><div><p class="eyebrow">THE DIGITAL LIBRARY</p><h1>${ctx.user?'Welcome, '+e(ctx.user.name.split(' ')[0])+'.':'A home for your next story.'}</h1><p>Discover beautifully told stories from around the world.</p></div><span class="welcome-icon">${i('sparkle',26)}</span></div>
    ${feature}
    ${enabled('continue')?`<section class="content-section" data-continue>${sectionHeading('Continue reading','/history','Reading history')}
      <div class="continue-grid" data-continue-items>${cards.length?cards.map(continueCard).join(''):'<p class="muted">Start a chapter to pick it up here later.</p>'}</div></section>`: ''}
    ${enabled('popular')?`<section class="content-section">${sectionHeading('Popular novels','/discover?sort=popular')}
      ${data.popular.length?shelfGrid(data.popular):empty('The shelves are ready','Published novels will appear here.','/discover','Discover')}</section>`:''}
    ${enabled('genres')&&data.genres.length?`<section class="content-section">${sectionHeading('Explore by genre','/discover','Browse genres')}<div class="genre-grid">${data.genres.slice(0,8).map((genre,idx)=>`<a href="/discover?genre=${encodeURIComponent(genre)}" class="genre-card tint-${idx%4}">${i(['leaf','sparkle','discover','moon'][idx%4],21)}${e(genre)}</a>`).join('')}</div></section>`:''}
    ${enabled('updates')&&data.latest.length?`<section class="content-section">${sectionHeading('Latest chapter updates','/updates')}<div class="chapter-list">${data.latest.map(row=>chapterRow(row)).join('')}</div></section>`:''}
    ${enabled('newly')&&data.newly.length?`<section class="content-section">${sectionHeading('Newly added','/discover?sort=newest')}${shelfGrid(data.newly)}</section>`:''}
    ${enabled('completed')&&data.completed.length?`<section class="content-section">${sectionHeading('Recently completed','/discover?status=Completed')}${shelfGrid(data.completed)}</section>`:''}
    ${notes}`});
}
function pageTitle(title,text,tag='LIBRARY'){
  return `<div class="page-title"><p class="eyebrow">${e(tag)}</p><h1>${e(title)}</h1><p>${e(text)}</p></div>`;
}
const sortOptions={latest:'Latest update',popular:'Popularity',trending:'Trending',rating:'Rating',chapters:'Chapter count',newest:'Recently added',title:'Title A–Z'};
const statusOptions=['Ongoing','Completed','Hiatus'];
export function discover(ctx,d){
  const f=d.filters;
  const pagination=page=>{const url=new URL(ctx.url);url.searchParams.set('page',page);return '/discover'+url.search;};
  return layout(ctx,{title:'Discover',canonical:'/discover',content:pageTitle('Discover novels','Find a new world to get lost in.')+`
    ${d.genres.length?`<div class="genre-pills"><a class="pill ${!f.genre?'selected':''}" href="/discover">All genres</a>${genrePills(d.genres)}</div>`:''}
    <form action="/discover" class="filter-panel">
      <label>Search<input name="q" value="${e(f.q||'')}" placeholder="Title, author or tag"></label>
      <label>Genre<select name="genre">${opt('','All genres',f.genre)}${d.genres.map(g=>opt(g,g,f.genre)).join('')}</select></label>
      <label>Language<select name="language">${opt('','All languages',f.language)}${Object.entries(LANGUAGES).map(([v,l])=>opt(v,l,f.language)).join('')}</select></label>
      <label>Status<select name="status">${opt('','Any status',f.status)}${statusOptions.map(st=>opt(st,st,f.status)).join('')}</select></label>
      <label>Rating<select name="rating">${opt('','Any rating',f.rating)}${[3,4,4.5,5].map(n=>opt(n,n+' and up',f.rating)).join('')}</select></label>
      <label>Chapters<select name="chapters">${opt('','Any count',f.chapters)}${[5,25,100,500].map(n=>opt(n,n+' or more',f.chapters)).join('')}</select></label>
      <label>Updated<select name="recent">${opt('','Any time',f.recent)}${[7,30,90].map(n=>opt(n,'Last '+n+' days',f.recent)).join('')}</select></label>
      <label>Sort by<select name="sort">${Object.entries(sortOptions).map(([v,l])=>opt(v,l,f.sort)).join('')}</select></label>
      <button class="btn primary" type="submit">${i('filter',16)} Apply filters</button><a class="btn soft" href="/discover">Clear</a></form>
    <section class="content-section">${sectionHeading(f.q?'Results for “'+f.q+'”':'Browse the catalogue')}
    ${d.books.length?shelfGrid(d.books):empty('No novels found','Try a different title, language or genre.','/discover','Clear filters')}</section>
    <nav class="pagination" aria-label="Results pages">${d.page>1?btn('Previous',pagination(d.page-1),null,'soft'):''}${d.more?btn('Next page',pagination(d.page+1),null,'soft'):''}</nav>`});
}

function reviewBlock(ctx,d){
  return `<section class="content-section" id="reviews">${sectionHeading('Ratings and reviews')}
    ${d.reviews.length?d.reviews.map(r=>`<article class="review"><span class="avatar">${e(r.name[0])}</span><div><strong>${e(r.name)}</strong>
    <span class="review-rating">${i('star',15)} ${r.rating}/5</span><p>${e(r.body)}</p><small>${e(when(r.created))}</small></div></article>`).join(''):'<p class="muted">No reader reviews yet.</p>'}
    ${ctx.user?`<form class="form-card" data-api="/api/reviews"><input type="hidden" name="novel" value="${e(d.book.slug)}">
    <label>Your rating<select name="rating" required>${[5,4,3,2,1].map(n=>opt(n,n+' / 5',d.myReview?.rating??5)).join('')}</select></label>
    <label>Your review<textarea name="body" maxlength="2000" rows="3">${e(d.myReview?.body||'')}</textarea></label><button class="btn primary">Save review</button></form>`:
    `<p class="muted"><a class="text-link" href="/login?next=${slugPath(d.book)}%23reviews">Sign in</a> to leave a review.</p>`}</section>`;
}
export function novel(ctx,d){
  const book=d.book;
  const bookPath=slugPath(book);
  const attribution=cleanUrl(book.source_url);
  return layout(ctx,{title:book.title,canonical:bookPath,description:book.summary,noindex:Boolean(book.demo||!book.first_chapter),
    structured:{'@context':'https://schema.org','@type':'Book',name:book.title,author:{'@type':'Person',name:book.author},inLanguage:'en',description:book.summary,url:ctx.base+bookPath},
    content:`<a class="back-link" href="/discover">${i('left',17)} Discover</a><div class="novel-header">${cover(book,'novel-cover')}
    <div class="novel-copy"><div class="genre-pills">${genrePills(book.genres)}</div><h1>${e(book.title)}</h1>
    ${book.original&&book.original!==book.title?`<p class="original-title" lang="${e(book.language)}">${e(book.original)}</p>`:''}
    <p class="byline">By ${e(book.author)} ${book.demo?'· Sample fiction':''}</p>
    <p class="novel-blurb">${e(book.summary||'')}</p>
    <div class="novel-stats"><span>${i('book',17)} ${book.chapter_count} published chapter${book.chapter_count===1?'':'s'}</span>
    <span>${i('globe',17)} ${e(languageName(book.language))}</span><span>${i('layers',17)} ${e(book.status)}</span>
    ${book.rating?`<span>${i('star',17)} ${book.rating} (${book.rating_count})</span>`:''}</div>
    <div class="button-row">
    ${book.first_chapter?btn('Start reading',chapterPath(book,{ordinal:book.first_chapter}),'book','primary'):''}
    ${d.progress?btn('Continue reading',chapterPath(book,d.progress),null,'soft'):`<a class="btn soft" data-novel-continue="${e(book.slug)}" hidden>Continue reading</a>`}
    <button class="btn soft" data-action="library" data-book="${e(book.slug)}" aria-pressed="${Boolean(d.saved?.status)}">${i('plus',17)} <span>${d.saved?.status?'In library':'Add to library'}</span></button>
    <button class="icon-btn favorite" data-action="favorite" data-book="${e(book.slug)}" aria-label="Favourite" title="Favourite" aria-pressed="${Boolean(d.saved?.favorite)}">${i('heart',20)}</button>
    <button class="icon-btn" data-action="follow" data-book="${e(book.slug)}" aria-label="Follow chapter updates" title="Follow chapter updates" aria-pressed="${Boolean(d.saved?.following)}">${i('bell',19)}</button></div>
    ${ctx.user?`<label class="shelf-picker">Reading list<select data-shelf="${e(book.slug)}">${opt('','Choose a list',d.saved?.status)}${shelves.map(v=>opt(v,v,d.saved?.status)).join('')}</select></label>`:''}</div></div>
    <section class="content-section detail-panel">${sectionHeading('About this novel')}
    <dl class="details"><div><dt>Original language</dt><dd>${e(languageName(book.language))}</dd></div><div><dt>Publication</dt><dd>${e(book.status)}</dd></div>
    <div><dt>English chapters</dt><dd>${book.chapter_count} of ${book.source_count}</dd></div><div><dt>Latest update</dt><dd>${book.chapter_count?e(when(book.updated)):'Awaiting publication'}</dd></div>
    ${book.aliases.length?`<div><dt>Alternative titles</dt><dd>${e(book.aliases.join(', '))}</dd></div>`:''}
    ${book.tags.length?`<div><dt>Tags</dt><dd>${e(book.tags.join(', '))}</dd></div>`:''}
    <div><dt>Original source</dt><dd>${attribution?`<a class="text-link" href="${e(attribution)}" rel="noopener noreferrer">${e(new URL(attribution).hostname)} ${i('external',14)}</a>`:'Inkveil original'}</dd></div>
    <div><dt>Rights</dt><dd>${e(book.rights)}</dd></div></dl></section>
    <section class="content-section" id="chapters">${sectionHeading('Chapter directory')}
    ${chapterDirectory(book,d.chapters,d.directoryMore,d.directoryPage)}
    </section>${reviewBlock(ctx,d)}
    ${d.related.length?`<section class="content-section">${sectionHeading('You might also like','/discover')}${shelfGrid(d.related)}</section>`:''}`});
}
function chapterDirectory(book,chapters,more,page=1){
  return `<div class="directory">
    <label class="inline-search">${i('search',17)}<input type="search" placeholder="Search chapter number or title" data-chapter-search="${e(book.slug)}" aria-label="Search chapter number or title"></label>
    <div data-chapter-results>${chapters.map(ch=>`<a href="${chapterPath(book,ch)}" class="directory-row"><span class="chapter-index">${ch.ordinal}</span><strong>${e(ch.title)}</strong><small>${e(when(ch.published))}</small>${i('right',16)}</a>`).join('')||'<p class="muted">No chapters published yet.</p>'}</div>
    <nav class="pagination" aria-label="Chapter pages">${page>1?btn('Previous',slugPath(book)+'?page='+(page-1)+'#chapters',null,'soft'):''}${more?btn('More chapters',slugPath(book)+'?page='+(page+1)+'#chapters',null,'soft'):''}</nav></div>`;
}
function formatBlock(block){
  const tags={i:'em',b:'strong'}, open=[];
  const tagged=e(block.text).replace(/⟪(\/?)([ib])⟫/g,(_match,close,kind)=>{
    const name=tags[kind];
    if(!close){open.push(name);return '<'+name+'>';}
    if(open.at(-1)!==name)return '';
    open.pop();
    return '</'+name+'>';
  }).replace(/\n/g,'<br>')+open.reverse().map(name=>'</'+name+'>').join('');
  if(block.kind==='break') return '<hr class="scene-break" aria-label="Scene break">';
  const tag={quote:'blockquote',heading:'h2'}[block.kind]||'p';
  return '<'+tag+'>'+tagged+'</'+tag+'>';
}
export function prefsFields(prefs={}){
  return `<label>Theme<select name="theme">${['light','sepia','dark'].map(v=>opt(v,v[0].toUpperCase()+v.slice(1),prefs.theme||'light')).join('')}</select></label>
  <label>Typeface<select name="font">${opt('serif','Literary serif',prefs.font||'serif')}${opt('sans','Modern sans',prefs.font)}${opt('system','System serif',prefs.font)}</select></label>
  <label>Text size <output data-output="size">${prefs.size||21} px</output><input type="range" name="size" min="16" max="32" value="${prefs.size||21}"></label>
  <label>Line spacing <output data-output="spacing">${prefs.spacing||1.8}</output><input type="range" name="spacing" min="1.3" max="2.4" step="0.1" value="${prefs.spacing||1.8}"></label>
  <label>Reading width <output data-output="width">${prefs.width||720} px</output><input type="range" name="width" min="480" max="980" step="20" value="${prefs.width||720}"></label>`;
}
export function reader(ctx,d){
  const {book,chapter,prev,next}=d;
  const path=chapterPath(book,chapter);
  const navigation=`<div class="reader-nav">${prev?btn('Previous chapter',chapterPath(book,prev),null,'soft previous'):''}
    ${btn('Chapter directory',slugPath(book)+'#chapters',null,'soft directory-btn')}${next?btn('Next chapter',chapterPath(book,next),null,'primary next'):''}</div>`;
  const reportFields=`<input type="hidden" name="kind" value="translation"><input type="hidden" name="chapter" value="${e(chapter.id)}">
    <label>What needs attention?<textarea name="details" required maxlength="2000" rows="4" placeholder="Describe the issue and the relevant passage."></textarea></label>`;
  return layout(ctx,{title:chapter.title+' · '+book.title,description:book.summary,canonical:path,noindex:Boolean(book.demo),reader:true,
    structured:{'@context':'https://schema.org','@type':'Chapter',name:chapter.title,position:chapter.ordinal,isPartOf:{'@type':'Book',name:book.title},inLanguage:'en'},
    content:`<div class="reader-shell" data-reader data-chapter="${e(chapter.id)}" data-ordinal="${chapter.ordinal}" data-book="${e(book.slug)}"
      data-title="${e(book.title)}" data-cover="${e(imageUrl(book.cover))}" data-chapter-title="${e(chapter.title)}" data-position="${d.position??0}">
      <header class="reader-top">${brand()}<a class="reader-book-link" href="${slugPath(book)}">${i('left',15)}${e(book.title)}</a>
        <div class="reader-tools">
        <button class="icon-btn" data-dialog="chapter-dialog" aria-label="Select chapter" title="Select chapter">${i('list',20)}</button>
        <button class="icon-btn" data-dialog="reader-settings" aria-label="Reading appearance" title="Reading appearance"><span class="aa">Aa</span></button>
        <button class="icon-btn" data-action="bookmark" aria-pressed="${Boolean(d.bookmarked)}" aria-label="Bookmark chapter" title="Bookmark chapter">${i('bookmark',20)}</button>
        <button class="icon-btn" data-action="focus" aria-label="Toggle focus mode" aria-pressed="false" title="Focus mode">${i('maximize',18)}</button></div>
      </header><div class="reader-meter"><progress max="1" value="0" aria-label="Chapter reading progress"></progress></div>
      <main id="main" class="reading-main">
        <div class="chapter-heading"><p class="eyebrow">CHAPTER ${chapter.ordinal}</p><h1>${e(chapter.title)}</h1><p>${e(book.title)}${book.demo?' · Sample fiction':''}</p></div>
        <article class="chapter-text">${d.blocks.map(formatBlock).join('')}</article>
        <div class="chapter-end">${i('sparkle',20)}</div>
        ${navigation}
        <div class="report-row"><button class="text-button" data-dialog="report-dialog">${i('flag',17)} Report translation issue</button><span>Use the arrow keys to change chapters.</span></div>
        ${d.commentsEnabled?`<section class="reader-comments">${sectionHeading('Chapter discussion')}
          ${d.comments.map(c=>`<article class="review"><span class="avatar">${e(c.name[0])}</span><div><strong>${e(c.name)}</strong><p>${e(c.body)}</p><small>${e(when(c.created))}</small></div></article>`).join('')}
          ${ctx.user?`<form class="form-card" data-api="/api/comments"><input type="hidden" name="chapter" value="${e(chapter.id)}"><label>Your comment<textarea name="body" maxlength="2000" required rows="3"></textarea></label><button class="btn primary">Post comment</button></form>`:`<p class="muted"><a class="text-link" href="/login?next=${path}">Sign in</a> to join the discussion.</p>`}</section>`:''}
      </main>
      <dialog id="chapter-dialog"><div class="dialog-head"><h2>Find a chapter</h2><button class="icon-btn" data-close-dialog aria-label="Close">${i('close')}</button></div>${chapterDirectory(book,d.directory,false)}</dialog>
      <dialog id="reader-settings"><div class="dialog-head"><h2>Reading appearance</h2><button class="icon-btn" data-close-dialog aria-label="Close">${i('close')}</button></div>
        <form class="form-stack" data-preferences>${prefsFields(d.prefs)}<button type="button" class="btn primary" data-close-dialog>Done</button></form></dialog>
      <dialog id="report-dialog"><div class="dialog-head"><h2>Report an issue</h2><button class="icon-btn" data-close-dialog aria-label="Close">${i('close')}</button></div>
        <form class="form-stack" data-api="/api/reports" data-no-reload>${reportFields}<button class="btn primary">Send report</button></form></dialog>
    </div>`});
}
export function personal(ctx,d){
  const pages={
    '/history':['Reading history','Return to chapters you’ve opened.'],
    '/bookmarks':['Bookmarks','Jump back to the places you saved.'],
    '/library':['My library','Stories you’ve saved and lists you’re building.'],
    '/updates':['Latest updates','The most recently published chapters.'],
    '/notifications':['Notifications','New chapters from the novels you follow.']
  };
  const [title,copy]=pages[ctx.path];
  const library=ctx.path==='/library', history=ctx.path==='/history', bookmarks=ctx.path==='/bookmarks', notifications=ctx.path==='/notifications';
  const guestMarkup=`<div data-guest-rows="${library?'library':history?'progress':'bookmarks'}">${empty(library?'Your shelves are empty':history?'No chapters opened yet':'No bookmarks yet',
    library?'Save a novel to find it here.':history?'Open a chapter and Inkveil will remember your place on this device.':'Bookmark a chapter from its reading toolbar.','/discover','Explore novels')}</div>`;
  const rows=d.rows.length?`<div class="chapter-list">${d.rows.map(row=>chapterRow(row,bookmarks?'bookmark':history?'progress':'updates')).join('')}</div>`:
    empty(notifications?'You’re all caught up':'Nothing here yet',notifications?'Follow a novel to hear when a new chapter is published.':'Browse the library to find something to read.','/discover','Discover novels');
  const lib=`<div class="genre-pills">${['All','Favourites',...shelves].map(name=>`<a class="pill ${d.filter===name?'selected':''}" href="/library?list=${encodeURIComponent(name)}">${e(name)}</a>`).join('')}</div>`;
  return layout(ctx,{title,noindex:ctx.path!=='/updates',canonical:ctx.path,content:pageTitle(title,copy)+
    (library?lib:'')+((library||history||bookmarks)&&!ctx.user?guestMarkup:library?(d.books.length?shelfGrid(d.books):empty('No novels on this shelf','Add novels from the catalogue to build your library.','/discover','Discover novels')):rows)+
    (notifications&&d.unread?`<form class="content-section" data-api="/api/notifications/read"><button class="btn soft">${i('check',17)} Mark all read</button></form>`:'')+
    (!ctx.user&&notifications?btn('Sign in','/login?next=/notifications','user','primary'):'')+
    (d.more?`<div class="pagination">${btn('Older chapters','/updates?page='+(d.page+1),null,'soft')}</div>`:'')});
}
export function account(ctx,d={}){
  if(ctx.path==='/settings') return layout(ctx,{title:'Settings',noindex:true,content:pageTitle('Reading settings','Set the defaults for every chapter you open.','PREFERENCES')+`
    <form class="form-card form-stack" data-preferences>${prefsFields(d.prefs)}<p class="muted">${ctx.user?'Preferences follow your account across devices.':'Preferences are saved on this device.'}</p></form>`});
  if(ctx.user) return layout(ctx,{title:'Profile',noindex:true,content:pageTitle('Your profile','Manage your Inkveil account.','ACCOUNT')+`
    <div class="form-card"><div class="profile-head"><span class="avatar large">${initial(ctx.user)}</span><div><h2>${e(ctx.user.name)}</h2><p>${e(ctx.user.email)}</p></div></div>
    <div class="button-row">${btn('My library','/library','library','soft')}${ctx.user.role==='admin'?btn('Admin dashboard','/admin','shield','soft'):''}</div>
    ${ctx.user.sitesOwner
      ? `<div class="signout"><a class="btn soft" href="/signout-with-chatgpt?return_to=%2F" target="_top">${i('logout',17)} Sign out of ChatGPT</a></div>`
      : `<form data-api="/api/logout" data-go="/" class="signout"><button class="btn soft">${i('logout',17)} Sign out</button></form>`}</div>
    <form class="form-card form-stack" data-api="/api/profile"><h2>Display name</h2><label>Name<input name="name" required maxlength="80" value="${e(ctx.user.name)}"></label><button class="btn primary">Save changes</button></form>`});
  const register=ctx.path==='/register', next=e(d.next||'/');
  return layout(ctx,{title:register?'Create an account':'Sign in',noindex:true,content:
    pageTitle(register?'Make Inkveil yours.':'Welcome back.',register?'Keep your library, bookmarks and reading place together.':'Sign in to sync your library and reading progress.','ACCOUNT')+`
    <form class="form-card form-stack auth-form" data-api="/api/${register?'register':'login'}" data-go="${next}">
    ${register?'<label>Display name<input name="name" autocomplete="nickname" maxlength="80" required></label>':''}
    <label>Email address<input type="email" name="email" autocomplete="email" maxlength="254" required></label>
    <label>Password<input type="password" name="password" autocomplete="${register?'new-password':'current-password'}" minlength="${register?12:1}" maxlength="256" required>${register?'<small>Use at least 12 characters.</small>':''}</label>
    <button class="btn primary">${register?'Create account':'Sign in'}</button>
    <p class="muted">${register?'Already have an account?':'New to Inkveil?'} <a href="/${register?'login':'register'}?next=${encodeURIComponent(d.next||'/')}" class="text-link">${register?'Sign in':'Create an account'}</a></p></form>`});
}
export function rights(ctx){
  return layout(ctx,{title:'Sources and rights',canonical:'/rights',content:pageTitle('Sources and rights','Licensing, attribution and content removal.','ABOUT INKVEIL')+`
  <div class="form-card"><h2>Authorised fiction</h2><p>Novel pages list the original author and source, along with the recorded rights. Sample works are labelled on their novel and chapter pages.</p></div>
  <form class="form-card form-stack" data-api="/api/reports" data-no-reload><h2>Request content removal</h2><input type="hidden" name="kind" value="rights">
  <label>Contact email<input name="contact" type="email" maxlength="254" required></label><label>Details<textarea name="details" maxlength="2000" required rows="5" placeholder="Include the Inkveil URL, your relationship to the work and the reason for removal."></textarea></label>
  <button class="btn primary">Send request</button></form>`});
}
export function errorPage(ctx,error){
  const title=error.status===404?'Page not found':error.status===403?'Access restricted':'Something went wrong';
  return layout(ctx,{title,noindex:true,content:pageTitle(title,error.message,'INKVEIL')+btn('Return to the library','/','home','primary')});
}
