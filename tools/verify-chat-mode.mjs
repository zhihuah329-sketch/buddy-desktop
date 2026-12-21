import assert from 'node:assert/strict'
import { chatPayload } from '../packages/server/src/chat-mode.mjs'
const messages = [{role:'user',content:'绿茶'}, {role:'assistant',content:'好的'}, {role:'user',content:'我选的什么？'}]
const input = { messages, tools:[{}], tool_choice:'required', parallel_tool_calls:true, stream:true }
const chat = chatPayload(input)
assert.deepEqual(chat.messages.slice(1),messages)
assert.equal(chat.messages[0].role,'system')
assert.equal(chat.reasoning_effort,'low')
assert.equal(chat.tools,undefined)
assert.equal(chat.tool_choice,'none')
assert.equal(chat.parallel_tool_calls,undefined)
assert.equal(chat.stream,true)
assert.equal(input.tools.length,1)
assert.equal(input.tool_choice,'required')
for (const role of ['system','developer']) {
  const history = [{role,content:'custom'}, ...messages]
  assert.deepEqual(chatPayload({messages:history}).messages,history)
}
assert.equal(chatPayload({messages,reasoning_effort:'medium'}).reasoning_effort,'medium')
assert.equal(chatPayload({messages,thinking:{type:'disabled'}}).reasoning_effort,undefined)
assert.deepEqual(chatPayload({messages,response_format:{type:'json_object'}}).messages,messages)
const multimodal = [...messages, {role:'user',content:[
  {type:'text',text:'比较两张图'},
  {type:'image_url',image_url:{url:'data:image/png;base64,AAAA',detail:'high'}},
  {type:'text',text:'第二张'},
  {type:'image_url',image_url:{url:'data:image/jpeg;base64,BBBB'}}
]}]
const expected = structuredClone(multimodal)
const outgoing = chatPayload({messages:multimodal,stream:true})
assert.deepEqual(JSON.parse(JSON.stringify(outgoing)).messages.slice(1),expected)
assert.deepEqual(multimodal,expected)
console.log('Chat mode tests passed')
