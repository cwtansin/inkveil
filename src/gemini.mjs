import { AppError, hex, parse, unhex } from './core.mjs';
import { limitedText } from './sources.mjs';

export const geminiProvider = 'google-gemini';
export const geminiModel = 'gemini-3.5-flash-lite';
export const geminiOrigin = 'https://generativelanguage.googleapis.com';
export const geminiKeyRecord = 'translation-key:'+geminiProvider;
export const geminiModelName = value => /^gemini-[a-z0-9.][a-z0-9.-]{1,90}$/.test(value);
export const geminiKeyStorage = env => /^[a-f\d]{64}$/i.test(env.TRANSLATION_CREDENTIAL_SECRET||'');

const encoder=new TextEncoder();
const cipher=iv=>({name:'AES-GCM',iv,additionalData:encoder.encode(geminiKeyRecord)});
const encryptionKey=env=>crypto.subtle.importKey('raw',unhex(env.TRANSLATION_CREDENTIAL_SECRET),{name:'AES-GCM'},false,['encrypt','decrypt']);

export async function geminiKey(db,env) {
  if(env.GEMINI_API_KEY?.trim())return env.GEMINI_API_KEY.trim();
  if(!geminiKeyStorage(env))return '';
  const row=await db.first('SELECT value FROM settings WHERE key=?',geminiKeyRecord);
  if(!row)return '';
  const [iv,data]=row.value.split('.');
  if(!/^[a-f\d]{24}$/.test(iv)||!data||!/^(?:[a-f\d]{2}){17,}$/.test(data))return '';
  try{
    const decrypted=await crypto.subtle.decrypt(cipher(unhex(iv)),await encryptionKey(env),unhex(data));
    return new TextDecoder().decode(decrypted);
  }catch{return '';}
}

export async function encryptedGeminiKey(env,key) {
  if(!geminiKeyStorage(env))throw new AppError('Configure secure key storage on the server first.',503);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt(cipher(iv),await encryptionKey(env),encoder.encode(key));
  return hex(iv)+'.'+hex(encrypted);
}

export async function checkGeminiKey(env,key,model) {
  if(!/^[\w.-]{20,300}$/.test(key))throw new AppError('Paste the API key you copied from Google AI Studio.');
  if(!geminiModelName(model))throw new AppError('Enter a valid Gemini model name.');
  let response;
  try{
    response=await (env.translationFetch||fetch)(geminiOrigin+'/v1beta/models/'+model,{
      headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(10000),redirect:'error'
    });
    if(response.ok){
      const methods=parse(await limitedText(response,40000))?.supportedGenerationMethods;
      if(Array.isArray(methods)&&methods.includes('generateContent'))return;
    }else await response.body?.cancel().catch(()=>{});
  }catch{
    throw new AppError('Inkveil could not reach Google. Try again in a moment.',502);
  }
  if([400,401,403].includes(response.status))throw new AppError('Google rejected the key. Create a Gemini API key in Google AI Studio and try again.',422);
  if(response.status===404||response.ok)throw new AppError('This Gemini model is unavailable for your project. Check the model name and access in Google AI Studio.',422);
  if(response.status===429)throw new AppError('Google is rate limiting this project. Check its quota in Google AI Studio and try again.',429);
  throw new AppError('Google could not verify the key. Try again in a moment.',502);
}
