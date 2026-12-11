// Conservative initial Linux staging limits. Larger installations require reviewed sizing.
import { statfs } from 'node:fs/promises';
export const MAX_PAYLOAD=8n*1024n**3n;
export const MAX_CIPHERTEXT=MAX_PAYLOAD+32n*1024n**2n;
export const RESERVE=256n*1024n**2n;
export const STREAM_TIMEOUT=15*60*1000;
export function checkSize(n,max=MAX_PAYLOAD){
  if(typeof n!=='bigint'||n<=0n||n>max)throw new Error('Backup size limit exceeded');
}
export async function requireCapacity(path,needed){
  const s=await statfs(path,{bigint:true});
  if(s.bavail*s.bsize<needed+RESERVE)throw new Error('Insufficient backup/recovery workspace capacity');
}
export function abortDeadline(signal,ms=STREAM_TIMEOUT){
  return signal?AbortSignal.any([signal,AbortSignal.timeout(ms)]):AbortSignal.timeout(ms);
}

export function parseBytes(value){
  if(typeof value!=='string'||!/^[0-9]{1,20}$/.test(value))throw new Error('Invalid capacity measurement');
  return BigInt(value);
}
export function checkFreeBytes(free,needed){
  if(typeof free!=='bigint'||typeof needed!=='bigint'||needed<0n||free<needed+RESERVE)throw new Error('Insufficient recovery volume capacity');
}
export function recoveryRequired(databaseBytes,archiveBytes){
  const db=parseBytes(databaseBytes),assets=parseBytes(archiveBytes);
  checkSize(db);checkSize(assets);
  // Conservative temporary space for restore/index work and archive extraction.
  return 2n*(db+assets);
}
