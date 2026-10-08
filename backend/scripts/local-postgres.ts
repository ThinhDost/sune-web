import EmbeddedPostgres from 'embedded-postgres';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const runFile=promisify(execFile);

// Development/test helper only. Never manages an existing database or service.
export class LocalPostgres extends EmbeddedPostgres {
  private running=false;
  private closing:Promise<void>|undefined;
  override async start() { await super.start(); this.running=true; }
  override async stop() {
    if(this.closing) return this.closing;
    if(!this.running) return;
    this.closing=(async()=>{
      if(process.platform==='win32') {
        // The upstream Windows stop uses taskkill; PostgreSQL 18 I/O children
        // can survive it and retain pipes. pg_ctl stops the whole owned cluster.
        const packageName='@embedded-postgres/windows-'+process.arch;
        const native=await import(packageName) as {pg_ctl:string};
        await runFile(native.pg_ctl,['stop','-D',this.options.databaseDir,'-m','fast','-w','-t','15'],{windowsHide:true,timeout:20000});
      } else { await super.stop(); }
      this.running=false;
    })();
    return this.closing;
  }
}
