// Unix private-directory checks; Windows host ACLs remain an operator gate.
import { realpath, stat } from 'node:fs/promises';
export async function privateRoot(path){
  const root=await realpath(path);
  const s=await stat(root);
  if(!s.isDirectory())throw new Error('Private directory required');
  if(process.platform!=='win32'&&((s.mode&0o077)!==0||s.uid!==process.getuid()))
    throw new Error('Private directory must be owned by the operator and deny group/other access');
  return root;
}
