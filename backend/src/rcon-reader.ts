import { createConnection,isIP } from 'node:net';
export type PlayerRead={playersOnline:number;maxPlayers:number;players:string[]|null};
export function parsePlayerList(raw:string):PlayerRead {
  const match=/^There are (\d{1,6}) of a max of (\d{1,6}) players online:\s*([\s\S]*)$/.exec(raw);
  if(!match)throw new Error('RCON_RESPONSE_UNSUPPORTED');
  const playersOnline=Number(match[1]),maxPlayers=Number(match[2]);
  if(maxPlayers<1 || maxPlayers>100000 || playersOnline>maxPlayers)throw new Error('RCON_RESPONSE_UNSUPPORTED');
  const names=match[3]!.trim()?match[3]!.trim().split(/,\s*/):[];
  const complete=playersOnline<=100 && names.length===playersOnline && new Set(names).size===names.length && names.every(name=>/^[A-Za-z0-9_]{1,16}$/.test(name));
  return {playersOnline,maxPlayers,players:complete?names:null};
}
export function privateAddress(host:string) {
  if(host==='::1')return true;
  if(isIP(host)!==4)return false;
  const parts=host.split('.').map(Number);
  return parts[0]===127 || parts[0]===10 || (parts[0]===172 && parts[1]!>=16 && parts[1]!<=31) || (parts[0]===192 && parts[1]===168);
}
export function packet(id:number,type:number,value:string) {
  const body=Buffer.from(value,'utf8'),bytes=Buffer.alloc(body.length+14);
  bytes.writeInt32LE(body.length+10,0);bytes.writeInt32LE(id,4);bytes.writeInt32LE(type,8);body.copy(bytes,12);return bytes;
}
// Fixed read command only; no caller-supplied command, shell, DNS target or URL.
export async function readRconPlayers(options:{host:string;port:number;password:string;timeoutMs?:number}):Promise<PlayerRead> {
  if(!privateAddress(options.host) || !Number.isInteger(options.port) || options.port<1 || options.port>65535 || !options.password || Buffer.byteLength(options.password)>512 || /[\u0000\r\n]/.test(options.password))throw new Error('RCON_CONFIGURATION_INVALID');
  return new Promise((resolve,reject)=>{
    const socket=createConnection({host:options.host,port:options.port});let buffer=Buffer.alloc(0),received=0,authenticated=false,ended=false;
    const finish=(error?:string,value?:PlayerRead)=>{if(ended)return;ended=true;clearTimeout(timer);socket.destroy();if(error)reject(new Error(error));else resolve(value!);};
    const timer=setTimeout(()=>finish('RCON_TIMEOUT'),options.timeoutMs ?? 5000);
    socket.on('error',()=>finish('RCON_UNREACHABLE'));socket.on('end',()=>finish('RCON_UNREACHABLE'));
    socket.on('connect',()=>socket.write(packet(1,3,options.password)));
    socket.on('data',chunk=>{
      received+=chunk.length;if(received>16384)return finish('RCON_RESPONSE_TOO_LARGE');buffer=Buffer.concat([buffer,chunk]);
      while(buffer.length>=4) {
        const length=buffer.readInt32LE(0);if(length<10 || length>4096)return finish('RCON_INVALID_PACKET');if(buffer.length<length+4)return;
        const frame=buffer.subarray(0,length+4);buffer=buffer.subarray(length+4);
        if(frame[length+2]!==0 || frame[length+3]!==0)return finish('RCON_INVALID_PACKET');
        const id=frame.readInt32LE(4),type=frame.readInt32LE(8);if(id===-1)return finish('RCON_UNAUTHORIZED');
        if(!authenticated && id===1 && type===2) {authenticated=true;socket.write(packet(2,2,'list'));}
        else if(authenticated && id===2 && type===0) {try{return finish(undefined,parsePlayerList(frame.subarray(12,length+2).toString('utf8')));}catch{return finish('RCON_RESPONSE_UNSUPPORTED');}}
      }
    });
  });
}
