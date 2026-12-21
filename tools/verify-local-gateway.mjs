import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'buddy-mock-'))
process.env.BUDDY_LOCAL_GATEWAY_KEY='mock-only'
const entry=process.argv[2]?pathToFileURL(resolve(process.argv[2])):new URL('../packages/server/src/index.js',import.meta.url)
const {startServer}=await import(entry)
let calls=0,received
const mock=createServer(async(req,res)=>{
  calls++
  let body=''
  for await(const chunk of req) body+=chunk
  const payload=JSON.parse(body)
  received={payload,auth:req.headers.authorization,cookie:req.headers.cookie,url:req.url}
  if(payload.model==='blocked'){res.writeHead(403);res.end('private diagnostic');return}
  if(payload.stream){
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8'})
    res.write('data: {"choices":[{"delta":{"content":"图"}}]}\n\n')
    res.end('data: [DONE]\n\n')
  }else{
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{content:'ok'}}]}))
  }
})
await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve))
const app=await startServer({dataDir:dir,port:0,host:'127.0.0.1',autoInstallCodeBuddy:false})
try{
  const alias='buddy-local-gateway'
  const models=async()=> (await (await fetch(app.url+'/v1/models')).json()).data.map(m=>m.id)
  const initial=await models()
  assert(!initial.includes(alias))
  const config=(model,port=mock.address().port)=>writeFileSync(join(dir,'local-gateway.json'),JSON.stringify({enabled:true,model,port}))
  const body={model:alias,messages:[{role:'user',content:[{type:'text',text:'图'},{type:'image_url',image_url:{url:'data:image/png;base64,AAAA'}}]}],tools:[{type:'function',function:{name:'stock',parameters:{type:'object'}}}],parallel_tool_calls:true}
  const ask=(stream=false)=>fetch(app.url+'/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer unrelated',cookie:'local=private','content-type':'application/json'},body:JSON.stringify({...body,stream})})
  assert.equal((await ask()).status,404)
  config('demo')
  assert.deepEqual(await models(),[...initial,alias])
  assert.equal((await (await ask()).json()).choices[0].message.content,'ok')
  assert.deepEqual(received,{payload:{...body,model:'demo',stream:false},auth:'Bearer mock-only',cookie:undefined,url:'/v1/chat/completions'})
  assert.match(await (await ask(true)).text(),/图.*\[DONE\]/s)
  config('blocked')
  const denied=await ask()
  assert.equal(denied.status,403)
  assert(!(await denied.text()).includes('private diagnostic'))
  config('loop',app.port)
  assert.equal((await ask()).status,409)
  assert.equal(calls,3)
  console.log('PASS: model list, text, image fields, tools, stream, authorization isolation, upstream errors, loop guard')
}finally{
  await app.close()
  mock.close()
}
