import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync, statSync, chmodSync, unlinkSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const migrations=fileURLToPath(new URL('../migrations/',import.meta.url));
export function sqlite(path='data/inkveil.sqlite'){
  if(path!==':memory:')mkdirSync(dirname(resolve(path)),{recursive:true,mode:0o700});
  const db=new DatabaseSync(path);
  if(path!==':memory:')chmodSync(path,0o600);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied INTEGER NOT NULL)');
  const transaction=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try{const value=fn();db.exec('COMMIT');return value;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  transaction(()=>{
    const recorded=db.prepare('SELECT 1 FROM schema_migrations WHERE name=?');
    const record=db.prepare('INSERT INTO schema_migrations VALUES (?,?)');
    for(const migration of readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort()){
      if(recorded.get(migration))continue;
      db.exec(readFileSync(join(migrations,migration),'utf8'));
      record.run(migration,Date.now());
    }
  });
  function prepare(sql){
    const statement=db.prepare(sql);
    return {bind:(...values)=>({
      first:()=>statement.get(...values)??null,
      all:()=>({results:statement.all(...values)}),
      run:()=>({meta:statement.run(...values)})
    })};
  }
  return { db, prepare, batch:steps=>transaction(()=>steps.map(statement=>statement.run())), close:()=>db.close() };
}
export async function snapshot(db,folder='data/backups',keep=14){
  mkdirSync(folder,{recursive:true,mode:0o700});
  const label=new Date().toISOString().replace(/[:.]/g,'-');
  const file='inkveil-'+label+'.sqlite';
  const path=join(folder,file);
  await backup(db,path);
  chmodSync(path,0o600);
  const existing=readdirSync(folder).filter(name=>/^inkveil-[\dTZ-]+\.sqlite$/.test(name)&&statSync(join(folder,name)).isFile()).sort().reverse();
  for(const name of existing.slice(keep)) unlinkSync(join(folder,name));
  return file;
}
