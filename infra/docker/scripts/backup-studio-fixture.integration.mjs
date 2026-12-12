// Synthetic full-schema recovery fixture, imported only by disposable CI/owner drill.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVault } from '../../../packages/security/src/vault.ts';
import { AssetStore } from '../../../packages/media/src/store.ts';

const migrationsDir=fileURLToPath(new URL('../../../packages/data/migrations/',import.meta.url));
const marker='T04-public-synthetic-vault-marker-not-a-credential';
const hash='a'.repeat(64), due="2026-01-01T00:00:00Z";
const lit=x=>"'"+String(x).replaceAll("'","''")+"'";
function sql(docker,pg,input,db='studio'){
  docker(['exec','-i','--user','postgres',pg,'psql','-X','-w','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],{input});
}
export async function seedStudio({docker,query,pg,root,mount}){
  assert.ok(process.env.STUDIO_T04_DISPOSABLE_DRILL==='1'||(process.env.GITHUB_ACTIONS==='true'&&process.env.CI==='true'));
  query(pg,'CREATE ROLE studio_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION; CREATE ROLE studio_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;','postgres');
  query(pg,"CREATE DATABASE studio OWNER studio_migrator TEMPLATE template0 ENCODING 'UTF8'",'postgres');
  query(pg,'REVOKE ALL ON DATABASE studio FROM PUBLIC; GRANT CONNECT ON DATABASE studio TO studio_app;','postgres');
  sql(docker,pg,'SET ROLE studio_migrator; CREATE TABLE schema_migrations(version text PRIMARY KEY,name text NOT NULL,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now());');
  const migrations=[];
  for(const name of (await readdir(migrationsDir)).filter(x=>/^\d{4}_[a-z0-9_]+\.sql$/.test(x)).sort()){
    const content=(await readFile(join(migrationsDir,name),'utf8')).replaceAll('\r\n','\n');
    const version=name.slice(0,4),checksum=createHash('sha256').update(content).digest('hex');
    sql(docker,pg,'SET ROLE studio_migrator; BEGIN;\n'+content+'\nINSERT INTO schema_migrations(version,name,checksum) VALUES ('+[version,name.replace(/\.sql$/,''),checksum].map(lit).join(',')+'); COMMIT;');
    migrations.push({version,checksum});
  }
  assert.equal(migrations.at(-1).version,'0008','review this fixture before changing the source schema');
  const workspace=randomUUID(),brand=randomUUID(),otherBrand=randomUUID(),secretId=randomUUID(),connection=randomUUID();
  const contentIds=[randomUUID(),randomUUID(),randomUUID()];
  const intents=[randomUUID(),randomUUID(),randomUUID()];
  const assetId=randomUUID();
  const key=randomBytes(32),keyPath=join(root,'synthetic-vault-master');
  await writeFile(keyPath,key,{flag:'wx',mode:0o600});
  const binding={workspace_id:workspace,brand_id:brand,secret_id:secretId};
  const sealed=createVault(key).seal(marker,binding);key.fill(0);
  const bytes=Buffer.from('T04 synthetic content-addressed asset bytes');
  const assetStore=new AssetStore(join(root,'fixture-asset-store'));
  const asset=await assetStore.put(workspace,brand,bytes);
  const h=asset.checksum;
  assert.equal(h,createHash('sha256').update(bytes).digest('hex'));
  // Transfer only this synthetic content-addressed asset to the isolated test source.
  docker(['run','--rm','-i','--network','none',...mount,'--entrypoint','/bin/sh','postgres:18','-ec',
    'mkdir -p "/var/lib/studio/assets/$1"; cat >"/var/lib/studio/assets/$2"; chmod -R a+rX /var/lib/studio/assets',
    'sh',asset.storage_key.split('/').slice(0,-1).join('/'),asset.storage_key],{input:bytes});
  const q=lit;
  const rows=[
    'INSERT INTO workspaces(id,name) VALUES ('+q(workspace)+", 'synthetic DR workspace');",
    'INSERT INTO brands(id,workspace_id,name,industry_pack_id,industry_pack_version,is_sample,timezone,locale) VALUES '+
      [brand,otherBrand].map((id,i)=>'('+[id,workspace,'synthetic DR brand '+i,'generic','1'].map(q).join(',')+",true,'UTC','fa')").join(',')+';',
    'INSERT INTO secret_vault(id,workspace_id,brand_id,purpose,ciphertext,wrapped_key,key_version) VALUES ('+
      [secretId,workspace,brand,'synthetic-test'].map(q).join(',')+',decode('+q(sealed.ciphertext.toString('hex'))+",'hex'),decode("+q(sealed.wrapped_key.toString('hex'))+",'hex'),"+sealed.key_version+');',
    'INSERT INTO connections(id,workspace_id,brand_id,provider,label,status,is_sample,auth_kind,secret_ref) VALUES ('+
      [connection,workspace,brand,'fake','synthetic DR connection','active'].map(q).join(',')+",true,'api_key',"+q('secret://vault/'+secretId)+');',
    'INSERT INTO assets(id,workspace_id,brand_id,kind,provenance,mime,byte_size,checksum,filename,title_fa,license,consent,storage_key,is_sample,created_by) VALUES ('+
      [assetId,workspace,brand,'image','sample','image/png'].map(q).join(',')+','+asset.byte_size+','+
      [h,'synthetic.png','synthetic DR asset','synthetic only','not_applicable',asset.storage_key].map(q).join(',')+",true,'test');",
    'INSERT INTO telegram_bots(workspace_id,poll_offset,status,telegram_user_id,chat_id,selected_brand_id) VALUES ('+q(workspace)+",123,'paired',123,456,"+q(brand)+');',
    'INSERT INTO telegram_seen_updates(workspace_id,update_id) VALUES ('+q(workspace)+',122);'
  ];
  for(let i=0;i<3;i++){
    const state=['authorized','unknown','succeeded'][i];
    rows.push('INSERT INTO content_items(id,workspace_id,brand_id,channel,format,pillar,title_fa,state,current_revision,is_sample,created_by) VALUES ('+
      [contentIds[i],workspace,brand,'instagram','post','test','synthetic DR content '+i,['scheduled','publishing_unknown','published'][i]].map(q).join(',')+",1,true,'test');");
    rows.push('INSERT INTO content_revisions(workspace_id,brand_id,content_id,revision,text,asset_ids,qa_result,hash,generator,created_by) VALUES ('+
      [workspace,brand,contentIds[i]].map(q).join(',')+",1,'synthetic text',"+q(JSON.stringify([assetId]))+"::jsonb,'{}',"+q(hash)+",'{}','test');");
    rows.push('INSERT INTO action_intents(id,workspace_id,brand_id,actor_id,action_type,category,connection_id,content_id,content_revision,channel,format,target,payload_ref,payload_hash,idempotency_key,request_hash,provider_key,estimated_cost,state,policy_revision,policy_reason,scheduled_at_utc,expires_at,is_sample) VALUES ('+
      [intents[i],workspace,brand,'test','article_publish','external_publish',connection,contentIds[i]].map(q).join(',')+
      ",1,'instagram','post','{}','synthetic',"+[hash,'synthetic-intent-'+i,hash,'synthetic-provider-'+i].map(q).join(',')+
      ",'{}',"+q(state)+",1,'synthetic',"+q(due)+","+q('2027-01-01T00:00:00Z')+',true);');
  }
  rows.push('INSERT INTO approvals(workspace_id,brand_id,intent_id,payload_hash,approver_id,decision,policy_revision,approved_at,expires_at) VALUES ('+
    [workspace,brand,intents[0],hash,randomUUID(),'approved'].map(q).join(',')+",1,"+q(due)+","+q('2027-01-01T00:00:00Z')+');');
  rows.push('INSERT INTO outbox_events(workspace_id,brand_id,aggregate_id,aggregate_version,event_type,correlation_id,dedupe_key) VALUES ('+
    [workspace,brand,intents[0]].map(q).join(',')+",1,'intent.authorized','synthetic','synthetic-outbox');");
  rows.push('INSERT INTO jobs(workspace_id,brand_id,kind,ref_id,dedupe_key,status,run_at,attempts,lease_owner,lease_expires_at) VALUES '+
    '('+[workspace,brand,'publish',intents[0],'synthetic-job-queued','queued',due].map(q).join(',')+',0,NULL,NULL),'+
    '('+[workspace,brand,'reconcile',intents[1],'synthetic-job-expired','running',due].map(q).join(',')+',1,'+q('old-worker')+','+q(due)+');');
  rows.push('INSERT INTO publications(intent_id,workspace_id,brand_id,connection_id,content_id,content_revision,external_id,verification,is_sample,published_at) VALUES ('+
    [intents[2],workspace,brand,connection,contentIds[2]].map(q).join(',')+",1,'synthetic-receipt','provider',true,"+q(due)+');');
  // Two synthetic website intents on a distinct non-sample brand. No actual
  // credential, provider endpoint, worker, or signing key is configured.
  const websiteBrand=randomUUID(),websiteConnection=randomUUID();
  const websiteIds=[randomUUID(),randomUUID()],websiteIntents=[randomUUID(),randomUUID()];
  const receipt='b'.repeat(64),authority='c'.repeat(64);
  rows.push('INSERT INTO brands(id,workspace_id,name,industry_pack_id,industry_pack_version,is_sample,timezone,locale) VALUES ('+
    [websiteBrand,workspace,'synthetic website','generic','1'].map(q).join(',')+",false,'UTC','fa');");
  rows.push('INSERT INTO connections(id,workspace_id,brand_id,provider,label,status,is_sample,auth_kind) VALUES ('+
    [websiteConnection,workspace,websiteBrand,'cms','synthetic DR website','active'].map(q).join(',')+",false,'oauth2');");
  for(let i=0;i<2;i++){
    rows.push('INSERT INTO content_items(id,workspace_id,brand_id,channel,format,pillar,title_fa,state,current_revision,is_sample,created_by) VALUES ('+
      [websiteIds[i],workspace,websiteBrand,'website','article','test','synthetic website '+i,'publishing_unknown'].map(q).join(',')+",1,false,'test');");
    rows.push('INSERT INTO content_revisions(workspace_id,brand_id,content_id,revision,text,asset_ids,qa_result,hash,generator,created_by) VALUES ('+
      [workspace,websiteBrand,websiteIds[i]].map(q).join(',')+",1,'synthetic text','[]','{}',"+q(hash)+",'{}','test');");
    rows.push('INSERT INTO action_intents(id,workspace_id,brand_id,actor_id,action_type,category,connection_id,content_id,content_revision,channel,format,target,payload_ref,payload_hash,idempotency_key,request_hash,provider_key,estimated_cost,state,policy_revision,policy_reason,scheduled_at_utc,expires_at,is_sample) VALUES ('+
      [websiteIntents[i],workspace,websiteBrand,'test','article_publish','external_publish',websiteConnection,websiteIds[i]].map(q).join(',')+
      ",1,'website','article',"+q(JSON.stringify({content_authority_binding:authority}))+"::jsonb,'synthetic',"+
      [hash,'website-intent-'+i,hash,'website-provider-'+i].map(q).join(',')+
      ",'{}','executing',1,'synthetic',"+q(due)+","+q('2027-01-01T00:00:00Z')+",false);");
  }
  rows.push("INSERT INTO jobs(workspace_id,brand_id,kind,ref_id,dedupe_key,status,run_at) VALUES ("+
    [workspace,websiteBrand,'reconcile',websiteIntents[0],'website-reconcile-committed','queued',due].map(q).join(',')+"),("+
    [workspace,websiteBrand,'reconcile',websiteIntents[1],'website-reconcile-uncommitted','queued',due].map(q).join(',')+");");
  sql(docker,pg,rows.join('\n'));
  // Initialize the commitment via the actual application role and write-once
  // UPDATE, never by inserting a marker or disabling its trigger.
  sql(docker,pg,"BEGIN; SET LOCAL ROLE studio_app; SELECT set_config('app.workspace_id',"+q(workspace)+",true),set_config('app.brand_id',"+q(websiteBrand)+",true); "+
    "UPDATE action_intents SET target=jsonb_set(target,'{article_receipt_hash}',to_jsonb("+q(receipt)+"::text)),version=version+1 WHERE id="+q(websiteIntents[0])+"; "+
    "UPDATE action_intents SET state='unknown',version=version+1 WHERE id IN ("+websiteIntents.map(q).join(',')+"); COMMIT;");
  assert.equal(query(pg,"SELECT count(*) FROM action_intents WHERE id IN ("+websiteIntents.map(q).join(',')+") AND state='unknown'"),'2');
  assert.equal(query(pg,"SELECT target->>'article_receipt_hash' FROM action_intents WHERE id="+q(websiteIntents[0])),receipt);
  return {workspace,brand,otherBrand,secretId,binding,keyPath,asset,bytes,migrations,websiteBrand,websiteIntents,receipt,authority};
}
function safetySnapshot(query,pg){
  return {
    intents:query(pg,"SELECT json_agg(row_to_json(t) ORDER BY idempotency_key) FROM (SELECT id,idempotency_key,provider_key,state,attempts,target,version,connection_id,content_id,content_revision,payload_hash FROM action_intents) t"),
    jobs:query(pg,"SELECT json_agg(row_to_json(t) ORDER BY dedupe_key) FROM (SELECT dedupe_key,status,attempts,lease_owner,lease_expires_at,run_at FROM jobs) t"),
    outbox:query(pg,"SELECT json_agg(row_to_json(t) ORDER BY dedupe_key) FROM (SELECT dedupe_key,dispatched_at FROM outbox_events) t"),
    receipts:query(pg,"SELECT json_agg(row_to_json(t) ORDER BY external_id) FROM (SELECT external_id,verification FROM publications) t"),
    telegram:query(pg,"SELECT json_agg(row_to_json(t)) FROM (SELECT poll_offset,status,chat_id,selected_brand_id FROM telegram_bots) t"),
    seen:query(pg,'SELECT count(*) FROM telegram_seen_updates'),
    approvals:query(pg,'SELECT count(*) FROM approvals')
  };
}
export async function verifyStudio({docker,query,source,restored,fixture}){
  const pg=restored.postgresContainer,f=fixture;
  const migrationRows=JSON.parse(query(pg,"SELECT json_agg(json_build_object('version',version,'checksum',checksum) ORDER BY version) FROM schema_migrations"));
  assert.deepEqual(migrationRows,f.migrations);
  assert.equal(query(pg,"SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.secret_vault'::regclass"),'studio_migrator');
  assert.equal(query(pg,"SELECT relrowsecurity FROM pg_class WHERE oid='public.secret_vault'::regclass"),'t');
  assert.equal(query(pg,"SELECT has_table_privilege('studio_app','public.secret_vault','SELECT')"),'t');
  // Real Vault class decrypts a real restored secret_vault row with separate synthetic key.
  const row=JSON.parse(query(pg,"SELECT json_build_object('ciphertext',encode(ciphertext,'hex'),'wrapped_key',encode(wrapped_key,'hex'),'key_version',key_version) FROM secret_vault WHERE id="+lit(f.secretId)));
  const sealed={ciphertext:Buffer.from(row.ciphertext,'hex'),wrapped_key:Buffer.from(row.wrapped_key,'hex'),key_version:row.key_version};
  const key=await readFile(f.keyPath),wrong=randomBytes(32);
  try{
    assert.equal(createVault(key).open(sealed,f.binding),marker);
    assert.throws(()=>createVault(key).open(sealed,{...f.binding,brand_id:f.otherBrand}));
    assert.throws(()=>createVault(wrong).open(sealed,f.binding));
  }finally{key.fill(0);wrong.fill(0);}
  const scope=(brand)=>"SET ROLE studio_app; SELECT set_config('app.workspace_id',"+lit(f.workspace)+",false),set_config('app.brand_id',"+lit(brand)+",false); SELECT count(*) FROM secret_vault;";
  assert.equal(query(pg,scope(f.brand)).split('\n').at(-1),'1');
  assert.equal(query(pg,scope(f.otherBrand)).split('\n').at(-1),'0');
  // Read actual asset by its restored database key and check all bytes.
  const asset=JSON.parse(query(pg,"SELECT json_build_object('storage_key',storage_key,'checksum',checksum,'byte_size',byte_size::text) FROM assets"));
  assert.equal(asset.storage_key,f.asset.storage_key);
  assert.equal(asset.checksum,f.asset.checksum);
  const data=docker(['run','--rm','--network','none','--read-only','--user','1000:1000','--mount',
    'type=volume,source='+restored.assetsVolume+',target=/assets,readonly','--entrypoint','/bin/cat','postgres:18','/assets/'+asset.storage_key]);
  assert.deepEqual(data,f.bytes);
  assert.equal(String(data.length),asset.byte_size);
  assert.equal(createHash('sha256').update(data).digest('hex'),asset.checksum);
  // Due jobs and an expired lease must remain unchanged, not consumed by a recovery worker.
  const before=safetySnapshot(query,source);
  assert.deepEqual(safetySnapshot(query,pg),before);
  await new Promise(resolve=>setTimeout(resolve,5500)); // longer than normal 5s worker tick
  assert.deepEqual(safetySnapshot(query,pg),before);
  assert.equal(query(pg,"SELECT count(*) FROM jobs WHERE run_at<now() AND status IN ('queued','running')"),'4');
  const [committed,uncommitted]=f.websiteIntents.map(lit);
  assert.equal(query(pg,"SELECT target->>'article_receipt_hash' FROM action_intents WHERE id="+committed),f.receipt);
  assert.equal(query(pg,"SELECT target ? 'article_receipt_hash' FROM action_intents WHERE id="+uncommitted),'f');
  assert.equal(query(pg,"SELECT count(*) FROM action_intents WHERE state='unknown' AND id IN ("+committed+","+uncommitted+")"),'2');
  const app=(brand,statement)=>"BEGIN; SET LOCAL ROLE studio_app; SELECT set_config('app.workspace_id',"+lit(f.workspace)+",true),set_config('app.brand_id',"+lit(brand)+",true); "+statement+"; ROLLBACK;";
  // Exercise restored trigger and uniqueness under the real app role while
  // keeping NOLOGIN and rolling back every successful probe. Never run workers.
  const expectDbError=(statement,pattern)=>assert.throws(()=>query(pg,app(f.websiteBrand,statement)),e=>pattern.test(String(e.stderr??e.message)));
  expectDbError("UPDATE action_intents SET target=target-'article_receipt_hash' WHERE id="+committed,/write-once/);
  expectDbError("UPDATE action_intents SET target=jsonb_set(target,'{article_receipt_hash}',to_jsonb(repeat('0',64))) WHERE id="+committed,/write-once/);
  expectDbError("UPDATE action_intents SET target=jsonb_set(target,'{content_authority_binding}',to_jsonb(repeat('0',64))) WHERE id="+committed,/write-once/);
  expectDbError("UPDATE action_intents SET target=jsonb_set(target,'{article_receipt_hash}',to_jsonb(repeat('0',64))),version=version+1 WHERE id="+uncommitted,/invalid article receipt commitment/);
  const duplicate=(extra)=>"INSERT INTO action_intents SELECT (jsonb_populate_record(NULL::action_intents,to_jsonb(a)||jsonb_build_object('id',uuidv7(),'state','failed','target',target-'article_receipt_hash'"+extra+"))).* FROM action_intents a WHERE id="+committed;
  expectDbError(duplicate(",'provider_key','fixture-new-provider'"),/action_intents_idempotency_key/);
  expectDbError(duplicate(",'idempotency_key','fixture-new-idempotency'"),/action_intents_provider_key/);
  const invisible="DO $$ BEGIN IF EXISTS(SELECT 1 FROM action_intents WHERE id="+committed+") THEN RAISE EXCEPTION 'cross-tenant visibility'; END IF; UPDATE action_intents SET target=target-'article_receipt_hash' WHERE id="+committed+"; IF FOUND THEN RAISE EXCEPTION 'cross-tenant write'; END IF; END $$";
  query(pg,app(f.otherBrand,invisible));
  query(pg,app(f.websiteBrand,"DO $$ BEGIN UPDATE action_intents SET state='manual_required',version=version+1 WHERE id="+committed+"; IF NOT FOUND THEN RAISE EXCEPTION 'ordinary transition blocked'; END IF; END $$"));
  assert.deepEqual(safetySnapshot(query,pg),before);
  console.log('T05 DR 0008 PASS: committed and uncommitted unknown intents, trigger, idempotency, RLS and rollback-only transition preserved');
  assert.equal(query(pg,"SELECT count(*) FROM pg_roles WHERE rolname IN ('studio_app','studio_migrator') AND NOT rolcanlogin"),'2');
  assert.equal(docker(['ps','-aq','--no-trunc','--filter','label=studio.recovery.id='+restored.project],{encoding:'utf8'}).trim(),pg);
}
