// Transaction-scoped PostgreSQL fence. No persistent role or network mutation.
// Operator must still exclude all other Docker/host administrators and writers.
import { createDockerRunner } from './backup-docker.mjs';
import { createInterface } from 'node:readline';
import { abortDeadline } from './backup-limits.mjs';
export const TABLES_SQL="SELECT coalesce(json_agg(format('%I.%I',n.nspname,c.relname) ORDER BY n.nspname,c.relname),'[]'::json) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','app') AND c.relkind IN ('r','p')";
export async function startFence(pg,tables,signal,applicationName='studio-t04-fence-test',docker){
  if(!/^[a-z0-9-]{1,63}$/.test(applicationName))throw new Error('Invalid fence application name');
  if(!Array.isArray(tables)||!tables.length||tables.length>256||tables.some(n=>typeof n!=='string'||!/^(public|app)\.[a-z_][a-z0-9_]*$/.test(n)))
    throw new Error('Unexpected fence table inventory');
  const deadline=abortDeadline(signal);
  docker??=createDockerRunner(deadline);
  const proc=docker.launch(['exec','-i','--env','PGAPPNAME='+applicationName,'--user','postgres',pg,'psql','-X','-qAt','-w','-U','postgres','-d','studio','-v','ON_ERROR_STOP=1'],
    {stdio:['pipe','pipe','ignore'],stream:true});
  const child=proc.child;
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  const iter=lines[Symbol.asyncIterator]();
  let stopped=false;
  const done=proc.closed;
  child.stdin.on('error',()=>{});
  async function line(){
    const t=AbortSignal.timeout(30000);
    let cancel;
    try{
      const answer=await Promise.race([iter.next(),done.then(()=>({done:true})),new Promise((_,reject)=>{
        cancel=()=>reject(new Error('Maintenance fence response timeout'));t.addEventListener('abort',cancel,{once:true});
      })]);
      if(answer.done)throw new Error('Maintenance fence session lost');
      return answer.value;
    }finally{if(cancel)t.removeEventListener('abort',cancel);}
  }
  async function send(sql){
    deadline.throwIfAborted();if(stopped||child.exitCode!==null)throw new Error('Maintenance fence session lost');
    child.stdin.write(sql+'\n');
    return line();
  }
  async function close(){
    if(stopped)return;stopped=true;
    if(!child.stdin.destroyed)child.stdin.end('ROLLBACK;\n\\q\n');
    const timer=setTimeout(()=>proc.cancel(),3000);timer.unref();
    try{await done;}finally{clearTimeout(timer);lines.close();}
  }
  try{
    const first=await send("BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='20s'; SET LOCAL idle_in_transaction_session_timeout='16min'; LOCK TABLE "+tables.join(',')+" IN SHARE MODE NOWAIT; SELECT pg_try_advisory_xact_lock(hashtext('studio_t04_backup'));");
    if(first!=='t')throw new Error('Another maintenance fence is active');
    const result=await send("SELECT pg_backend_pid()::text||':'||pg_export_snapshot();");
    const match=/^([1-9][0-9]*):([0-9A-Fa-f-]+)$/.exec(result);
    if(!match)throw new Error('Invalid exported snapshot');
    const pid=match[1],snapshot=match[2];
    return {pid,snapshot,close,async check(){
      const value=await send("SELECT pg_backend_pid()::text;");
      if(value!==pid)throw new Error('Maintenance fence session changed');
    }};
  }catch(e){await close();throw e;}
}
