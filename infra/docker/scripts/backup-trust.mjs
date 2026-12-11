// Pins MUST be supplied from a separate authenticated owner-approved inventory.
import { createHash } from 'node:crypto';
import { basename,join } from 'node:path';
import { readStable,stableOpen,openDirectory,hashOpened } from './backup-stable-file.mjs';
import { readdir } from 'node:fs/promises';
import { INVENTORY_VERSION, COMPLETE_MARKER } from './backup-format.mjs';
import { MAX_CIPHERTEXT } from './backup-limits.mjs';
const hexPattern=/^[a-f0-9]{64}$/;
const hex={test:v=>typeof v==='string'&&hexPattern.test(v)};
export const digest=b=>createHash('sha256').update(b).digest('hex');
export function approvedRecipient(recipient,pin){
  if(typeof recipient!=='string'||!/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(recipient)||!hex.test(pin)||digest(recipient)!==pin)
    throw new Error('Recipient does not match independently approved fingerprint');
}
export const bundleNames=['COMPLETE','assets.tar.age','database.dump.age','manifest.json.age'];
const fields=['version','backup_id','manifest_sha256','source_commit','schema_version','recipient_sha256','custody_id','state','file_bytes'];
export const fileLimit=name=>name==='COMPLETE'?64n:name==='manifest.json.age'?2n*1024n**2n:MAX_CIPHERTEXT;
function fileSizesValid(s){return s&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).length===bundleNames.length&&bundleNames.every(n=>Object.hasOwn(s,n)&&typeof s[n]==='string'&&/^[1-9][0-9]{0,19}$/.test(s[n])&&BigInt(s[n])<=fileLimit(n));}
export function inventoryDigest(record){
  return digest(JSON.stringify(Object.fromEntries(fields.map(k=>[k,k==='file_bytes'?Object.fromEntries(bundleNames.map(n=>[n,record.file_bytes?.[n]])):record[k]]))));
}
export function validateInventory(record,pin,{bundle,manifestSha256,sourceCommit,schemaVersion,recipientPin}){
  if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==fields.length||!fields.every(k=>Object.hasOwn(record,k))
    ||record.version!==INVENTORY_VERSION||record.state!=='BACKUP_COMPLETED'||!/^studio-backup-[a-f0-9-]{36}$/.test(record.backup_id)
    ||record.backup_id!==basename(bundle)||!hex.test(record.manifest_sha256)||record.manifest_sha256!==manifestSha256
    ||!/^[a-f0-9]{40}$/.test(record.source_commit)||record.source_commit!==sourceCommit||!/^\d{4}$/.test(record.schema_version)||record.schema_version!==schemaVersion
    ||!hex.test(record.recipient_sha256)||record.recipient_sha256!==recipientPin||typeof record.custody_id!=='string'||! /^[A-Za-z0-9._-]{1,80}$/.test(record.custody_id)
    ||!fileSizesValid(record.file_bytes)||!hex.test(pin)||inventoryDigest(record)!==pin)throw new Error('Invalid or untrusted recovery inventory');
  return record;
}
export async function inventoryCandidate(bundle,{sourceCommit,schemaVersion,recipientPin,custodyId}){
  const source=await openDirectory(bundle);
  let manifestSha256;
  const file_bytes={};
  try{
    if(JSON.stringify((await readdir(source.path)).sort())!==JSON.stringify(bundleNames))
      throw new Error('Incomplete or unexpected backup files');
    if((await readStable(join(source.path,'COMPLETE'),64n)).toString('utf8')!==COMPLETE_MARKER)
      throw new Error('Incomplete backup');
    for(const n of bundleNames){
      const f=await stableOpen(join(source.path,n),fileLimit(n));
      try{file_bytes[n]=f.before.size.toString();if(n==='manifest.json.age')manifestSha256=await hashOpened(f);}
      finally{await f.h.close();}
    }
  }finally{await source.h.close();}
  const record={version:INVENTORY_VERSION,backup_id:basename(bundle),manifest_sha256:manifestSha256,source_commit:sourceCommit,
    schema_version:schemaVersion,recipient_sha256:recipientPin,custody_id:custodyId,state:'BACKUP_COMPLETED',file_bytes};
  const pin=inventoryDigest(record);
  validateInventory(record,pin,{bundle,manifestSha256:record.manifest_sha256,sourceCommit,schemaVersion,recipientPin});
  return {record,pin};
}
export async function readInventory(path){
  return JSON.parse((await readStable(path,16384n,{privateFile:true})).toString('utf8'));
}
