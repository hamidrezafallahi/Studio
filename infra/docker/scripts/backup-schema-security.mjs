// Compare the recovered schema, including ownership, ACL, policy expressions,
// function security attributes, constraints, and triggers, to a clean reference
// built exclusively from the reviewed local migrations. No application starts.
import { createHash } from 'node:crypto';
import { readdir,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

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
async function referenceSql(docker,pg,sql,signal){
  const proc=docker.launch(['exec','-i','--user','postgres',pg,'psql','-X','-q','-w','-U','postgres','-d',reference,'-v','ON_ERROR_STOP=1'],
    {stdio:['pipe','ignore','ignore']});
  const child=proc.child;
  const tasks=[proc.done,pipeline(Readable.from([Buffer.from(sql)]),child.stdin,{signal})];
  try{await Promise.all(tasks);}catch(e){proc.cancel();await Promise.allSettled(tasks);throw e;}
}
// A checkout supports only its explicitly reviewed schema. Old 0007 bundles
// must use the matching reviewed T04.2 checkout; never migrate during recovery.
export const REVIEWED_BACKUP_SCHEMA='0008';
export async function assertReviewedMigrationHistory(migrations){
  if(!Array.isArray(migrations)||migrations.at(-1)?.version!==REVIEWED_BACKUP_SCHEMA)
    throw new Error('Backup/recovery requires reviewed schema '+REVIEWED_BACKUP_SCHEMA);
  const names=(await readdir(migrationDir)).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  const scripts=[];
  for(const name of names){
    const sql=(await readFile(join(migrationDir,name),'utf8')).replaceAll('\r\n','\n');
    scripts.push({version:name.slice(0,4),checksum:createHash('sha256').update(sql).digest('hex'),sql});
  }
  if(JSON.stringify(scripts.map(({version,checksum})=>({version,checksum})))!==JSON.stringify(migrations))
    throw new Error('Recovery migration history differs from reviewed checkout');
  return scripts;
}

// Non-secret structural checks only; never infer publication or fabricate evidence
// for pre-sign/legacy rows without a commitment. The full restored schema is
// separately compared against the migration reference.
export async function assertArticleCommitmentContract(query,pg){
  if(await query(pg,"SELECT count(*) FROM pg_trigger WHERE tgrelid='public.action_intents'::regclass AND tgname='action_intents_receipt_write_once' AND tgfoid='app.guard_article_receipt_commitment()'::regprocedure AND tgenabled='O' AND NOT tgisinternal")!=='1')
    throw new Error('Article receipt write-once trigger missing or disabled');
  if(await query(pg,`SELECT count(*) FROM action_intents WHERE target ? 'article_receipt_hash' AND (
    jsonb_typeof(target) IS DISTINCT FROM 'object' OR
    jsonb_typeof(target->'article_receipt_hash') IS DISTINCT FROM 'string' OR
    (target->>'article_receipt_hash') !~ '^[0-9a-f]{64}$' OR
    jsonb_typeof(target->'content_authority_binding') IS DISTINCT FROM 'string' OR
    (target->>'content_authority_binding') !~ '^[0-9a-f]{64}$' OR
    action_type<>'article_publish' OR channel<>'website' OR format<>'article' OR is_sample)`)!=='0')
    throw new Error('Invalid stored article receipt commitment');
}
export async function assertReviewedSchema({pg,query,docker,migrations,signal}){
  const scripts=await assertReviewedMigrationHistory(migrations);
  signal.throwIfAborted();
  await query(pg,"CREATE DATABASE "+reference+" OWNER studio_migrator TEMPLATE template0 ENCODING 'UTF8'",'postgres');
  {
    await query(pg,'REVOKE ALL ON DATABASE '+reference+' FROM PUBLIC; GRANT CONNECT ON DATABASE '+reference+' TO studio_app;','postgres');
    await referenceSql(docker,pg,'SET ROLE studio_migrator; CREATE TABLE schema_migrations(version text PRIMARY KEY,name text NOT NULL,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now());',signal);
    for(const script of scripts)await referenceSql(docker,pg,'SET ROLE studio_migrator; BEGIN;\n'+script.sql+'\nCOMMIT;',signal);
    const schema=db=>docker(['exec','--user','postgres',pg,'pg_dump','--no-password','-U','postgres','--schema-only','--format=plain','--dbname='+db]);
    const actual=await schema('studio'),expected=await schema(reference);
    if(normalizeSchema(actual)!==normalizeSchema(expected))throw new Error('Restored schema/ACL/ownership/RLS differs from reviewed migrations');
    const actualAcl=await query(pg,dbAclSql,'studio'),expectedAcl=await query(pg,dbAclSql,reference);
    if(actualAcl!==expectedAcl)throw new Error('Restored database ownership or ACL differs from reviewed migrations');
  }
  await query(pg,'DROP DATABASE '+reference,'postgres');
}
