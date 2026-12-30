import { createConnection } from 'node:net';
import { privateAddress,packet,parsePlayerList,stripMcFormatting } from './rcon-reader.js';
import { canonicalArguments,classifyMinecraftCommand,type CommandTier,type WriteTool } from './operation-contract.js';
import type { OperationOutcome } from './operations.js';

export function typedCommand(tool:WriteTool,args:unknown) {
  const value=canonicalArguments(tool,args);
  // Build one validated command; no shell or extra chained commands.
  if(tool==='save_world')return 'save-all flush';
  if(tool==='run_command')return (value as {command:string}).command;
  return 'say '+(value as {message:string}).message;
}
export async function executeRconOperation(
  options:{host:string;port:number;password:string;timeoutMs?:number},
  tool:WriteTool,
  args:unknown,
  allowedCommandTiers?:CommandTier[]
):Promise<OperationOutcome> {
  const command=typedCommand(tool,args);
  if(tool==='run_command' && allowedCommandTiers) {
    const {tier}=classifyMinecraftCommand(command);
    if(!allowedCommandTiers.includes(tier))return {state:'failed',code:'RCON_NOT_SENT'};
  }
  if(!privateAddress(options.host) || !Number.isInteger(options.port) || options.port<1 || options.port>65535 || !options.password ||
    Buffer.byteLength(options.password)>512 || /[\u0000\r\n]/.test(options.password))throw new Error('RCON_CONFIGURATION_INVALID');
  return new Promise(resolve=>{
    const socket=createConnection({host:options.host,port:options.port});let buffer=Buffer.alloc(0),received=0,authenticated=false,sent=false,ended=false,sentinel=false,reply='';
    const finish=(outcome:OperationOutcome)=>{if(ended)return;ended=true;clearTimeout(timer);socket.destroy();resolve(outcome);};
    const uncertain=()=>finish(sent?{state:'unknown',code:'RCON_OUTCOME_UNKNOWN'}:{state:'failed',code:'RCON_NOT_SENT'});
    const timer=setTimeout(uncertain,options.timeoutMs ?? 5000);
    socket.on('error',uncertain);socket.on('end',uncertain);socket.on('connect',()=>socket.write(packet(1,3,options.password)));
    socket.on('data',chunk=>{
      received+=chunk.length;if(received>16384)return uncertain();buffer=Buffer.concat([buffer,chunk]);
      while(buffer.length>=4) {
        const length=buffer.readInt32LE(0);if(length<10 || length>4096)return uncertain();if(buffer.length<length+4)return;
        const frame=buffer.subarray(0,length+4);buffer=buffer.subarray(length+4);
        if(frame[length+2]!==0 || frame[length+3]!==0)return uncertain();
        const id=frame.readInt32LE(4),type=frame.readInt32LE(8);if(id===-1)return uncertain();
        if(!authenticated && id===1 && type===2) {
          authenticated=true;sent=true;
          // A fixed read sentinel frames multi-packet replies without silence-based
          // completion. Sending list does not perform a second write operation.
          socket.write(packet(2,2,command));
        }else if(authenticated && id===2 && type===0){
          reply+=frame.subarray(12,length+2).toString('utf8');
          // Vanilla RCON can discard coalesced requests from one TCP read.
          // Wait for its first reply before sending the read sentinel; do not
          // pipeline two commands in the same write/buffer.
          if(!sentinel){sentinel=true;socket.write(packet(3,2,'list'));}
        }
        else if(authenticated && id===3 && type===0) {
          try{parsePlayerList(frame.subarray(12,length+2).toString('utf8'));}catch{return uncertain();}
          const normalized=stripMcFormatting(reply).replace(/\r\n/g,'\n').replace(/\n+$/,'');
          const rejected=/Unknown or incomplete command|Incorrect argument|Unknown command|No player was found|No entity was found|Nothing changed|Unable to|not allowed|permission|Expected|Invalid|Too many blocks|out of the world/i.test(normalized);
          if(tool==='run_command') {
            if(rejected)return finish({state:'failed',code:'RCON_REJECTED'});
            return finish({state:'succeeded',code:'RCON_CONFIRMED'});
          }
          const message=tool==='send_message'?(canonicalArguments(tool,args) as {message:string}).message:'';
          const saves=['Saved the game','Saving the game\nSaved the game','Saving the game (this may take a moment!)Saved the game','Saving the game (this may take a moment!)\nSaved the game'];
          // Vanilla say broadcasts to players/console, while its RCON completion
          // packet is empty. This confirms processing, never player delivery.
          const success=tool==='save_world'?saves.includes(normalized):['','[Server] '+message,'[Rcon] '+message].includes(normalized);
          if(success)return finish({state:'succeeded',code:'RCON_CONFIRMED'});
          if(rejected)return finish({state:'failed',code:'RCON_REJECTED'});
          return uncertain(); // Unexpected/translated plugin output is not proof of success.
        }
      }
    });
  });
}

// Best-effort in-game actionbar + chime feedback after an approved operation confirms.
export async function sendRconFeedback(options:{host:string;port:number;password:string;timeoutMs?:number},label:string):Promise<void> {
  if(!privateAddress(options.host) || !Number.isInteger(options.port) || options.port<1 || options.port>65535 || !options.password)return;
  const safe=label.replace(/[\u0000-\u001f\u007f-\u009f"\\]/g,'').trim().slice(0,60);
  if(!safe)return;
  const titleCmd=`title @a actionbar ${JSON.stringify({text:'✦ Sune: '+safe,color:'gold'})}`;
  const soundCmd='playsound minecraft:block.note_block.chime master @a ~ ~ ~ 0.6 1.2';
  return new Promise(resolve=>{
    const socket=createConnection({host:options.host,port:options.port});let buffer=Buffer.alloc(0),authenticated=false,step=0,ended=false;
    const done=()=>{if(ended)return;ended=true;clearTimeout(timer);socket.destroy();resolve();};
    const timer=setTimeout(done,options.timeoutMs ?? 2000);
    socket.on('error',done);socket.on('end',done);socket.on('connect',()=>socket.write(packet(1,3,options.password)));
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      while(buffer.length>=4) {
        const length=buffer.readInt32LE(0);if(length<10 || length>4096)return done();if(buffer.length<length+4)return;
        const frame=buffer.subarray(0,length+4);buffer=buffer.subarray(length+4);
        const id=frame.readInt32LE(4),type=frame.readInt32LE(8);if(id===-1)return done();
        if(!authenticated && id===1 && type===2){authenticated=true;step=1;socket.write(packet(2,2,titleCmd));}
        else if(authenticated && step===1 && id===2 && type===0){step=2;socket.write(packet(3,2,soundCmd));}
        else if(authenticated && step===2 && id===3 && type===0){return done();}
      }
    });
  });
}

// Send one pre-validated command over local RCON for SceneRunner timeline beats/cleanup.
export async function runRawRconCommand(options:{host:string;port:number;password:string;timeoutMs?:number},command:string):Promise<string> {
  if(!privateAddress(options.host) || !Number.isInteger(options.port) || options.port<1 || options.port>65535 || !options.password ||
    Buffer.byteLength(options.password)>512 || /[\u0000\r\n]/.test(options.password))throw new Error('RCON_CONFIGURATION_INVALID');
  return new Promise((resolve,reject)=>{
    const socket=createConnection({host:options.host,port:options.port});let buffer=Buffer.alloc(0),authenticated=false,ended=false,reply='';
    const done=(err?:Error)=>{if(ended)return;ended=true;clearTimeout(timer);socket.destroy();if(err)reject(err);else resolve(stripMcFormatting(reply));};
    const timer=setTimeout(()=>done(new Error('RCON_TIMEOUT')),options.timeoutMs ?? 4000);
    socket.on('error',()=>done(new Error('RCON_ERROR')));
    socket.on('end',()=>done(new Error('RCON_CLOSED')));
    socket.on('connect',()=>socket.write(packet(1,3,options.password)));
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      while(buffer.length>=4) {
        const length=buffer.readInt32LE(0);if(length<10 || length>4096)return done(new Error('RCON_INVALID_FRAME'));if(buffer.length<length+4)return;
        const frame=buffer.subarray(0,length+4);buffer=buffer.subarray(length+4);
        const id=frame.readInt32LE(4),type=frame.readInt32LE(8);if(id===-1)return done(new Error('RCON_AUTH_FAILED'));
        if(!authenticated && id===1 && type===2){authenticated=true;socket.write(packet(2,2,command));}
        else if(authenticated && id===2 && type===0){reply+=frame.subarray(12,length+2).toString('utf8');return done();}
      }
    });
  });
}
