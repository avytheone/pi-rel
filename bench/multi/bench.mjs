import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,cpSync,readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
const root=fileURLToPath(new URL('.',import.meta.url));
const cases=JSON.parse(readFileSync(join(root,'cases.json')));
const [cmd,id,path]=process.argv.slice(2);
function haveCase(caseId){assert.ok(Object.hasOwn(cases,caseId),'Unknown case');}
function verify(caseId,work){
 haveCase(caseId);
 const e=spawnSync(process.execPath,[join(root,'author','checks',caseId+'.mjs')],{cwd:work,env:{CASE_WORK:work,PATH:process.env.PATH},timeout:5000,encoding:'utf8'});
 return e;
}
function seed(caseId,dest){
 haveCase(caseId);assert.ok(!existsSync(dest),'Destination must be new');
 cpSync(join(root,'tasks',caseId,'work'),dest,{recursive:true});
}
if(cmd==='prepare'){
 const dest=resolve(path);seed(id,dest);
 console.log(readFileSync(join(root,'tasks',id,'TASK.md'),'utf8'));
 console.log('Files:',readdirSync(dest).join(', '));
} else if(cmd==='verify'){
 const result=verify(id,resolve(path));
 if(result.stderr) console.error(result.stderr);
 if(result.error) console.error(result.error.message);
 if(result.status===0) console.log('PASS',id);
 process.exitCode=result.status??1;
} else if(cmd==='self-check'){
 const temp=mkdtempSync(join(tmpdir(),'nohands-long-'));
 try{
  for(const caseId of Object.keys(cases)){
   const dest=join(temp,caseId);seed(caseId,dest);
   const before=spawnSync(process.execPath,['smoke.mjs'],{cwd:dest,encoding:'utf8',timeout:5000});
   assert.equal(before.status,0,before.stderr);
   const rejected=verify(caseId,dest);
   assert.equal(rejected.status,1,'Unpatched seed must fail');
   assert.match(rejected.stderr,/AssertionError|TypeError/,'Seed should fail a behavior check, not loader/syntax');
   cpSync(join(root,'author','reference',caseId),dest,{recursive:true});
   const after=verify(caseId,dest);
   assert.equal(after.status,0,after.stderr);
   const regression=spawnSync(process.execPath,['smoke.mjs'],{cwd:dest,encoding:'utf8',timeout:5000});
   assert.equal(regression.status,0,regression.stderr);
   console.log(caseId+': seed rejected, reference accepted, public smoke passes both.');
  }
 } finally {rmSync(temp,{recursive:true,force:true});}
} else {
 console.error('node bench.mjs self-check | prepare CASE CWD | verify CASE CWD');
 process.exitCode=2;
}
