import { sqlite, snapshot } from '../src/sqlite.mjs';

const binding=sqlite(process.env.DATABASE_PATH||'data/inkveil.sqlite');
try{
  console.log(await snapshot(binding.db,process.env.BACKUP_DIR,Math.max(1,Number(process.env.BACKUP_KEEP)||14)));
}finally{binding.close();}
