// Compare the recovered schema, including ownership, ACL, policy expressions,
// function security attributes, constraints, and triggers, to a clean reference
// built exclusively from the reviewed local migrations. No application starts.
import { createHash } from 'node:crypto';
import { readdir,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { childExit } from './backup-encrypted.mjs';
import { abortDeadline } from './backup-limits.mjs';

const migrationDir=fileURLToPath(new URL('../../../packages/data/migrations/',import.meta.url));
const reference='studio_recovery_reference';
const dbAclSql=String.raw`
SELECT json_build_object('owner',pg_get_userbyid(datdba),'allowconn',datallowconn,'acl',
 (SELECT coalesce(json_agg(json_build_array(pg_get_userbyid(grantor),CASE WHEN grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(grantee) END,privilege_type,is_grantable)
 ORDER BY grantor,grantee,privilege_type,is_grantable),'[]'::json) FROM aclexplode(coalesce(datacl,acldefault('d',datdba)))))
 FROM pg_database WHERE datname=current_database()`;
export function normalizeSchema(text){
  return text.replaceAll('\r\n','\n').split('\n').filter(l=>!/^\\(?:un)?restrict [A-Za-z0-9]+$/.test(l)).join('\n').trim();
}
async function referenceSql(pg,sql,signal){
  const child=spawn('docker',['exec','-i','--user','postgres',pg,'psql','-X','-q','-w','-U','postgres','-d',reference,'-v','ON_ERROR_STOP=1'],
    {stdio:['pipe','ignore','ignore'],signal:abortDeadline(signal,120000),killSignal:'SIGKILL'});
  const tasks=[childExit(child,'reference schema migration'),pipeline(Readable.from([Buffer.from(sql)]),child.stdin,{signal})];
  try{await Promise.all(tasks);}catch(e){child.kill('SIGKILL');await Promise.allSettled(tasks);throw e;}
}
export async function assertReviewedSchema({pg,query,docker,migrations,signal}){
  const names=(await readdir(migrationDir)).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  const scripts=[];
  for(const name of names){
    const sql=(await readFile(join(migrationDir,name),'utf8')).replaceAll('\r\n','\n');
    scripts.push({version:name.slice(0,4),checksum:createHash('sha256').update(sql).digest('hex'),sql});
  }
  if(JSON.stringify(scripts.map(({version,checksum})=>({version,checksum})))!==JSON.stringify(migrations))
    throw new Error('Recovery migration history differs from reviewed checkout');
  signal.throwIfAborted();
  await query(pg,"CREATE DATABASE "+reference+" OWNER studio_migrator TEMPLATE template0 ENCODING 'UTF8'",'postgres');
  try{
    await query(pg,'REVOKE ALL ON DATABASE '+reference+' FROM PUBLIC; GRANT CONNECT ON DATABASE '+reference+' TO studio_app;','postgres');
    await referenceSql(pg,'SET ROLE studio_migrator; CREATE TABLE schema_migrations(version text PRIMARY KEY,name text NOT NULL,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now());',signal);
    for(const script of scripts)await referenceSql(pg,'SET ROLE studio_migrator; BEGIN;\n'+script.sql+'\nCOMMIT;',signal);
    const schema=db=>docker(['exec','--user','postgres',pg,'pg_dump','--no-password','-U','postgres','--schema-only','--format=plain','--dbname='+db]);
    const [actual,expected]=await Promise.all([schema('studio'),schema(reference)]);
    if(normalizeSchema(actual)!==normalizeSchema(expected))throw new Error('Restored schema/ACL/ownership/RLS differs from reviewed migrations');
    const [actualAcl,expectedAcl]=await Promise.all([query(pg,dbAclSql,'studio'),query(pg,dbAclSql,reference)]);
    if(actualAcl!==expectedAcl)throw new Error('Restored database ownership or ACL differs from reviewed migrations');
  }finally{await query(pg,'DROP DATABASE '+reference,'postgres');}
}
