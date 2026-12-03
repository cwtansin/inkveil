const $=(selector, root=document)=>root.querySelector(selector);
const $$=(selector, root=document)=>[...root.querySelectorAll(selector)];
const signed=document.body.dataset.signed==='true';
const readLocal=(key,fallback={})=>{
  try{return JSON.parse(localStorage.getItem('inkveil.'+key)) ?? fallback;}
  catch{return fallback;}
};
const writeLocal=(key,value)=>{
  try{localStorage.setItem('inkveil.'+key,JSON.stringify(value));}
  catch{}
};
const safeImage=value=>{
  if(/^\/(?:assets\/[\w.-]+|media\/[a-f0-9-]{36}\.webp)$/.test(value||'')) return value;
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)?url.href:'';}catch{return '';}
};
const bookLink=slug=>'/novel/'+encodeURIComponent(slug);
const chapterLink=(slug,ordinal)=>bookLink(slug)+'/chapter/'+Number(ordinal);
const html=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let toastTimer;
function toast(message,error=false){
  const box=$('.toast');
  if(!box)return;
  box.textContent=message;
  box.classList.toggle('error',error);
  box.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{box.hidden=true;},4200);
}
async function api(path,data,options={}){
  const response=await fetch(path,{method:data===undefined?'GET':'POST',credentials:'same-origin',
    ...options,...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.error||'The request failed. Try again.');
  return result;
}
function debounce(fn,delay){
  let timer;
  return (...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),delay);};
}
document.addEventListener('submit',async event=>{
  const form=event.target.closest('form[data-api]');
  if(!form)return;
  event.preventDefault();
  if(form.dataset.busy)return;
  const data=Object.fromEntries(new FormData(form,event.submitter));
  const controls=$$('button[type=submit],button:not([type])',form);
  const inlineError=$('[data-form-error]',form);
  const isImport=form.dataset.api==='/api/admin/import/preview';
  const preview=isImport?$('#import-preview'):null;
  const submit=event.submitter;
  const buttonLabel=submit?.textContent;
  try{
    if(inlineError)inlineError.hidden=true;
    if(preview)preview.hidden=true;
    if(isImport&&submit)submit.textContent='Finding chapters…';
    form.dataset.busy='1';controls.forEach(button=>{button.disabled=true;});
    const result=await api(form.dataset.api,data);
    if(form.dataset.go || result.redirect) {location.assign(form.dataset.go||result.redirect);return;}
    if(preview){
      const p=preview;
      $('.preview-title',p).textContent=result.title;
      $('.preview-summary',p).textContent=result.summary;
      $('.preview-meta',p).textContent=[result.author,result.language,result.source,result.rights,result.chapters.length+' chapters'].filter(Boolean).join(' · ');
      $('[name=ticket]',p).value=result.ticket;
      $('[name=title]',p).value=result.title;
      $('.preview-issues',p).textContent=result.issues.join(' ');
      const list=$('.preview-chapters',p);
      list.replaceChildren(...result.chapters.map(ch=>{
        const li=document.createElement('li');li.textContent=ch.ordinal+' · '+ch.title;return li;
      }));
      p.hidden=false;
      p.scrollIntoView({block:'nearest'});
      return;
    }
    if(Object.hasOwn(form.dataset,'noReload')){
      const dialog=form.closest('dialog');
      if(dialog)dialog.close();
      form.reset();
      toast(result.message||'Saved.');
    }else location.reload();
  }catch(error){
    if(inlineError){inlineError.textContent=error.message;inlineError.hidden=false;}
    else toast(error.message,true);
  }finally{
    if(isImport&&submit)submit.textContent=buttonLabel;
    delete form.dataset.busy;
    controls.forEach(button=>{button.disabled=false;});
  }
});
document.addEventListener('change',async event=>{
  const input=event.target;
  if(!input.matches('[data-chapter-file]'))return;
  const file=input.files?.[0];
  if(!file)return;
  const form=input.closest('form');
  const error=$('[data-form-error]',form);
  try{
    if(file.size>350000)throw new Error('Choose a .txt file for a single chapter.');
    $('[name=text]',form).value=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    error.hidden=true;
  }catch(cause){
    error.textContent=cause instanceof TypeError?'Save the file as UTF-8 text and choose it again.':cause.message;
    error.hidden=false;
  }finally{input.value='';}
});
const search=$('[data-search]'), suggestions=$('#suggestions');
if(search && suggestions){
  let version=0;
  search.addEventListener('input',debounce(async()=>{
    const value=search.value.trim(), iteration=++version;
    if(value.length<2){suggestions.hidden=true;return;}
    try{
      const results=await api('/api/search?q='+encodeURIComponent(value));
      if(iteration!==version || value!==search.value.trim())return;
      suggestions.innerHTML=results.books.map(book=>`<a class="suggestion" href="${bookLink(book.slug)}"><span>${html(book.title)}</span><small>${html(book.author)}</small></a>`).join('')+
        '<a class="suggestion" href="/discover?q='+encodeURIComponent(value)+'">See all search results</a>';
      suggestions.hidden=false;
    }catch{suggestions.hidden=true;}
  },220));
  search.addEventListener('keydown',event=>{
    if(event.key==='ArrowDown' && !suggestions.hidden){event.preventDefault();$('.suggestion',suggestions)?.focus();}
  });
  suggestions.addEventListener('keydown',event=>{
    const links=$$('.suggestion',suggestions), idx=links.indexOf(document.activeElement);
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();(links[idx+(event.key==='ArrowDown'?1:-1)]||search).focus();}
  });
  document.addEventListener('click',event=>{if(!event.target.closest('.search'))suggestions.hidden=true;});
}
document.addEventListener('keydown',event=>{
  const writing=['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)||event.target.isContentEditable;
  if(event.key==='/'&&!writing&&search&&!$('dialog[open]')){event.preventDefault();search.focus();}
  if(event.key==='Escape'){
    if(suggestions&&!suggestions.hidden){suggestions.hidden=true;search.focus();}
    if(document.body.classList.contains('menu-open'))closeMenu();
  }
});
function closeMenu(){
  document.body.classList.remove('menu-open');
  $('[data-action=menu]')?.setAttribute('aria-expanded','false');
}
const reader=$('[data-reader]');
const position=()=>reader ? currentPosition() : 0;
function localRecord(data){
  const record=readLocal(data);
  const id=reader.dataset.chapter;
  return [record,id];
}
function readerRow(value){
  return {slug:reader.dataset.book,title:reader.dataset.title,ordinal:Number(reader.dataset.ordinal),
    chapterTitle:reader.dataset.chapterTitle,cover:reader.dataset.cover,position:value,updated:Date.now()};
}
function guestLibrary(slug,key,checked){
  const store=readLocal('library');
  const row=store[slug]||{slug,title:$('h1')?.textContent||slug,cover:$('.novel-cover img')?.getAttribute('src')||'',status:'',favorite:false,updated:Date.now()};
  row[key]=checked;
  row.updated=Date.now();
  store[slug]=row;
  writeLocal('library',store);
}
document.addEventListener('click',async event=>{
  const dialogButton=event.target.closest('[data-dialog]');
  if(dialogButton){document.getElementById(dialogButton.dataset.dialog)?.showModal();return;}
  const closeButton=event.target.closest('[data-close-dialog]');
  if(closeButton){closeButton.closest('dialog')?.close();return;}
  if(event.target.tagName==='DIALOG' && event.target.open){
    const rect=event.target.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)event.target.close();
  }
  if(document.body.classList.contains('menu-open')&&!event.target.closest('.sidebar,[data-action=menu]'))closeMenu();
  const button=event.target.closest('button[data-action]');
  if(!button)return;
  const action=button.dataset.action;
  if(action==='menu'){
    const open=document.body.classList.toggle('menu-open');button.setAttribute('aria-expanded',open);
    return;
  }
  if(action==='focus'){
    const focus=reader.classList.toggle('focus-reading');button.setAttribute('aria-pressed',focus);
    return;
  }
  const checked=button.getAttribute('aria-pressed')!=='true';
  try{
    if(action==='bookmark' && reader){
      if(signed)await api('/api/bookmarks',{chapter:reader.dataset.chapter,active:checked,position:position()});
      else{
        const [store,id]=localRecord('bookmarks');
        if(checked)store[id]=readerRow(position());else delete store[id];
        writeLocal('bookmarks',store);
      }
      toast(checked?'Bookmark saved.':'Bookmark removed.');
    }
    if(['library','favorite','follow'].includes(action)){
      const slug=button.dataset.book;
      if(!signed&&action==='follow'){location.assign('/login?next='+bookLink(slug));return;}
      const field={library:'status',favorite:'favorite',follow:'following'}[action];
      const value=action==='library'?(checked?'Reading':''):checked;
      if(signed)await api('/api/library',{novel:slug,[field]:value});else guestLibrary(slug,field,value);
      if(action==='library'){
        $('span',button).textContent=checked?'In library':'Add to library';
        const select=$('[data-shelf]');if(select)select.value=value;
      }
      toast(action==='follow'?(checked?'Chapter updates enabled.':'Chapter updates paused.'):'Library updated.');
    }
    button.setAttribute('aria-pressed',checked);
  }catch(error){toast(error.message,true);}
});
for(const select of $$('[data-shelf]')){
  select.addEventListener('change',async()=>{
    try{
      await api('/api/library',{novel:select.dataset.shelf,status:select.value});
      const library=$('[data-action=library]');
      library.setAttribute('aria-pressed',Boolean(select.value));
      $('span',library).textContent=select.value?'In library':'Add to library';
      toast('Reading list updated.');
    }catch(error){toast(error.message,true);}
  });
}
for(const input of $$('[data-chapter-search]')){
  const area=input.closest('.directory'), results=$('[data-chapter-results]',area), initial=results.innerHTML;
  const pagination=$('.pagination',area);
  let sequence=0;
  input.addEventListener('input',debounce(async()=>{
    const value=input.value.trim(), revision=++sequence;
    if(!value){results.innerHTML=initial;if(pagination)pagination.hidden=false;return;}
    try{
      const response=await api(bookLink(input.dataset.chapterSearch).replace('/novel/','/api/chapters/')+'?q='+encodeURIComponent(value));
      if(revision!==sequence || value!==input.value.trim())return;
      if(pagination) pagination.hidden=true;
      results.innerHTML=response.chapters.map(c=>`<a class="directory-row" href="${chapterLink(input.dataset.chapterSearch,c.ordinal)}"><span class="chapter-index">${Number(c.ordinal)}</span><strong>${html(c.title)}</strong></a>`).join('')||
        '<p class="muted">No matching chapters. Try a different search.</p>';
    }catch(error){toast(error.message,true);}
  },220));
}
const preferences=$('[data-preferences]');
function applyPrefs(values){
  if(!preferences)return;
  for(const [key,value] of Object.entries(values)){
    const input=preferences.elements.namedItem(key);
    if(input&&value!=null) input.value=value;
  }
  if(reader){
    reader.dataset.theme=preferences.theme?.value||'light';
    reader.dataset.font=preferences.font?.value||'serif';
    reader.style.setProperty('--read-size',preferences.elements.size.value+'px');
    reader.style.setProperty('--read-leading',preferences.elements.spacing.value);
    reader.style.setProperty('--read-width',preferences.elements.width.value+'px');
  }
  for(const output of $$('[data-output]',preferences))output.textContent=preferences.elements[output.dataset.output].value+(output.dataset.output==='spacing'?'':' px');
}
if(preferences){
  applyPrefs(signed?{}:readLocal('preferences'));
  const syncPrefs=debounce(values=>api('/api/preferences',values).catch(error=>toast(error.message,true)),350);
  preferences.addEventListener('input',()=>{
    const values=Object.fromEntries(new FormData(preferences));
    applyPrefs(values);
    if(signed)syncPrefs(values);else writeLocal('preferences',values);
  });
  preferences.addEventListener('submit',event=>event.preventDefault());
}
function readingRange(){
  const text=$('.chapter-text',reader);
  const top=Math.max(0,text.getBoundingClientRect().top+scrollY-105);
  const end=Math.max(top+1,text.getBoundingClientRect().bottom+scrollY-innerHeight+110);
  return { top,end };
}
function currentPosition(){
  const {top,end}=readingRange();
  return Math.max(0,Math.min(1,(scrollY-top)/(end-top)));
}
if(reader){
  const [store,id]=localRecord('progress');
  const saved=signed ? Number(reader.dataset.position) : (store[id]?.position||0);
  let restored=false, last=-1;
  function save(force=false){
    const value=currentPosition();
    if(!force&&Math.abs(last-value)<.008)return;
    last=value;
    if(signed) api('/api/progress',{chapter:id,position:value},{keepalive:true}).catch(()=>{});
    else{
      const [records]=localRecord('progress');
      records[id]=readerRow(value);
      const newest=Object.entries(records).sort((a,b)=>b[1].updated-a[1].updated).slice(0,200);
      writeLocal('progress',Object.fromEntries(newest));
    }
  }
  const meter=$('.reader-meter progress');
  const later=debounce(()=>{if(restored)save();},310);
  window.addEventListener('scroll',()=>{if(restored){meter.value=currentPosition();later();}},{passive:true});
  window.addEventListener('pagehide',()=>{if(restored)save(true);});
  const restore=()=>{
    if(restored)return;
    const {top,end}=readingRange();
    const mark=location.hash.match(/^#at=(0(?:\.\d+)?|1(?:\.0+)?)$/);
    const start=mark ? Number(mark[1]) : saved;
    if(start>0&&(!location.hash||mark)) window.scrollTo(0,top+start*(end-top));
    restored=true;meter.value=currentPosition();save(true);
  };
  if(document.fonts?.ready) document.fonts.ready.then(restore);
  else requestAnimationFrame(restore);
  if(!signed&&readLocal('bookmarks')[id])$('[data-action=bookmark]').setAttribute('aria-pressed','true');
  document.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.target.closest('input,select,textarea,button,[contenteditable]')||$('dialog[open]'))return;
    const link=event.key==='ArrowLeft'?$('.reader-nav .previous'):event.key==='ArrowRight'?$('.reader-nav .next'):null;
    if(link){event.preventDefault();location.assign(link.href);}
  });
}
const coverHtml=(record,cls)=>`<span class="cover ${cls}">${safeImage(record.cover)?`<img src="${html(safeImage(record.cover))}" alt="" width="360" height="482" loading="lazy">`:''}</span>`;
const byDate=(a,b)=>b.updated-a.updated;
const personalRow=(r,bookmark)=>`<a class="chapter-row" href="${chapterLink(r.slug,r.ordinal)}${bookmark?'#at='+Number(r.position).toFixed(4):''}">${coverHtml(r,'thumb')}<span class="row-copy"><strong>${html(r.title)}</strong><small>Ch. ${Number(r.ordinal)} · ${html(r.chapterTitle)}</small></span><span class="row-date">${Math.round(r.position*100)}%</span></a>`;
if(!signed){
  const local=readLocal('library'), progress=Object.values(readLocal('progress')).sort(byDate);
  for(const button of $$('[data-book]')){
    const info=local[button.dataset.book];
    if(!info)continue;
    if(button.dataset.action==='favorite')button.setAttribute('aria-pressed',Boolean(info.favorite));
    if(button.dataset.action==='library'&&info.status){
      button.setAttribute('aria-pressed','true');$('span',button).textContent='In library';
    }
  }
  const continuation=$('[data-novel-continue]');
  if(continuation){
    const row=progress.find(r=>r.slug===continuation.dataset.novelContinue);
    if(row){continuation.href=chapterLink(row.slug,row.ordinal);continuation.hidden=false;}
  }
  const home=$('[data-continue-items]');
  if(home&&progress.length){
    const chosen=[...new Map(progress.slice().reverse().map(r=>[r.slug,r])).values()].sort(byDate).slice(0,2);
    home.innerHTML=chosen.map(r=>`<a class="continue-card" href="${chapterLink(r.slug,r.ordinal)}">${coverHtml(r,'continue-cover')}<div><strong>${html(r.title)}</strong><small>Chapter ${Number(r.ordinal)} · ${Math.round(r.position*100)}% read</small><progress value="${Number(r.position)}" max="1" aria-label="Reading progress"></progress></div><span class="continue-arrow" aria-hidden="true">›</span></a>`).join('');
  }
  const chart=$('[data-activity-chart]');
  if(chart&&progress.length){
    const days=Array.from({length:7},(_,i)=>new Date(Date.now()-(6-i)*86400000).toISOString().slice(0,10));
    const counts=days.map(day=>progress.filter(r=>new Date(r.updated).toISOString().startsWith(day)).length);
    const max=Math.max(1,...counts);
    $('[data-activity-count]').textContent=counts.filter(c=>c>0).length;
    $$('.bar',chart).forEach((bar,i)=>{bar.className='bar level-'+Math.round(counts[i]*6/max);bar.parentNode.parentNode.title=days[i]+' · '+counts[i]+' chapters';});
  }
  const rows=$('[data-guest-rows]');
  if(rows){
    const type=rows.dataset.guestRows;
    if(type==='library'){
      const filter=new URL(location.href).searchParams.get('list')||'All';
      const selected=Object.values(local).filter(r=>filter==='All'?r.status||r.favorite:filter==='Favourites'?r.favorite:r.status===filter).sort(byDate);
      if(selected.length)rows.innerHTML='<div class="books-grid">'+selected.map(r=>`<article class="book-card"><a class="book-art" href="${bookLink(r.slug)}" aria-label="${html(r.title)}">${coverHtml(r,'')}</a><a class="book-title" href="${bookLink(r.slug)}">${html(r.title)}</a><p class="book-meta">${html(r.status||(r.favorite?'Favourite':''))}</p></article>`).join('')+'</div>';
    }else{
      const selected=type==='progress'?progress:Object.values(readLocal('bookmarks')).sort(byDate);
      if(selected.length)rows.innerHTML='<div class="chapter-list">'+selected.map(row=>personalRow(row,type==='bookmarks')).join('')+'</div>';
    }
  }
}

for(const upload of $$('[data-cover-upload]')){
  upload.addEventListener('change',async()=>{
    const file=upload.files?.[0];
    if(!file)return;
    const form=upload.closest('form');
    const submit=$('button[type=submit]',form);
    try{
      if(file.size>12_000_000)throw new Error('Choose a cover smaller than 12 MB.');
      submit.disabled=true;
      const picture=await createImageBitmap(file);
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,540/picture.width,750/picture.height);
      canvas.width=Math.max(1,Math.round(picture.width*scale));
      canvas.height=Math.max(1,Math.round(picture.height*scale));
      canvas.getContext('2d').drawImage(picture,0,0,canvas.width,canvas.height);
      picture.close();
      const data=canvas.toDataURL('image/webp',.81);
      if(!data.startsWith('data:image/webp;base64,'))throw new Error('This browser cannot encode WebP covers.');
      const result=await api('/api/admin/cover',{base64:data.split(',')[1]});
      $('input[name=cover]',form).value=result.url;
      toast(result.message);
    }catch(error){toast(error.message,true);}
    finally{upload.value='';submit.disabled=false;}
  });
}
