// Restricted USTAR validator for Studio asset archives. No extraction occurs here.
import { createHash } from 'node:crypto';
const ZERO = Buffer.alloc(512);
function octal(bytes) {
  // Buffer's ASCII decoding masks the high bit; reject base-256/non-ASCII
  // before parsing so validator and extractor cannot disagree on size/mode.
  if(bytes.some(b=>b!==0&&b!==32&&(b<48||b>55)))throw new Error('Invalid USTAR number');
  const match = /^ *([0-7]+)[\0 ]*$/.exec(bytes.toString('ascii'));
  if (!match) throw new Error('Invalid USTAR number');
  return BigInt('0o'+match[1]);
}
function field(bytes) {
  const end = bytes.indexOf(0);
  const raw = end < 0 ? bytes : bytes.subarray(0,end);
  if (end >= 0 && bytes.subarray(end).some(b=>b!==0)) throw new Error('Invalid USTAR text padding');
  if (raw.some(b=>b<32||b>126)) throw new Error('Non-ASCII USTAR path');
  return raw.toString('ascii');
}
export class AssetTarValidator {
  #header = Buffer.alloc(0);
  #remaining = 0n;
  #padding = 0;
  #zeros = 0;
  #entries = new Map();
  #total = 0n;
  #root = false;
  #active = null;
  #onFile;
  constructor({onFile}={}){this.#onFile=onFile;}
  #finishFile(){
    if(this.#active){const {path,size,hash}=this.#active;this.#onFile(path,size,hash.digest('hex'));this.#active=null;}
  }
  update(input) {
    this.#total += BigInt(input.length);
    let offset=0;
    while(offset<input.length){
      if(this.#remaining>0n){
        const take=Number(this.#remaining<BigInt(input.length-offset)?this.#remaining:BigInt(input.length-offset));
        this.#active?.hash.update(input.subarray(offset,offset+take));
        this.#remaining-=BigInt(take); offset+=take;
        if(this.#remaining===0n)this.#finishFile();
        continue;
      }
      if(this.#padding){
        const take=Math.min(this.#padding,input.length-offset);
        if(input.subarray(offset,offset+take).some(b=>b!==0)) throw new Error('Nonzero USTAR padding');
        this.#padding-=take; offset+=take; continue;
      }
      const take=Math.min(512-this.#header.length,input.length-offset);
      this.#header=Buffer.concat([this.#header,input.subarray(offset,offset+take)]);
      offset+=take;
      if(this.#header.length!==512)continue;
      const h=this.#header; this.#header=Buffer.alloc(0);
      if(h.equals(ZERO)){this.#zeros++;continue;}
      if(this.#zeros)throw new Error('Data after USTAR terminator');
      this.#parse(h);
    }
  }
  #parse(h) {
    if(!h.subarray(257,263).equals(Buffer.from('ustar\0'))||h.toString('ascii',263,265)!=='00')
      throw new Error('Only USTAR archive allowed');
    let checksum=0; for(let i=0;i<512;i++)checksum+=i>=148&&i<156?32:h[i];
    if(octal(h.subarray(148,156))!==BigInt(checksum))throw new Error('USTAR checksum mismatch');
    const type=h[156], dir=type===53;
    if(!dir&&type!==48&&type!==0)throw new Error('Unsafe USTAR entry type');
    if(h.subarray(157,257).some(b=>b!==0))throw new Error('USTAR link rejected');
    const mode=octal(h.subarray(100,108));
    if((mode&0o7000n)!==0n)throw new Error('Unsafe USTAR mode');
    const prefix=field(h.subarray(345,500)), name=field(h.subarray(0,100));
    let path=prefix?prefix+'/'+name:name;
    const size=octal(h.subarray(124,136));
    if(dir&&size!==0n)throw new Error('Invalid directory size');
    if(path==='./'||path==='.'){
      if(!dir||this.#root||this.#entries.size)throw new Error('Invalid archive root');
      this.#root=true; return;
    }
    if(!this.#root)throw new Error('Missing archive root');
    if(path.startsWith('./'))path=path.slice(2);
    if(dir&&path.endsWith('/'))path=path.slice(0,-1);
    const parts=path.split('/');
    if(!/^[A-Za-z0-9._/-]+$/.test(path)||parts.some(p=>!p||p==='.'||p==='..'))
      throw new Error('Unsafe USTAR path');
    if(this.#entries.has(path)||this.#entries.size>=200000)throw new Error('Duplicate or excessive archive entry');
    if(parts.length>1&&this.#entries.get(parts.slice(0,-1).join('/'))!=='dir')
      throw new Error('Missing or non-directory archive parent');
    this.#entries.set(path,dir?'dir':'file');
    this.#remaining=size;
    if(!dir&&this.#onFile){this.#active={path,size,hash:createHash('sha256')};if(size===0n)this.#finishFile();}
    this.#padding=Number((512n-(size%512n))%512n);
  }
  finish(){
    if(!this.#root||this.#header.length||this.#remaining||this.#padding||this.#zeros<2||this.#total%512n)
      throw new Error('Incomplete USTAR archive');
    return this.#entries.size;
  }
}
