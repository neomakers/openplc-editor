#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// AI-Mech four-input teaching bridge for an OpenPLC Editor v4.4.0 simulator build.
// The PLC logic executes in the actual OpenPLC-generated WASM. This process
// translates a deliberately small Modbus TCP subset to that module's RTU UART.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { WASI } from 'node:wasi'
import { fileURLToPath } from 'node:url'

const root=path.dirname(fileURLToPath(import.meta.url))
const defaults={wasm:path.join(root,'four-input-project/build/OpenPLC Simulator/simulator.wasm'),port:15021}
const args=process.argv.slice(2)
for(let i=0;i<args.length;i++){
  if(args[i]==='--wasm' && args[i+1]) defaults.wasm=path.resolve(args[++i])
  else if(args[i]==='--port' && args[i+1]) defaults.port=Number(args[++i])
  else { console.error('用法: node simulator-modbus.mjs [--wasm 文件] [--port 0–65535]');process.exit(2) }
}
if(!Number.isInteger(defaults.port)||defaults.port<0||defaults.port>65535) throw Error('端口应为 0–65535')

// This bridge exposes exactly five coils for this one training project. Refuse
// changed or newer source so an old build cannot silently drive the wrong map.
try {
 const project=path.resolve(path.dirname(defaults.wasm),'../..')
 const sourceFile=path.join(project,'pous/programs/main.st')
 const source=fs.readFileSync(sourceFile,'utf8').replace(/\s+/g,' ').trim().toUpperCase()
 const expected='PROGRAM MAIN VAR PART_PRESENT AT %QX0.0 : BOOL := FALSE; CLAMP_OK AT %QX0.1 : BOOL := FALSE; ROBOT_CLEAR AT %QX0.2 : BOOL := FALSE; DEVICE_READY AT %QX0.3 : BOOL := FALSE; REQUEST AT %QX0.4 : BOOL := FALSE; END_VAR REQUEST := PART_PRESENT AND CLAMP_OK AND ROBOT_CLEAR AND DEVICE_READY; END_PROGRAM'
 if(source!==expected || fs.statSync(sourceFile).mtimeMs>fs.statSync(defaults.wasm).mtimeMs) throw Error('源程序与教学映射不匹配或编译产物已过期，请在 Editor 重新编译')
} catch(e) { console.error(`程序检查不匹配：${e.message}`);process.exit(1) }

function crc16(bytes){let crc=0xffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc&1)?(crc>>>1)^0xa001:crc>>>1}return crc}
const wasi=new WASI({version:'preview1',args:[],env:{},preopens:{}})
let instance, now=0n, tx=[]
const imports={...wasi.getImportObject(),env:{host_clock_us:()=>now,host_uart_write:(ptr,len)=>{tx.push(...new Uint8Array(instance.exports.memory.buffer,ptr,len))}}}
try {
 const created=await WebAssembly.instantiate(fs.readFileSync(defaults.wasm),imports)
 instance=created.instance
 wasi.initialize(instance)
 instance.exports.sim_setup()
} catch(e){ console.error(`无法启动 OpenPLC 模拟模块：${e.message}`);process.exit(1) }
function tick(){now+=20000n;instance.exports.sim_loop()}
function rtu(pdu){
  tx=[]
  const frame=Buffer.concat([Buffer.from([1]),pdu]);const crc=crc16(frame)
  for(const b of Buffer.concat([frame,Buffer.from([crc&255,crc>>>8])]))instance.exports.sim_uart_receive(b)
  tick()
  const reply=Buffer.from(tx)
  if(reply.length<5 || reply[0]!==1 || crc16(reply.subarray(0,-2))!==reply.readUInt16LE(reply.length-2)) throw Error('模拟器 RTU 响应缺失或校验失败')
  return reply.subarray(1,-2)
}
function resetInput(){try {for(let i=0;i<4;i++)rtu(Buffer.from([5,0,i,0,0]));tick()}catch(e){console.error(`复位输入失败：${e.message}`)}}
function respond(pdu,unit){
 const fc=pdu[0]
 if(unit!==1)return Buffer.from([fc|0x80,11])
 if(fc!==1 && fc!==5)return Buffer.from([fc|0x80,1])
 if(pdu.length!==5)return Buffer.from([fc|0x80,3])
 const addr=pdu.readUInt16BE(1),v=pdu.readUInt16BE(3)
 if(fc===1 && (v<1 || addr+v>5))return Buffer.from([0x81,2])
 if(fc===5 && addr>3)return Buffer.from([0x85,2])
 if(fc===5 && v!==0 && v!==0xff00)return Buffer.from([0x85,3])
 return rtu(pdu)
}
let active=null
const timer=setInterval(()=>{try{tick()}catch(e){console.error(`模拟器错误：${e.message}`);shutdown()}},20)
const server=net.createServer(socket=>{
 if(active){socket.destroy();return}
 active=socket;let pending=Buffer.alloc(0)
 socket.setTimeout(30000)
 socket.on('timeout',()=>socket.destroy())
 socket.on('error',()=>{})
 socket.on('close',()=>{resetInput();active=null})
 socket.on('data',data=>{
  pending=Buffer.concat([pending,data])
  if(pending.length>4096){socket.destroy();return}
  while(pending.length>=7){
   const protocol=pending.readUInt16BE(2),length=pending.readUInt16BE(4)
   if(protocol!==0||length<2||length>254){socket.destroy();return}
   if(pending.length<6+length)return
   const frame=pending.subarray(0,6+length);pending=pending.subarray(6+length)
   try{
    const result=respond(frame.subarray(7),frame[6]);const header=Buffer.alloc(7)
    frame.copy(header,0,0,2);header.writeUInt16BE(result.length+1,4);header[6]=frame[6]
    socket.write(Buffer.concat([header,result]))
   }catch(e){console.error(`模拟器通信错误：${e.message}`);socket.destroy();return}
  }
 })
})
server.on('error',e=>{console.error(`无法监听回环端口：${e.message}`);clearInterval(timer);process.exitCode=1})
server.listen({host:'127.0.0.1',port:defaults.port,exclusive:true},()=>console.log(JSON.stringify({host:'127.0.0.1',port:server.address().port,unit:1,mode:'OpenPLC WASM + AI-Mech TCP-to-RTU bridge',writeCoils:[0,1,2,3],readOutputCoil:4})))
let closing=false
function shutdown(){if(closing)return;closing=true;resetInput();clearInterval(timer);if(active)active.destroy();server.close(()=>process.exit())}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown)
