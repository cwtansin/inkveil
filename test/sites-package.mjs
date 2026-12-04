import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import worker from '../dist/server/index.js';

test('Sites can initialise an empty database from the published package',async t=>{
  const raw=new DatabaseSync(':memory:');
  t.after(()=>raw.close());
  const migrations=new URL('../dist/.openai/drizzle/',import.meta.url);
  const journal=JSON.parse(await readFile(new URL('meta/_journal.json',migrations),'utf8'));
  for(const entry of journal.entries){
    const file=await readFile(new URL(entry.tag+'.sql',migrations),'utf8');
    for(const statement of file.split('--> statement-breakpoint')){
      const sql=statement.trim();
      const query=raw.prepare(sql);
      assert.equal(query.sourceSQL,sql,'Each D1 statement must be sent separately.');
      query.run();
    }
  }
  const database={
    prepare:sql=>({bind(...values){
      const statement=raw.prepare(sql);
      return {
        first:()=>statement.get(...values)??null,
        all:()=>({results:statement.all(...values)}),
        run:()=>({meta:statement.run(...values)})
      };
    }}),
    batch:operations=>operations.map(operation=>operation.run())
  };
  const deferred=[];
  const context={waitUntil:task=>deferred.push(task)};
  const request=path=>worker.fetch(new Request('https://inkveil.example.chatgpt.site'+path),{DB:database},context);
  const home=await request('/');
  assert.equal(home.status,200);
  assert.match(await home.text(),/The Jade Sovereign/);
  assert.match(home.headers.get('Content-Security-Policy'),/frame-ancestors 'self' https:\/\/chatgpt\.com$/);
  assert.equal(home.headers.has('X-Frame-Options'),false);
  const chapter=await request('/novel/the-jade-sovereign/chapter/1');
  assert.equal(chapter.status,200);
  assert.match(await chapter.text(),/The Mountain Remembers/);

  const site='https://inkveil.example.chatgpt.site';
  const ownerEmail='owner@example.test';
  const ownerIdentity={
    'oai-authenticated-user-id':'verified-owner',
    'oai-authenticated-user-email':ownerEmail,
    'oai-authenticated-user-full-name':'Library%20Owner',
    'oai-authenticated-user-full-name-encoding':'percent-encoded-utf-8'
  };
  const ownerRequest=(path,headers={},origin=site,init={},env={})=>worker.fetch(
    new Request(origin+path,{headers,...init}),{DB:database,SITES_OWNER_EMAIL:ownerEmail,...env},context);
  assert.equal((await ownerRequest('/admin')).status,303);
  assert.equal((await ownerRequest('/admin',{'oai-authenticated-user-email':ownerEmail})).status,303);
  assert.equal((await ownerRequest('/admin',{...ownerIdentity,'oai-authenticated-user-email':'visitor@example.test'})).status,303);
  assert.equal((await ownerRequest('/admin',ownerIdentity,'https://inkveil.example.test')).status,303);
  assert.equal((await worker.fetch(new Request(site+'/admin',{headers:ownerIdentity}),{DB:database},context)).status,303);

  raw.prepare("INSERT INTO users(id,email,name,password,role,created) VALUES (?,?,?,'','reader',?)")
    .run('local-reader',ownerEmail,'Local account',Date.now());
  const admin=await ownerRequest('/admin',ownerIdentity);
  assert.equal(admin.status,200);
  assert.match(await admin.text(),/ADMINISTRATION/);
  const profile=await ownerRequest('/profile',ownerIdentity);
  assert.equal(profile.status,200);
  assert.match(await profile.text(),/Library Owner/);
  assert.match(raw.prepare("SELECT role FROM users WHERE id='local-reader'").get().role,/^reader$/);

  const owner=raw.prepare("SELECT id,email FROM users WHERE role='admin'").get();
  assert.ok(owner);
  assert.equal(raw.prepare("SELECT COUNT(*) total FROM users WHERE role='admin'").get().total,1);
  const geminiEnvironment={TRANSLATION_PROVIDER:'google-gemini',GEMINI_API_KEY:'fixture_gemini_key_for_hosting_test'};
  const translationSettings=()=>ownerRequest('/admin/settings',ownerIdentity,site,{},geminiEnvironment);
  const provider=await translationSettings();
  assert.equal(provider.status,200);
  const content=await provider.text();
  assert.match(content,/Active provider/);
  assert.match(content,/value="google-gemini" selected/);
  assert.doesNotMatch(content,/fixture_gemini_key_for_hosting_test/);
  raw.prepare("INSERT INTO settings VALUES ('settings', ?)").run(JSON.stringify({provider:'default'}));
  assert.match(await (await translationSettings()).text(),/value="default" selected/);
  const passwordAttempt=await ownerRequest('/api/login',{'Content-Type':'application/json'},site,{
    method:'POST',body:JSON.stringify({email:owner.email,password:'a candidate password'})
  });
  assert.equal(passwordAttempt.status,401);
  const disableAttempt=await ownerRequest('/api/admin/user',{...ownerIdentity,'Content-Type':'application/json'},site,{
    method:'POST',body:JSON.stringify({id:owner.id,disabled:true})
  });
  assert.equal(disableAttempt.status,403);
  await Promise.all(deferred);
});
