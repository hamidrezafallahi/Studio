// Linux operational path: no-follow, nonblocking opens and same descriptor throughout.
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { checkSize } from './backup-limits.mjs';
export async function stableOpen(path,max,{privateFile=false}={}){
  if(process.platform!=='linux')throw new Error('Stable recovery file access requires Linux');
  const h=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const before=await h.stat({bigint:true});
    if(!before.isFile()||before.nlink!==1n)throw new Error('Invalid regular backup or identity file');
    checkSize(before.size,max);
    if(privateFile&&(before.uid!==BigInt(process.getuid())||(before.mode&0o077n)!==0n))
      throw new Error('Private identity/inventory permissions required');
    const unchanged=async()=>{
      const after=await h.stat({bigint:true});
      if(!after.isFile()||after.nlink!==1n||['dev','ino','size','mtimeNs','ctimeNs'].some(k=>before[k]!==after[k]))
        throw new Error('Backup input changed while reading');
    };
    return {h,before,unchanged};
  }catch(e){await h.close();throw e;}
}
export async function readStable(path,max,options){
  const f=await stableOpen(path,max,options);
  let b;
  try{
    b=Buffer.alloc(Number(f.before.size));let offset=0;
    while(offset<b.length){
      const {bytesRead}=await f.h.read(b,offset,b.length-offset,offset);
      if(!bytesRead)throw new Error('Backup input truncated');
      offset+=bytesRead;
    }
    await f.unchanged();return b;
  }catch(e){b?.fill(0);throw e;}finally{await f.h.close();}
}
export async function openDirectory(path){
  if(process.platform!=='linux')throw new Error('Stable recovery directory access requires Linux');
  const h=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_DIRECTORY);
  return {h,path:'/proc/self/fd/'+h.fd};
}

// Hash the already opened descriptor; caller passes the SAME descriptor to age.
// Explicit read positions avoid changing the inherited open-file offset.
export async function hashOpened(f,signal){
  const hash=createHash('sha256');
  const chunk=Buffer.alloc(64*1024);
  let offset=0;
  while(BigInt(offset)<f.before.size){
    signal?.throwIfAborted();
    const length=Number(f.before.size-BigInt(offset)>BigInt(chunk.length)?BigInt(chunk.length):f.before.size-BigInt(offset));
    const {bytesRead}=await f.h.read(chunk,0,length,offset);
    if(!bytesRead)throw new Error('Backup input truncated');
    hash.update(chunk.subarray(0,bytesRead));offset+=bytesRead;
  }
  await f.unchanged();
  return hash.digest('hex');
}
