import { layout } from './views.mjs';
import { icon } from './icons.mjs';
import { cleanUrl, esc as e, when, since, parse, languageName, LANGUAGES } from './core.mjs';
import { isSiteOwnerAccount } from './auth.mjs';
import { geminiProvider } from './gemini.mjs';

const sections={overview:'Overview',import:'Import',sources:'Sources',catalogue:'Catalogue',jobs:'Queue',glossary:'Glossary',settings:'Translation settings',moderation:'Moderation',people:'Users',activity:'Activity & costs'};
const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${e(value)}">`;
const input=(label,name,value='',type='text',props='')=>`<label>${label}<input name="${name}" value="${e(value)}" type="${type}" ${props}></label>`;
const textarea=(label,name,value='',rows=3,props='')=>`<label>${label}<textarea name="${name}" rows="${rows}" ${props}>${e(value)}</textarea></label>`;
const option=(value,label,selected)=>`<option value="${e(value)}"${String(value)===String(selected)?' selected':''}>${e(label)}</option>`;
const select=(label,name,choices,selected)=>`<label>${label}<select name="${name}">${choices.map(([v,l])=>option(v,l,selected)).join('')}</select></label>`;
const checkbox=(label,name,checked=false)=>`<label class="check-row"><input type="checkbox" name="${name}"${checked?' checked':''}> ${label}</label>`;
const button=(label,classes='primary')=>`<button class="btn ${classes}" type="submit">${label}</button>`;
const action=(path,body,classes='',extra='')=>`<form class="${classes}" data-api="/api/admin/${path}" ${extra}>${body}</form>`;
const form=(path,body)=>action(path,body,'form-card form-stack');
const href=(section,key='',value='')=>'/admin/'+section+(key?'?'+key+'='+encodeURIComponent(value):'');
const link=(label,url)=>`<a class="text-link" href="${e(url)}">${e(label)}</a>`;
const primaryLink=(label,url)=>`<a class="btn primary" href="${e(url)}">${e(label)}</a>`;
const translationSetup=()=>link('Set up automatic translation','/admin/settings#translation-connection');
const heading=title=>`<h2>${e(title)}</h2>`;
const message=text=>`<p class="muted admin-message">${e(text)}</p>`;
const tr=cells=>`<tr>${cells.map(cell=>'<td>'+cell+'</td>').join('')}</tr>`;
function table(headers,rows,empty='No matching records.'){
  return rows.length?`<div class="table-box"><table><thead><tr>${headers.map(value=>'<th scope="col">'+e(value)+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`:message(empty);
}
const smallAction=(path,idValue,key,what,fields='')=>action(path,hidden(key,idValue)+fields+button(what,'soft'),'inline-form');
const status=(label)=>`<span class="status status-${e(label.toLowerCase())}">${e(label)}</span>`;
function pager(ctx,data,hasMore){
  const page=(p)=>{const url=new URL(ctx.url);url.searchParams.set('page',p);return url.pathname+url.search;};
  return `<div class="pagination">${data.page>1?link('Previous page',page(data.page-1)):''}${hasMore?link('Next page',page(data.page+1)):''}</div>`;
}
function events(rows){
  return table(['Time','Level','Category','Event'],rows.map(row=>tr([e(since(row.created)),status(row.level),e(row.category),e(row.message)])),'No system events yet.');
}
function sources(data){
  const sourceFields=(source={})=>input('Source name','name',source.name,'text','required maxlength="100"')+
    input('Website origin','origin',source.origin,'url','required placeholder="https://books.example"')+
    select('Adapter','adapter',[['auto','Automatic detection'],['manifest','JSON manifest'],['html','HTML using CSS selectors']],source.adapter||'auto')+
    textarea('Source notes (optional)','rights',source.rights,3,'maxlength="2000"')+
    textarea('Adapter configuration (JSON)','config',source.config||'{}',5)+
    checkbox('Enable importing and updates','enabled',source.enabled??true)+button('Save source');
  return `<p class="admin-message">Inkveil saves supported websites automatically when you preview an import. Configure selectors here for a website with a custom chapter layout.</p>
    ${form('source',heading('Add a source')+sourceFields())}
    <section class="content-section">${heading('Configured sources')}
    ${data.sources.map(source=>`<details class="admin-detail"><summary><strong>${e(source.name)}</strong> ${status(source.enabled?'Enabled':'Disabled')} <span>${e(source.health||'Awaiting first check')}</span></summary>
      <p class="muted">${source.checked?'Last checked '+e(when(source.checked)):''}</p>${form('source',sourceFields(source))}</details>`).join('')||message('No sources configured.')}</section>`;
}
function importing(data){
  const recent=data.recent.length?`<section aria-label="Saved novels" class="content-section">${heading('Saved novels')}
    ${table(['Novel','Chapter links','Published'],data.recent.map(n=>tr([
      link(n.title,href('catalogue','novel',n.id)),n.chapters,n.published
    ])))}</section>`:'';
  return `<p class="admin-message">Paste a novel link to find its chapters. Continue an earlier import under Saved novels.</p>
    ${form('import/preview',hidden('openExisting','on')+input('Novel or chapter directory URL','url','','url','required placeholder="https://books.example/novel"')+
    '<p class="notice-error" data-form-error role="alert" hidden></p>'+button('Find chapters'))}
    <section id="import-preview" class="form-card" hidden><h2 class="preview-title"></h2><p class="preview-meta muted"></p><p class="preview-summary"></p>
    <p>Save the novel to open its chapter list and see the next step for translation.</p>
    <details><summary>Review chapter links</summary><p class="preview-issues"></p><ol class="preview-chapters"></ol></details>
    ${action('import/confirm',hidden('ticket','')+input('Display title','title','','text','required maxlength="250"')+
    '<details><summary>Import options</summary>'+
    checkbox('Check for new chapters','autoUpdate',true)+checkbox('Publish clean translations automatically','autoPublish')+
    input('Check interval (minutes)','pollMinutes',60,'number','min="5" max="10080" required')+'</details>'+
    '<p class="notice-error" data-form-error role="alert" hidden></p>'+button('Save novel &amp; open chapters'),'form-stack')}</section>${recent}`;
}
function novelFields(n={}){
  return input('English display title','title',n.title,'text','required maxlength="250"')+input('Original title','original',n.original)+
    input('Alternative titles, separated by commas','aliases',n.aliases?.join(', '))+input('Author','author',n.author,'text','required maxlength="180"')+
    textarea('Synopsis','summary',n.summary,4)+select('Original language','language',Object.entries(LANGUAGES),n.language||'und')+
    input('Genres, separated by commas','genres',n.genres?.join(', '))+input('Tags, separated by commas','tags',n.tags?.join(', '))+
    input('Cover image URL','cover',n.cover)+
    '<label>Upload a cover<input type="file" accept="image/jpeg,image/png,image/webp" data-cover-upload><small>JPEG, PNG or WebP. Large images are resized before upload.</small></label>'+select('Publication status','status',['Ongoing','Completed','Hiatus'].map(v=>[v,v]),n.status||'Ongoing')+
    textarea('Source notes (optional)','rights',n.rights,3,'maxlength="2000"')+checkbox('Feature on the homepage','featured',n.featured)+
    checkbox('Hide from the public library','hidden',n.hidden)+
    (n.source_id?checkbox('Check for source updates','autoUpdate',n.auto_update)+checkbox('Publish clean translations automatically','autoPublish',n.auto_publish)+
    input('Check interval (minutes)','pollMinutes',n.poll_minutes,'number','min="5" max="10080"'):'');
}
function catalogueView(ctx,data){
  const n=data.novel;
  if(!n){
    return `<div class="button-row">${link('Import a novel',href('import'))}</div>
    ${table(['Title','Language','Status','Visibility'],data.novels.slice(0,50).map(n=>tr([link(n.title,href('catalogue','novel',n.id)),e(languageName(n.language)),e(n.status),status(n.hidden?'Hidden':'Visible')])))}
    ${pager(ctx,data,data.novels.length>50)}
    <details class="admin-detail"><summary>Add an original novel manually</summary>${form('novel',novelFields()+button('Create novel'))}</details>`;
  }
  const sample='[\n  {"kind":"p","text":"Chapter text goes here."}\n]';
  const {chapters,published,failed}=data.progress;
  return `<div class="button-row">${link('All novels',href('catalogue'))}</div>
    <section class="form-card form-stack"><h2>${e(n.title)}</h2>
    <p>${chapters} chapter links · ${published} published${failed?' · '+failed+' need attention':''}</p>
    ${data.fanqie?message('Some Fanqie chapters use an encoded font or require access on Fanqie. You can add readable original text or an English translation on each chapter page.') : ''}
    ${!data.translationReady&&n.language!=='en'?message('Connect an AI provider to translate automatically, or add an English translation to publish a chapter.')+translationSetup():''}
    <div class="button-row">${data.fanqieStart?primaryLink('Open Fanqie chapter 1',href('chapters','chapter',data.fanqieStart.id)):
      data.next?primaryLink('Open chapter '+data.next.ordinal,href('chapters','chapter',data.next.id)):''}
    ${published&&!n.hidden?link('Open novel in reader','/novel/'+encodeURIComponent(n.slug)):''}</div></section>
    <section class="content-section">${heading('Chapter directory')}
    ${table(['Chapter','Title','State','Published'],data.chapters.slice(0,50).map(ch=>tr([ch.ordinal,link(ch.title,href('chapters','chapter',ch.id)),
      status(ch.published_version?'Published':ch.job_status==='failed'?'Needs attention':ch.state),e(when(ch.published))])))}
    ${pager(ctx,data,data.chapters.length>50)}</section>
    <details class="admin-detail"><summary>Source and novel settings</summary>
    <div class="button-row">${link('Novel glossary',href('glossary','novel',n.id))}
    ${n.source_id?smallAction('novel/sync',n.id,'id','Check source now'):''}</div>
    ${n.source_id?form('novel/priority',hidden('id',n.id)+input('Priority for waiting jobs','priority',0,'number','min="-100" max="100"')+button('Update priority','soft')):''}
    ${n.sync_state?message(n.sync_state):''}
    ${form('novel',hidden('id',n.id)+heading('Edit metadata')+novelFields(n)+button('Save novel'))}</details>
    <details class="admin-detail"><summary>Add a chapter manually</summary>
    ${form('chapter/new',hidden('novel',n.id)+input('Chapter number','ordinal','','number','required min="1"')+input('Chapter title','title','','text','required')+
    textarea('Paragraphs as JSON blocks','blocks','',6,'required placeholder="'+e(sample)+'"')+button('Save for review'))}</details>
    <details class="admin-detail"><summary>Delete novel</summary><p>This removes the novel, chapters, versions and related reader records.</p>
    ${form('novel/delete',hidden('id',n.id)+input('Type the slug '+e(n.slug)+' to confirm','confirm','','text','required')+button('Delete novel','danger'))}</details>`;
}
function chapterView(data){
  const {ch,novel:n,version:v,versions}=data;
  const checks=parse(v?.checks,{errors:[],warnings:[]});
  const draft=parse(v?.blocks,[]);
  const original=parse(ch.source_text);
  const sourceUrl=cleanUrl(ch.source_url);
  const language=original?.language||n.language;
  const translateReady=data.translationReady||['en','und'].includes(language);
  const running=data.job?.status==='running';
  const chapterUrl=href('chapters','chapter',ch.id);
  const readerUrl='/novel/'+encodeURIComponent(n.slug)+'/chapter/'+ch.ordinal;
  const textForm=form('chapter/text',heading('Add chapter text')+hidden('chapter',ch.id)+
    input('Chapter title','title',v?.title||ch.title,'text','required maxlength="250"')+
    (sourceUrl?select('What are you adding?','textKind',[['original','Original chapter text'],['english','English translation']],
      v?'english':'original'):hidden('textKind','english'))+
    textarea('Chapter text','text','',9,'required placeholder="Paste the chapter text here"')+
    '<label>Or choose a UTF-8 .txt file<input type="file" accept=".txt,text/plain" data-chapter-file></label>'+
    '<p class="notice-error" data-form-error role="alert" hidden></p>'+button('Save chapter text'));
  return `<div class="button-row">${link(n.title,href('catalogue','novel',n.id))} ${status(ch.state)}
    ${sourceUrl?`<a class="text-link" href="${e(sourceUrl)}" target="_blank" rel="noopener noreferrer">${data.fanqie?'Open on Fanqie':'Open original chapter'}</a>`:''}
    ${ch.published_version&&!n.hidden?link('Read chapter',readerUrl):''}</div>
    ${sourceUrl?`<section class="form-card form-stack">${heading('Translation')}
    ${data.job?.error?message(data.job.error):''}
    ${data.fanqie&&!original?message('If Fanqie returns encoded text or requires access, add a readable copy you have or an English translation below.'):''}
    ${original?.manual?message('Original text saved.'):''}
    ${!translateReady?message('Connect a provider to translate the original automatically. You can also add an English translation here.')+translationSetup():''}
    ${translateReady&&!running?smallAction('chapter/translate',ch.id,'chapter',v?'Translate again':'Translate this chapter'):''}
    ${running?message('Translation is running.'):''}
    ${translateReady?link('Refresh chapter status',chapterUrl):''}</section>`:''}
    ${v?form('chapter/publish',hidden('chapter',ch.id)+hidden('version',v.id)+heading('Publish English chapter')+
      message(v.title)+`<details><summary>Read the draft</summary><pre class="source-text">${e(draft.map(block=>block.text).join('\n\n'))}</pre></details>`+
      (checks.errors.length?checkbox('I reviewed the flagged errors and approve publishing','override'):'')+
      button('Publish chapter')):''}
    ${v?`<details class="admin-detail"><summary>Add or replace chapter text</summary>${textForm}</details>`:textForm}
    <details class="admin-detail"><summary>Versions and publishing options</summary>
    <section class="content-section">${heading('Version history')}
    ${table(['Revision','Title','Model','State'],versions.map(item=>tr([link(when(item.created),href('chapters','chapter',ch.id)+'&version='+encodeURIComponent(item.id)),
    e(item.title),e(item.model),item.id===ch.published_version?status('Published'):item.id===v?.id?status('Selected'):'—'])), 'No translation versions yet.')}</section>
    ${original?`<details class="admin-detail"><summary>Original source text</summary><pre class="source-text">${e(original.blocks.map(b=>b.text).join('\n\n'))}</pre></details>`:''}
    ${v?`<div class="form-card"><h2>Quality checks</h2>
    ${checks.errors.length+checks.warnings.length?`<ul>${[...checks.errors,...checks.warnings].map(value=>'<li>'+e(value)+'</li>').join('')}</ul>`:message('No structural issues flagged.')}</div>
    ${form('chapter/edit',hidden('chapter',ch.id)+heading('Edit English version')+input('Chapter title','title',v.title,'text','required')+
    textarea('Chapter blocks (JSON)','blocks',JSON.stringify(draft,null,2),16,'required')+button('Save new version'))}
    <div class="publication-forms">
    ${versions[0]?.id===v.id?form('chapter/schedule',hidden('chapter',ch.id)+hidden('version',v.id)+heading('Schedule publication')+
    input('Publish at (UTC)','date','','text','required placeholder="2026-12-31T18:00:00Z"')+
    (checks.errors.length?checkbox('I reviewed the flagged errors and approve publishing','override'):'')+button('Schedule')):''}</div>`:''}
    ${ch.published_version?smallAction('chapter/unpublish',ch.id,'chapter','Unpublish'):''}</details>`;
}
function jobsView(ctx,data){
  return `<div class="button-row">${action('tick',button('Run one worker pass'),'inline-form','data-no-reload')} ${link('Refresh queue',href('jobs')+(data.status?'?status='+encodeURIComponent(data.status):''))}</div>
    <div class="genre-pills">${['','queued','running','paused','failed','done','cancelled'].map(state=>`<a class="pill ${state===data.status?'selected':''}" href="${href('jobs','status',state)}">${e(state||'All jobs')}</a>`).join('')}</div>
    ${table(['Work','Status','Attempts','Priority','Actions'],data.jobs.slice(0,50).map(j=>{
      const title=e(j.novel_title)+(j.kind==='sync'?' · Source check':' · Ch. '+j.ordinal);
      const error=j.error?`<small class="job-error">${e(j.error)}</small>`:'';
      const buttons=j.status==='done'?'':[
        ...(j.status==='queued'||j.status==='running'?[['pause','Pause']]:[['retry','Requeue']]),
        ...(j.status==='cancelled'?[]:[['cancel','Cancel']])
      ].map(([a,label])=>smallAction('job',j.id,'id',label,hidden('action',a))).join('');
      return tr([(j.chapter_id?`<a class="text-link" href="${href('chapters','chapter',j.chapter_id)}">${title}</a>`:title)+error,
        status(j.status),j.attempts,action('job',hidden('id',j.id)+hidden('action','priority')+
          `<input type="number" aria-label="Job priority" name="priority" min="-100" max="100" value="${j.priority}">`+button('Set','soft'),'inline-form priority'),'<div class="button-row">'+buttons+'</div>']);
    }))}${pager(ctx,data,data.jobs.length>50)}`;
}
function glossaryView(ctx,data){
  const n=data.novel;
  const types=['Character','Alias','Pronouns','Place','Relationship','Ability','Cultivation rank','Organisation','Item','Title','Term'];
  const termForm=(term={})=>form('glossary',hidden('novel',n.id)+input('Original','original',term.original,'text','required')+
    input('English','english',term.english)+select('Category','kind',types.map(v=>[v,v]),term.kind||'Term')+
    textarea('Notes, identity and continuity','notes',term.notes,3)+checkbox('Lock editorial terminology','locked',term.locked??true)+
    (term.original?checkbox('Remove this term','remove'):'')+button('Save term'));
  return `<form class="filter-panel" action="/admin/glossary">${select('Novel','novel',[['','Choose a novel'],...data.novels.map(book=>[book.id,book.title])],n?.id)}${button('Open glossary')}</form>
  ${n?`<div class="form-card"><h2>Current story memory</h2><p>${e(n.memory||'The worker will add continuity as chapters are translated.')}</p></div>
    ${termForm()}${data.terms.slice(0,50).map(term=>`<details class="admin-detail"><summary>${e(term.original)} · ${e(term.english)} ${term.locked?status('Locked'):''}</summary>${termForm(term)}</details>`).join('')}
    ${pager(ctx,data,data.terms.length>50)}`:''}`;
}
function configView(data){
  const c=data.config;
  const google=data.gemini;
  const checked=google.available?(google.active?'Active provider':'Key saved. Select Google Gemini below to make it active.'):
    'Connect a Google AI Studio key to translate chapter text.';
  const keyForm=google.environment?message('This API key is managed in the server’s GEMINI_API_KEY setting.'):
    google.storage?action('translation/gemini/connect',
      input(google.available?'Replacement Gemini API key':'Gemini API key','apiKey','','password',
        'required maxlength="300" autocomplete="off" autocapitalize="none" spellcheck="false"')+
      '<p class="notice-error" data-form-error role="alert" hidden></p>'+
      button(google.available?'Check &amp; replace key':'Check &amp; connect Google'),'form-stack',
      'method="post" action="/api/admin/translation/gemini/connect"'):
      message('Set GEMINI_API_KEY in the server environment to connect Google. Set TRANSLATION_CREDENTIAL_SECRET to enable key entry here.');
  return `<section id="translation-connection" class="form-card form-stack">${heading('Google Gemini')}
  <p>${e(checked)}</p>${google.available?`<p class="muted">Model <code>${e(google.model)}</code></p>`:''}
  ${!google.environment&&google.storage?`<p>Sign in to Google AI Studio, choose <strong>Create API key</strong>, and paste the key below.</p>
    <p><a class="text-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Get a Gemini API key</a></p>`:''}
  ${keyForm}
  ${google.available&&!google.environment?action('translation/gemini/disconnect',button('Disconnect Google','soft'),
    'inline-form','method="post" action="/api/admin/translation/gemini/disconnect"'):''}
  </section>
  <details class="admin-detail"><summary>Set up another translation provider</summary>
  <p>${data.translationReady?'The selected provider is configured.':'Choose a translation provider to translate imported chapters.'}</p>
  <ol><li>${data.managed?`Open <a class="text-link" href="https://chatgpt.com/sites" target="_blank" rel="noopener noreferrer">ChatGPT Sites</a>, select Inkveil, and open its environment settings.`:'Open the server environment or the app’s .env file.'}</li>
  <li>Add <code>TRANSLATION_API_URL</code> and <code>TRANSLATION_MODEL</code> using the endpoint and model given by your provider.</li>
  <li>If your provider requires a key, save it as the secret <code>TRANSLATION_API_KEY</code>.</li>
  <li>${data.managed?'Deploy Inkveil with those settings.':'Restart Inkveil.'} Return to your chapter and select <strong>Translate this chapter</strong>.</li></ol>
  </details>
  ${form('settings',select('Provider','provider',data.providers.map(p=>[p.name,
    (p.name===geminiProvider?'Google Gemini':p.name==='default'?'OpenAI-compatible API':p.name)+' · '+(p.available?'configured':'setup required')]),c.provider)+
  input('Model override','model',c.model)+textarea('Editorial prompt','prompt',c.prompt,6)+
  input('Maximum output tokens per request','maxOutputTokens',c.maxOutputTokens,'number','min="512" max="16000"')+
  input('Input price (USD per million tokens)','inputRate',c.inputRate,'number','min="0" step="any"')+
  input('Output price (USD per million tokens)','outputRate',c.outputRate,'number','min="0" step="any"')+
  input('Daily API budget (USD, 0 for unlimited)','daily',c.daily,'number','min="0" step="any"')+
  input('Monthly API budget (USD, 0 for unlimited)','monthly',c.monthly,'number','min="0" step="any"')+
  checkbox('Run scheduled discovery','discovery',c.discovery)+checkbox('Allow chapter comments','comments',c.comments)+
  checkbox('Hide sample fiction from public catalogues and routes','hideDemo',c.hideDemo)+
  heading('Homepage sections')+
  [['continue','Continue reading'],['popular','Popular novels'],['genres','Genre collections'],['updates','Latest chapter updates'],
  ['newly','Newly added'],['completed','Recently completed']].map(([key,label])=>checkbox(label,'home_'+key,c.homeSections?.[key]!==false)).join('')+
  button('Save settings'))}`;
}
function moderation(ctx,d){
  return `<section class="content-section">${heading('Translation issues and removal requests')}
  ${table(['Report','Details','Status'],d.reports.slice(0,50).map(r=>tr([
    e(r.kind)+'<small class="job-error">'+e(r.novel||when(r.created))+'</small>',
    e(r.details)+(r.contact?'<small class="job-error">'+e(r.contact)+'</small>':''),
    action('report',hidden('id',r.id)+select('Status','status',['open','resolved','dismissed'].map(v=>[v,v]),r.status)+button('Save','soft'),'inline-form')])))}
  </section><section class="content-section">${heading('Reviews and comments')}
  ${table(['Reader','Post','Visibility'],d.moderation.slice(0,50).map(m=>tr([e(m.name),e(m.kind)+' · '+e(m.body),
    smallAction('moderate',m.id,'id',m.hidden?'Restore':'Hide',hidden('kind',m.kind)+hidden('hidden',m.hidden?'0':'1'))])))}</section>
    ${pager(ctx,d,d.reports.length>50||d.moderation.length>50)}`;
}
function activity(ctx,d){
  return `<section class="content-section">${heading('Translation usage this UTC month')}
    ${table(['Model','Accounting','Calls','Input tokens','Output tokens','USD'],d.usage.map(row=>tr([e(row.model),status(row.state),row.calls,row.input,row.output,'$'+(row.micro/1e6).toFixed(4)])))}
    </section><section class="content-section">${heading('Activity log')}${events(d.events.slice(0,50))}${pager(ctx,d,d.events.length>50)}</section>
    <section class="content-section">${heading('Database backups')}${d.backup?action('backup',button('Create snapshot'),'inline-form','data-no-reload'):
    message('Use the hosting provider’s database backup and restore controls for this deployment.')}</section>`;
}
function overview(d){
  const stats=[['Published chapters',d.snapshot.chapters,href('catalogue'),'book'],['Queued and running',d.snapshot.jobs,href('jobs'),'layers'],
    ['Failed jobs',d.snapshot.failed,href('jobs','status','failed'),'flag'],['Awaiting review',d.snapshot.review,href('catalogue'),'check'],
    ['Open reports',d.snapshot.reports,href('moderation'),'message'],['Readers',d.snapshot.users,href('people'),'user'],
    ['Chapter requests',d.snapshot.views,href('activity'),'chart'],['API spend this month','$'+(d.snapshot.micro/1e6).toFixed(4),href('activity'),'wand']];
  return `<div class="button-row"><a class="btn primary" href="${href('import')}">${icon('upload',17)} Import novel</a>
    <a class="btn soft" href="${href('jobs')}">Manage queue</a></div>
    <div class="admin-metrics">${stats.map(([label,value,url,ico])=>`<a href="${url}" class="metric">${icon(ico,19)}<strong>${value}</strong><small>${label}</small></a>`).join('')}</div>
    <section class="content-section">${heading('Reading requests by day')}${table(['Date','Chapter requests'],d.daily.map(row=>tr([e(row.day),row.views])))}</section>
    <section class="content-section">${heading('Recent activity')}${events(d.events)}</section>`;
}
export function adminView(ctx,d){
  const title=d.section==='chapters'?'Chapter '+d.ch.ordinal:sections[d.section];
  const body={
    overview:()=>overview(d),sources:()=>sources(d),import:()=>importing(d),catalogue:()=>catalogueView(ctx,d),chapters:()=>chapterView(d),
    jobs:()=>jobsView(ctx,d),glossary:()=>glossaryView(ctx,d),settings:()=>configView(d),moderation:()=>moderation(ctx,d),activity:()=>activity(ctx,d),
    people:()=>table(['Account','Joined','Permissions'],d.users.slice(0,50).map(u=>{
      const owner=isSiteOwnerAccount(u);
      const account=owner?'ChatGPT Site owner':u.email;
      const permissions=owner?'Managed by ChatGPT Sites':u.id===ctx.user.id?'Current administrator':
        action('user',hidden('id',u.id)+select('Role','role',[['reader','Reader'],['admin','Administrator']],u.role)+
          checkbox('Disabled','disabled',u.disabled)+button('Save','soft'),'inline-form');
      return tr([e(u.name)+'<small class="job-error">'+e(account)+'</small>',e(when(u.created)),permissions]);
    }))+pager(ctx,d,d.users.length>50)
  }[d.section]();
  return layout(ctx,{title:'Admin · '+title,noindex:true,content:`<div class="page-title"><p class="eyebrow">ADMINISTRATION</p><h1>${e(title)}</h1></div>
    <nav class="admin-nav" aria-label="Administration">${Object.entries(sections).map(([key,label])=>`<a class="pill ${d.section===key?'selected':''}" href="${key==='overview'?'/admin':href(key)}">${e(label)}</a>`).join('')}</nav>
    <div class="admin-content">${body}</div>`});
}
