// A local CLI exit is NOT evidence that a daemon-side request finished.
// Never retry lifecycle mutations automatically. Cleanup gets a separate budget.
import { spawn } from 'node:child_process';
import { abortDeadline } from './backup-limits.mjs';
export const CLEANUP_TIMEOUT=120000;
export function childClosed(child){
  return new Promise(resolve=>{
    let error;
    child.on('error',e=>{error=e;}); // AbortError may precede actual exit/close.
    child.once('close',(code,signal)=>resolve({code,signal,error}));
  });
}
export function childExit(child,name){
  return childClosed(child).then(({code,error,signal})=>{
    if(error||code!==0||signal)throw new Error(name+' failed');
  });
}
export function createDockerRunner(signal,{timeoutMs=120000,onUncertain=()=>{},command='docker',prefix=[]}={}){
  // command/prefix are test seams only; production callers always use docker.
  const lifecycle=args=>['create','start','run','stop','restart','kill','rm'].includes(args[0])||args[0]==='volume'&&args[1]==='create';
  function launch(args,{stdio=['ignore','pipe','ignore'],stream=false}={}){
    const deadline=stream?signal:abortDeadline(signal,timeoutMs);
    deadline.throwIfAborted(); // no request issued if already cancelled.
    const child=spawn(command,[...prefix,...args],{stdio,signal:deadline,killSignal:'SIGKILL',windowsHide:true});
    let cancelled=false;
    const closed=childClosed(child);
    const done=closed.then(result=>{
      if(result.error||result.code!==0||result.signal||deadline.aborted||cancelled){
        // A nonzero lifecycle response can also mean an ambiguous transport failure.
        if(lifecycle(args)||cancelled||deadline.aborted||result.signal||result.error)onUncertain();
        throw new Error('Docker operation failed or cancelled: '+args[0]+(deadline.aborted?' (deadline/abort)':''));
      }
    });
    // Stream callers may still be attaching pipelines when close occurs.
    done.catch(()=>undefined);
    function cancel(){
      if(child.exitCode===null&&child.signalCode===null){
        cancelled=true;child.kill('SIGKILL');
      }
    }
    return {child,done,cancel,closed};
  }
  async function docker(args){
    const p=launch(args);
    const chunks=[];let total=0;
    try{
      const read=(async()=>{for await(const chunk of p.child.stdout){
        total+=chunk.length;
        if(total>1024*1024)throw new Error('Docker output limit exceeded');
        chunks.push(chunk);
      }})();
      try{await Promise.all([read,p.done]);}
      catch(e){p.cancel();await Promise.allSettled([read,p.done]);throw e;}
      return Buffer.concat(chunks).toString('utf8').trim();
    }finally{await p.closed;} // do not return on an early AbortError.
  }
  docker.launch=launch;
  return docker;
}
export async function assertLocalDocker(docker){
  if(process.env.DOCKER_HOST||process.env.DOCKER_CONTEXT)throw new Error('Explicit Docker host/context overrides are not allowed');
  const endpoint=JSON.parse(await docker(['context','inspect','--format','{{json .Endpoints.docker.Host}}']));
  if(typeof endpoint!=='string'||!/^unix:\/\//.test(endpoint))throw new Error('Local Linux Docker endpoint required');
}
