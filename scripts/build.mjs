import { build } from 'esbuild';
import { mkdir, readFile, readdir, writeFile, cp } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';

const sitesMigrations='dist/.openai/drizzle';
const journal=JSON.parse(await readFile('migrations/meta/_journal.json','utf8'));
const migrationFiles=(await readdir('migrations')).filter(file=>file.endsWith('.sql')).sort();
const journalFiles=journal.entries.map(entry=>entry.tag+'.sql');
if(JSON.stringify(journalFiles)!==JSON.stringify(migrationFiles)){
  throw new Error('The Sites migration journal must list every SQL migration in order.');
}
await mkdir(sitesMigrations+'/meta',{recursive:true});
await cp('migrations/meta/_journal.json',sitesMigrations+'/meta/_journal.json');

// Sites applies each marked statement through D1. Use SQLite's parser to
// insert the markers without splitting quoted strings or trigger bodies.
const validationDb=new DatabaseSync(':memory:');
try{
  for(const file of journalFiles){
    let sql=(await readFile('migrations/'+file,'utf8')).trim();
    const statements=[];
    while(sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g,'').trim()){
      const statement=validationDb.prepare(sql);
      const consumed=statement.sourceSQL;
      if(!consumed || !sql.startsWith(consumed)){
        throw new Error('Could not read the next SQL statement in '+file);
      }
      statement.run();
      statements.push(consumed.trim());
      sql=sql.slice(consumed.length).trim();
    }
    await writeFile(sitesMigrations+'/'+file,statements.join('\n--> statement-breakpoint\n')+'\n');
  }
}finally{
  validationDb.close();
}

const types={css:'text/css',js:'text/javascript',webp:'image/webp',woff2:'font/woff2',svg:'image/svg+xml'};
const assets={};
await mkdir('dist/server',{recursive:true});
for(const file of await readdir('public/assets')){
  const type=types[file.split('.').pop()];
  if(!type)continue;
  assets['/assets/'+file]={type,base64:(await readFile('public/assets/'+file)).toString('base64')};
}
await build({
  entryPoints:['src/worker.mjs'],outfile:'dist/server/index.js',bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,
  plugins:[{name:'embedded-assets',setup(ctx){
    ctx.onResolve({filter:/worker-assets\.mjs$/},()=>({path:'worker-assets',namespace:'embed'}));
    ctx.onLoad({filter:/.*/,namespace:'embed'},()=>({contents:'export const assets = '+JSON.stringify(assets),loader:'js'}));
  }}]
});
await cp('migrations','dist/migrations',{recursive:true});
await cp('.openai/hosting.json','dist/.openai/hosting.json');
console.log('Built Worker and packaged SQL migrations for Sites and standalone deployment.');
