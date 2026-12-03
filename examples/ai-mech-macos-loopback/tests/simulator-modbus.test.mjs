// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import net from 'node:net'
import { once } from 'node:events'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const wasm = resolve(root,'simulation-project/build/OpenPLC Simulator/simulator.wasm')
const bridge = resolve(root,'simulator-modbus.mjs')
const demo = resolve(root,'demo_modbus.py')
function exchange(socket, id, pdu) {
  const frame = Buffer.alloc(7 + pdu.length)
  frame.writeUInt16BE(id,0); frame.writeUInt16BE(pdu.length + 1,4); frame[6]=1; Buffer.from(pdu).copy(frame,7)
  return new Promise((resolve,reject)=>{
    let all=Buffer.alloc(0)
    const timer=setTimeout(()=>{cleanup();reject(new Error('timeout'))},3000)
    function cleanup(){clearTimeout(timer);socket.off('data',onData);socket.off('error',onError)}
    function onError(e){cleanup();reject(e)}
    function onData(chunk){all=Buffer.concat([all,chunk]);if(all.length>=7 && all.length>=6+all.readUInt16BE(4)){cleanup();resolve(all.subarray(7))}}
    socket.on('data',onData);socket.on('error',onError);socket.write(frame)
  })
}
test('实际 OpenPLC 编译模块通过回环 TCP 运行并在断线时归零', {timeout:12000}, async()=>{
 const child=spawn(process.execPath,['--no-warnings',bridge,'--wasm',wasm,'--port','0'],{stdio:['ignore','pipe','pipe']})
 let err='';child.stderr.on('data',x=>err+=x)
 try {
  const [data]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(([code])=>{throw new Error(`host exited ${code}: ${err}`)})])
  const {port,host}=JSON.parse(data.toString().split('\n')[0]);assert.equal(host,'127.0.0.1')
  const client=net.connect(port,'127.0.0.1');await once(client,'connect')
  assert.deepEqual(await exchange(client,1,[1,0,0,0,2]),Buffer.from([1,1,0]))
  assert.deepEqual(await exchange(client,2,[5,0,0,255,0]),Buffer.from([5,0,0,255,0]))
  await new Promise(r=>setTimeout(r,100))
  assert.deepEqual(await exchange(client,3,[1,0,0,0,2]),Buffer.from([1,1,3]))
  assert.deepEqual(await exchange(client,4,[5,0,1,255,0]),Buffer.from([0x85,2]))
  client.end();await once(client,'close')
  await new Promise(r=>setTimeout(r,100))
  const next=net.connect(port,'127.0.0.1');await once(next,'connect')
  assert.deepEqual(await exchange(next,5,[1,0,0,0,2]),Buffer.from([1,1,0]))
  next.end()
 } finally { if(child.exitCode===null && child.signalCode===null) { child.kill('SIGTERM'); await once(child,'exit').catch(()=>{}) } }
})

test('拒绝运行与教学程序不匹配的编译模块', {timeout:5000}, async()=>{
 const fs=await import('node:fs')
 fs.mkdirSync(resolve(root,'.downloads'),{recursive:true})
 const tmp=fs.mkdtempSync(resolve(root,'.downloads/bridge-test-'))
 try {
  const build=resolve(tmp,'build/OpenPLC Simulator');fs.mkdirSync(build,{recursive:true});fs.mkdirSync(resolve(tmp,'pous/programs'),{recursive:true})
  fs.copyFileSync(wasm,resolve(build,'simulator.wasm'));fs.writeFileSync(resolve(tmp,'pous/programs/main.st'),'PROGRAM main END_PROGRAM')
  const child=spawn(process.execPath,['--no-warnings',bridge,'--wasm',resolve(build,'simulator.wasm'),'--port','0'],{stdio:['ignore','pipe','pipe']})
  let error='';child.stderr.on('data',x=>error+=x)
  const ended=once(child,'exit'); const timer=setTimeout(()=>child.kill('SIGTERM'),1000)
  const [code,signal]=await ended;clearTimeout(timer);assert.equal(signal,null,'不匹配程序仍然启动了服务');assert.notEqual(code,0);assert.match(error,/不匹配/)
 } finally {fs.rmSync(tmp,{recursive:true,force:true})}
})

test('教学客户端在同一连接内完成 0→1→0', {timeout:10000}, async()=>{
 const {promisify}=await import('node:util');const {execFile}=await import('node:child_process')
 const child=spawn(process.execPath,['--no-warnings',bridge,'--wasm',wasm,'--port','0'],{stdio:['ignore','pipe','pipe']})
 try {
  const [data]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('桥启动失败')})]);const {port}=JSON.parse(data.toString().split('\n')[0])
  const {stdout}=await promisify(execFile)('python3',[demo,'--port',String(port)],{timeout:5000})
  assert.deepEqual(stdout.trim().split(/\r?\n/),['输入=0 输出=0','输入=1 输出=1','输入=0 输出=0'])
 } finally {if(child.exitCode===null && child.signalCode===null){child.kill('SIGTERM');await once(child,'exit').catch(()=>{})}}
})
