// Pins MUST be supplied from a separate authenticated owner-approved inventory.
import { createHash } from 'node:crypto';
import { basename,join } from 'node:path';
import { readStable } from './backup-stable-file.mjs';
const hexPattern=/^[a-f0-9]{64}$/;
const hex={test:v=>typeof v==='string'&&hexPattern.test(v)};
export const digest=b=>createHash('sha256').update(b).digest('hex');
export function approvedRecipient(recipient,pin){
  if(typeof recipient!=='string'||!/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(recipient)||!hex.test(pin)||digest(recipient)!==pin)
    throw new Error('Recipient does not match independently approved fingerprint');
}
const fields=['version','backup_id','manifest_sha256','source_commit','schema_version','recipient_sha256','custody_id','state'];
export function inventoryDigest(record){
  return digest(JSON.stringify(Object.fromEntries(fields.map(k=>[k,record[k]]))));
}
export function validateInventory(record,pin,{bundle,manifestSha256,sourceCommit,schemaVersion,recipientPin}){
  if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==fields.length||!fields.every(k=>Object.hasOwn(record,k))
    ||record.version!==1||record.state!=='BACKUP_COMPLETED'||!/^studio-backup-[a-f0-9-]{36}$/.test(record.backup_id)
    ||record.backup_id!==basename(bundle)||!hex.test(record.manifest_sha256)||record.manifest_sha256!==manifestSha256
    ||!/^[a-f0-9]{40}$/.test(record.source_commit)||record.source_commit!==sourceCommit||!/^\d{4}$/.test(record.schema_version)||record.schema_version!==schemaVersion
    ||!hex.test(record.recipient_sha256)||record.recipient_sha256!==recipientPin||typeof record.custody_id!=='string'||! /^[A-Za-z0-9._-]{1,80}$/.test(record.custody_id)
    ||!hex.test(pin)||inventoryDigest(record)!==pin)throw new Error('Invalid or untrusted recovery inventory');
  return record;
}
export async function inventoryCandidate(bundle,{sourceCommit,schemaVersion,recipientPin,custodyId}){
  const manifest=await readStable(join(bundle,'manifest.json.age'),2n*1024n**2n);
  const record={version:1,backup_id:basename(bundle),manifest_sha256:digest(manifest),source_commit:sourceCommit,
    schema_version:schemaVersion,recipient_sha256:recipientPin,custody_id:custodyId,state:'BACKUP_COMPLETED'};
  const pin=inventoryDigest(record);
  validateInventory(record,pin,{bundle,manifestSha256:record.manifest_sha256,sourceCommit,schemaVersion,recipientPin});
  return {record,pin};
}
export async function readInventory(path){
  return JSON.parse((await readStable(path,16384n,{privateFile:true})).toString('utf8'));
}
