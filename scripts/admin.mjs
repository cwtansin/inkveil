import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { sqlite } from '../src/sqlite.mjs';
import { database } from '../src/db.mjs';
import { addUser } from '../src/auth.mjs';

let mute=false;
const safeOutput=new Writable({
  write(chunk,encoding,callback){
    if(!mute)process.stdout.write(chunk,encoding);
    callback();
  }
});
const io=createInterface({input:process.stdin,output:safeOutput,terminal:process.stdin.isTTY});
const binding=sqlite(process.env.DATABASE_PATH||'data/inkveil.sqlite');
try{
  const email=await io.question('Administrator email: ');
  const name=await io.question('Display name: ');
  process.stdout.write('Password (12 characters or more): ');
  mute=true;
  const password=await io.question('');
  mute=false;
  process.stdout.write('\n');
  const user=await addUser(database(binding),{email,name,password},'admin');
  console.log('Created administrator '+user.email);
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}finally{
  io.close();
  binding.close();
}
