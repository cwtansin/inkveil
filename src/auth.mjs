import { AppError, now, id, s, hex, unhex, digest, equalSecret } from './core.mjs';

const sessionDays = 30;
const iterations = 100000;
const encoder = new TextEncoder();
const siteOwnerPrefix = 'sites-owner:';
const siteOwnerDomain = '@sites.inkveil.invalid';

export const isSiteOwnerAccount = user => user.id.startsWith(siteOwnerPrefix);

async function passphrase(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256',salt:unhex(salt), iterations}, key, 256));
}
export async function passwordHash(password) {
  if (String(password).length < 12 || String(password).length > 256) throw new AppError('Use a password between 12 and 256 characters.');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return salt + ':' + await passphrase(password,salt);
}
export async function addUser(db, input, role = 'reader') {
  const email=s(input.email,254).toLowerCase(), name=s(input.name,80);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith(siteOwnerDomain) || !name) throw new AppError('Enter a display name and a valid email address.');
  const hash = await passwordHash(String(input.password ?? ''));
  const user={id:id(),email,name,role};
  const insert = await db.run('INSERT INTO users(id,email,name,password,role,created) VALUES (?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING',
    user.id,email,name,hash,role,now());
  if (!insert.meta.changes) throw new AppError('An account already uses this email.',409);
  return user;
}
export async function authenticate(db, input) {
  const email=s(input.email,254).toLowerCase();
  const password=String(input.password ?? '').slice(0,256);
  const row=await db.first('SELECT * FROM users WHERE email=?',email);
  const [salt,hash]=row && !isSiteOwnerAccount(row)
    ? row.password.split(':') : ['00000000000000000000000000000000',''];
  const calculated=await passphrase(password,salt);
  if (!row || row.disabled || !equalSecret(hash,calculated)) throw new AppError('Incorrect email or password.',401);
  const { id, name, role }=row;
  return { id,email,name,role };
}
const token = request => (request.headers.get('cookie') ?? '').match(/(?:^|;\s*)ink_session=([a-f0-9]{64})(?:;|$)/)?.[1];
const cookie = (value, age, secure) => `ink_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${secure ? '; Secure' : ''}`;
export async function session(db, request, user, secure) {
  const previous=token(request);
  const value=hex(crypto.getRandomValues(new Uint8Array(32)));
  const seconds=sessionDays*24*3600;
  const steps=[['INSERT INTO sessions VALUES (?,?,?)',await digest(value),user.id,now()+seconds*1000]];
  if(previous) steps.push(['DELETE FROM sessions WHERE token=?',await digest(previous)]);
  await db.batch(steps);
  return cookie(value,seconds,secure);
}
export async function logout(db, request, secure) {
  const value=token(request);
  if(value) await db.run('DELETE FROM sessions WHERE token=?',await digest(value));
  return cookie('',0,secure);
}
export async function currentUser(db, request) {
  const value=token(request);
  if (!value) return null;
  return db.first(`SELECT u.id,u.email,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token=? AND s.expires>? AND u.disabled=0 AND u.id NOT LIKE ?`, await digest(value),now(),siteOwnerPrefix+'%');
}
export async function currentSitesOwner(db, request, env) {
  const url=new URL(request.url);
  const allowedEmail=s(env.SITES_OWNER_EMAIL,254).toLowerCase();
  if (!allowedEmail || env.RUNTIME!=='worker' || url.protocol!=='https:' || !url.hostname.endsWith('.chatgpt.site')) return null;

  // ChatGPT Sites sets these verified identity headers at its hosting boundary.
  const subject=s(request.headers.get('oai-authenticated-user-id'),256);
  const email=s(request.headers.get('oai-authenticated-user-email'),254).toLowerCase();
  if (!subject || email!==allowedEmail) return null;

  const identity=await digest(subject);
  const ownerId=siteOwnerPrefix+identity;
  let owner=await db.first('SELECT id,name,role,disabled FROM users WHERE id=?',ownerId);
  if (!owner) {
    let name=request.headers.get('oai-authenticated-user-full-name')||'';
    if (request.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8') {
      try { name=decodeURIComponent(name); } catch { name=''; }
    }
    // Keep the verified identity separate from any unverified local email registration.
    await db.run(`INSERT INTO users(id,email,name,password,role,created) VALUES (?,?,?,'','admin',?)
      ON CONFLICT(id) DO NOTHING`,ownerId,identity+siteOwnerDomain,s(name,80)||'Site owner',now());
    owner=await db.first('SELECT id,name,role,disabled FROM users WHERE id=?',ownerId);
  }
  if (!owner || owner.disabled || owner.role!=='admin') return null;
  return {id:owner.id,email,name:owner.name,role:owner.role,sitesOwner:true};
}
export function requireUser(user, admin=false) {
  if (!user) throw new AppError('Sign in to continue.',401);
  if (admin && user.role !== 'admin') throw new AppError('Administrator access required.',403);
  return user;
}
export function checkOrigin(request, env) {
  const origin=request.headers.get('origin');
  const expected=env.PUBLIC_URL ? new URL(env.PUBLIC_URL).origin : new URL(request.url).origin;
  if (origin ? origin!==expected : request.headers.get('sec-fetch-site')==='cross-site') {
    throw new AppError('This request must come from Inkveil.',403);
  }
}
export async function limit(db,key,cap,minutes) {
  const expires=now()+minutes*60000;
  const row=await db.first(`INSERT INTO rate_limits(bucket,count,expires) VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN rate_limits.expires<? THEN 1 ELSE rate_limits.count+1 END,
    expires=CASE WHEN rate_limits.expires<? THEN excluded.expires ELSE rate_limits.expires END RETURNING count`,
    await digest(key),expires,now(),now());
  if (row.count>cap) throw new AppError('Too many requests. Try again later.',429);
}
