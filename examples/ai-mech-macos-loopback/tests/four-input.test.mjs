// SPDX-License-Identifier: GPL-3.0-only
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import net from 'node:net'
import {resolve, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const bridge=resolve(root,'four-input-modbus.mjs')
async function start(){
  const child=spawn(process.execPath,['--no-warnings',bridge,'--port','0'],{stdio:['ignore','pipe','pipe']})
  let error='';child.stderr.on('data',x=>error+=x)
  const [line]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(([code])=>{throw Error(`桥未启动 ${code}: ${error}`)})])
  return {child,port:JSON.parse(line.toString().split('\n')[0]).port}
}
async function stop(child){if(child.exitCode===null && child.signalCode===null){child.kill('SIGTERM');await once(child,'exit')}}
async function connect(port){const s=net.connect(port,'127.0.0.1');await once(s,'connect');return s}
let seq=0
async function exchange(s,pdu){
  const header=Buffer.alloc(7);header.writeUInt16BE(++seq,0);header.writeUInt16BE(pdu.length+1,4);header[6]=1
  const response=new Promise((resolve,reject)=>{
    let data=Buffer.alloc(0);const timer=setTimeout(()=>{cleanup();reject(Error('请求超时'))},3000)
    function cleanup(){clearTimeout(timer);s.off('data',onData);s.off('error',onError)}
    function onError(e){cleanup();reject(e)}
    function onData(c){data=Buffer.concat([data,c]);if(data.length>=7 && data.length>=6+data.readUInt16BE(4)){cleanup();resolve(data.subarray(7))}}
    s.on('data',onData);s.on('error',onError)
  })
  s.write(Buffer.concat([header,Buffer.from(pdu)]));return response
}
async function writeInput(s,index,value){const pdu=[5,0,index,value?255:0,0];assert.deepEqual(await exchange(s,pdu),Buffer.from(pdu))}
async function read(s){const pdu=await exchange(s,[1,0,0,0,5]);assert.equal(pdu[0],1);assert.equal(pdu[1],1);return pdu[2]}

test('真实 WASM 四条件 16 组及断线与重启复位', {timeout:20000}, async()=>{
 let host=await start(),client
 try {
  client=await connect(host.port)
  for(let mask=0;mask<16;mask++){
   for(let i=0;i<4;i++)await writeInput(client,i,Boolean(mask & (1<<i)))
   assert.equal(await read(client),mask | (mask===15?16:0),`组合 ${mask.toString(2).padStart(4,'0')}`)
  }
  assert.deepEqual(await exchange(client,[5,0,4,255,0]),Buffer.from([0x85,2]),'输出应拒绝写入')
  const second=await connect(host.port)
  await once(second,'close')
  assert.equal(await read(client),31,'拒绝第二连接后原连接仍有效')
  client.end();await once(client,'close');client=null
  await new Promise(r=>setTimeout(r,100));client=await connect(host.port)
  assert.equal(await read(client),0,'断线后输入和输出归零')
  for(let i=0;i<4;i++)await writeInput(client,i,true)
  assert.equal(await read(client),31)
  const closed=once(client,'close')
  await stop(host.child);await closed;client=null
  host=await start();client=await connect(host.port)
  assert.equal(await read(client),0,'停止并重新启动后归零')
 } finally {client?.destroy();await stop(host.child)}
})

test('四输入演示客户端逐行显示 16 组及实际输出', {timeout:15000}, async()=>{
 const {promisify}=await import('node:util');const {execFile}=await import('node:child_process')
 const host=await start()
 try {
  const {stdout}=await promisify(execFile)('python3',[resolve(root,'four-input-demo.py'),'--port',String(host.port)],{timeout:10000})
  const rows=stdout.trim().split(/\r?\n/)
  assert.equal(rows.length,16)
  for(let mask=0;mask<16;mask++)assert.equal(rows[mask],`${[0,1,2,3].map(i=>(mask>>i)&1).join(' ')} -> ${mask===15?1:0}`)
 } finally {await stop(host.child)}
})
