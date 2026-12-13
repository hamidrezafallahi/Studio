import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { deploymentUuid } from './deployment-destination.ts';

export function serverApprovalPath(connectionId: string): string | null {
  return deploymentUuid(connectionId) ? '/run/secrets/studio_approval_' + connectionId + '.pem' : null;
}

/** Linux server only: worker-owned regular 0400 mount. Open without following
 * symlinks or blocking on a FIFO, check descriptor and bound the read. */
export async function readRestrictedApprovalKey(path: string): Promise<Buffer> {
  if (process.platform !== 'linux' || typeof process.geteuid !== 'function') throw Error('Unsupported key custody');
  const uid = process.geteuid();
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o777) !== 0o400 ||
        stat.nlink !== 1 || stat.size < 1 || stat.size > 16384) throw Error('Invalid approval key custody');
    const buffer = Buffer.alloc(16385);
    let offset = 0;
    try {
      while (offset < buffer.length) {
        const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== stat.size || offset > 16384) throw Error('Approval key changed during read');
      return Buffer.from(buffer.subarray(0, offset));
    } finally { buffer.fill(0); }
  } finally { await file.close(); }
}
