import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { AssetTarValidator } from './backup-ustar.mjs';

// Validate on capture and on both recovery passes, without retaining plaintext.
export function payloadVerifier(name, expected){
  if(name!=='database.dump'&&name!=='assets.tar')throw new Error('Unsupported payload');
  const hash=createHash('sha256');
  const tar=name==='assets.tar'?new AssetTarValidator():null;
  let bytes=0n,magic=Buffer.alloc(0);
  return {
    update(chunk){
      bytes+=BigInt(chunk.length);
      if(expected&&bytes>BigInt(expected.bytes))throw new Error('Backup payload length mismatch');
      hash.update(chunk);tar?.update(chunk);
      if(!tar&&magic.length<5)magic=Buffer.concat([magic,chunk.subarray(0,5-magic.length)]);
    },
    finish(){
      const digest=hash.digest('hex');
      if(expected&&(bytes.toString()!==expected.bytes||digest!==expected.sha256))throw new Error('Backup payload integrity mismatch');
      if(tar)tar.finish();else if(magic.toString('ascii')!=='PGDMP')throw new Error('Invalid PostgreSQL custom dump');
    }
  };
}
export function verifyingStream(name,expected){
  const v=payloadVerifier(name,expected);
  return new Transform({
    transform(chunk,_encoding,done){
      try{v.update(chunk);done(null,chunk);}catch(e){done(e);}
    },
    flush(done){try{v.finish();done();}catch(e){done(e);}}
  });
}
