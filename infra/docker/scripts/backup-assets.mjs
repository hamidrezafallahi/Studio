// Schema 0009 retains the reviewed 0007 asset reference contract: migrations 0008/0009 change receipt and intent constraints, not asset tables or references. Later migrations require review.
import { AssetTarValidator } from './backup-ustar.mjs';
import { createHash } from 'node:crypto';
import { MAX_PAYLOAD,checkSize } from './backup-limits.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{64}$/;
export const ASSET_ROWS_SQL="SELECT coalesce(json_agg(row_to_json(a) ORDER BY storage_key,id),'[]'::json) FROM (SELECT id,workspace_id,brand_id,storage_key,checksum,byte_size::text FROM assets LIMIT 20001) a";
export const ASSET_REFS_SQL=String.raw`
SELECT (
 (SELECT count(*) FROM content_revisions WHERE jsonb_typeof(asset_ids)<>'array')
 +(SELECT count(*) FROM content_revisions c CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.asset_ids)='array' THEN c.asset_ids ELSE '[]'::jsonb END) j(value)
   LEFT JOIN assets a ON a.id::text=j.value#>>'{}' AND a.workspace_id=c.workspace_id AND a.brand_id=c.brand_id
   WHERE jsonb_typeof(j.value)<>'string' OR a.id IS NULL)
 +(SELECT count(*) FROM assets a LEFT JOIN assets p ON p.id=a.parent_asset_id AND p.workspace_id=a.workspace_id AND p.brand_id=a.brand_id
   WHERE a.parent_asset_id IS NOT NULL AND p.id IS NULL)
 +(SELECT count(*) FROM zernio_media_uploads z LEFT JOIN assets a ON a.id=z.asset_id AND a.workspace_id=z.workspace_id AND a.brand_id=z.brand_id
   WHERE a.id IS NULL OR a.version<>z.asset_version OR a.checksum<>z.checksum)
)::text`;
export function expectedAssets(rows){
  if(!Array.isArray(rows)||rows.length>20000)throw new Error('Asset inventory exceeds reviewed row limit');
  const map=new Map();
  for(const a of rows){
    if(!uuid.test(a.workspace_id)||!uuid.test(a.brand_id)||!uuid.test(a.id)||!hex.test(a.checksum)||!/^[1-9]\d*$/.test(a.byte_size)
      ||a.storage_key!==a.workspace_id+'/'+a.brand_id+'/'+a.checksum.slice(0,2)+'/'+a.checksum)
      throw new Error('Invalid scoped asset storage key or metadata');
    const size=BigInt(a.byte_size);
    if(map.has(a.storage_key)&&(map.get(a.storage_key).size!==size||map.get(a.storage_key).checksum!==a.checksum))
      throw new Error('Conflicting asset storage reference');
    map.set(a.storage_key,{size,checksum:a.checksum});
  }
  return map;
}
export async function collectAssetRows(query,pg){
  if(await query(pg,ASSET_REFS_SQL)!=='0')throw new Error('Dangling or inconsistent asset reference');
  const rows=JSON.parse(await query(pg,ASSET_ROWS_SQL));
  expectedAssets(rows);
  return rows;
}
// Verify every referenced path/size/hash from a streaming archive. Unreferenced
// files are counted/reported, never deleted (e.g. crash leftovers).
export function assetArchiveVerifier(rows,maxBytes=MAX_PAYLOAD){
  checkSize(maxBytes);
  let total=0n;
  const remaining=expectedAssets(rows);
  const seen=new Set(),hash=createHash('sha256');
  let fileCount=0,orphanCount=0;
  const tar=new AssetTarValidator({onFile(path,size,digest){
    fileCount++;
    const expected=remaining.get(path);
    if(!expected){orphanCount++;return;}
    if(size!==expected.size||digest!==expected.checksum)throw new Error('Asset checksum or byte size mismatch');
    seen.add(path);remaining.delete(path);
  }});
  return {
    update(chunk){total+=BigInt(chunk.length);checkSize(total,maxBytes);hash.update(chunk);tar.update(chunk);},
    finish(){
      tar.finish();
      if(remaining.size)throw new Error('Missing referenced asset');
      return {files:fileCount,referenced:seen.size,orphans:orphanCount,archiveSha256:hash.digest('hex')};
    }
  };
}
