import fs from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, isAbsolute, sep, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import jsonc from './agent-deps/jsonc/lib/umd/main.js'
import yaml from './agent-deps/yaml/dist/index.js'

const profiles = {
  dsh: ['DeepSeek Harness', '.dsh/profiles/desktop/cordis.patch.yml', '.dsh/.credentials.yaml'],
  zcode: ['ZCode', '.zcode/v2/config.json', '.zcode/v2/provider_config.json'],
  openclaw: ['OpenClaw', '.openclaw/openclaw.json'],
  continue: ['Continue', '.continue/config.yaml'],
  opencode: ['OpenCode 2', '.config/opencode/opencode.jsonc'],
  pi: ['Pi', '.pi/agent/models.json'],
  aider: ['Aider', '.aider.buddy.yml']
}
const key = 'buddy-local'
const name = 'Buddy Desktop'
const id = 'buddy-desktop'
const zId = '04c996ab-0554-4ba3-9e19-cc2a25039eda'
const models = ['deepseek-v4.1-flash-cn','deepseek-v4.1-flash-ai','deepseek-v4.1-flash-codebuddy-cn']
export const cnHarnessModel = {
  reasoningEfforts: {off: null, low: 'low', high: 'high', max: 'max'},
  compat: {
    thinkingFormat: 'deepseek', supportsReasoningEffort: true, supportsDeveloperRole: false,
    requiresThinkingAsText: false, supportsStore: false
  }
}
function reject(publicMessage) { throw Object.assign(new Error(publicMessage), {publicMessage}) }
function filesFor(agent, home) {
  if (agent === 'dsh' && home === homedir() && process.env.DSH_HOME && isAbsolute(process.env.DSH_HOME)) {
    const root = resolve(process.env.DSH_HOME)
    return [join(root,'profiles','desktop','cordis.patch.yml'),join(root,'.credentials.yaml')]
  }
  const paths = profiles[agent].slice(1).map(p => join(home,p))
  if (agent === 'opencode' && !fs.existsSync(paths[0]) && fs.existsSync(paths[0].slice(0,-1))) paths[0] = paths[0].slice(0,-1)
  return paths
}
export function listAgents(home = homedir()) {
  return Object.keys(profiles).map(agent => {
    const paths = filesFor(agent,home)
    return {id:agent,name:profiles[agent][0],found:fs.existsSync(paths[0]),files:paths.map(p =>
      (p.startsWith(home+sep) ? '~'+p.slice(home.length) : p).replaceAll('\\','/'))}
  })
}
function decode(text) {
  const errors = []
  const value = jsonc.parse(text,errors,{allowTrailingComma:true})
  if (errors.length || !value || Array.isArray(value) || typeof value !== 'object') reject('无法安全合并此 JSON 配置，请检查格式。')
  return value
}
function editJson(text, edits) {
  text ||= '{}'
  decode(text)
  for (const [path, value] of edits) {
    text = jsonc.applyEdits(text,jsonc.modify(text,path,value,{formattingOptions:{insertSpaces:true,tabSize:2}}))
  }
  decode(text)
  return text
}
function document(text) {
  const doc = yaml.parseDocument(text)
  if (doc.errors.length || doc.warnings.length) reject('YAML 含无法安全合并的语法，原文件已保留。')
  return doc
}
function build(agent, model, baseURL, texts) {
  const [a,b] = texts
  const descriptor = {id:model,name:model,contextWindow:1000000,input:['text','image']}
  const api = 'openai-completions'
  if (agent === 'dsh') {
    if (model === models[0]) Object.assign(descriptor,cnHarnessModel)
    const doc = document(a || '[]')
    if (!yaml.isSeq(doc.contents)) reject('Harness 桌面配置不是补丁列表。')
    let i = doc.contents.items.findIndex(n => n.get?.('id') === 'llm-pi-ai')
    if (i < 0) {
      i = doc.contents.items.length
      doc.add(doc.createNode({id:'llm-pi-ai',name:'@deepseek-ai/dsh-llm-pi-ai',config:{providers:{}}}))
    }
    const path = [i,'config','providers',id]
    const existing = doc.getIn(path)
    if (existing && existing.get?.('apiKeyEnv') !== 'BUDDY_DESKTOP_LOCAL_KEY') reject('同名 Harness 服务商已存在。')
    doc.setIn(path,doc.createNode({apiKeyEnv:'BUDDY_DESKTOP_LOCAL_KEY',api,baseURL,
      ...(model === models[0] ? {reasoning:'high'} : {}), models:[descriptor]}))
    const secrets = document(b || 'version: 1\nrefs: {}\n')
    if (secrets.get('version') !== 1) reject('Harness 凭据格式不兼容。')
    const ref = ['refs','BUDDY_DESKTOP_LOCAL_KEY']
    if (secrets.hasIn(ref) && secrets.getIn(ref) !== key) reject('Harness 本地密钥名称已被占用。')
    const before = secrets.hasIn(ref)
    if (!before) secrets.setIn(ref,key)
    return [doc.toString(),before ? b : secrets.toString()]
  }
  if (agent === 'zcode') {
    if (!a || !b) reject('请先启动一次 ZCode 完成初始化。')
    const {config, schemaVersion} = decode(b)
    const rules = config?.providerConfigRules?.providerRules
    if (schemaVersion !== 1 || !Array.isArray(rules) || !Array.isArray(config.providerOrder)) reject('当前 ZCode 版本的模型配置格式不兼容。')
    const provider = {name,kind:'openai-compatible',source:'custom',options:{apiKey:key,baseURL,apiKeyRequired:true},
      models:{[model]:{name:model,limit:{context:1000000,output:128000},modalities:{input:['text','image'],output:['text']},zcode:{modalitiesConfigured:true,modified:true}}}}
    const rule = {providerId:zId,providerName:name,config:{group:'standard-personal',access:{type:'api-key',apiKey:key},
      api:{type:'openai-chat-completions',baseUrl:baseURL},personalModelIds:[model],modelOrder:[model]}}
    const order = [...new Set([...config.providerOrder,zId])]
    return [editJson(a,[[['provider',zId],provider]]),editJson(b,[
      [['config','providerOrder'],order],
      [['config','providerConfigRules','providerRules'],[...rules.filter(r=>r.providerId!==zId),rule]]
    ])]
  }
  if (agent === 'continue') {
    const doc = document(a || 'name: Local\nversion: 1.0.0\nschema: v1\nmodels: []\n')
    if (!doc.has('models')) doc.set('models',doc.createNode([]))
    const items = doc.get('models')
    if (!yaml.isSeq(items)) reject('Continue 的 models 必须是列表。')
    const i = items.items.findIndex(n=>n?.get?.('name') === name)
    const row = doc.createNode({name,provider:'openai',model,apiBase:baseURL,apiKey:key,roles:['chat','edit','apply']})
    if (i < 0) items.add(row)
    else items.set(i,row)
    return [doc.toString()]
  }
  if (agent === 'aider') return [yaml.stringify({model:'openai/'+model,'openai-api-base':baseURL,'openai-api-key':key})]
  const obj = decode(a || '{}')
  if (agent === 'opencode') {
    const legacy = obj.provider && !obj.providers
    return [editJson(a,[[[legacy?'provider':'providers',id],legacy
      ? {name,npm:'@ai-sdk/openai-compatible',options:{baseURL,apiKey:key},models:{[model]:{name:model}}}
      : {name,package:'@opencode/ai/providers/openai-compatible',settings:{baseURL,apiKey:key},models:{[model]:{name:model}}}]])]
  }
  const openclaw = agent === 'openclaw'
  const path = openclaw ? ['models','providers',id] : ['providers',id]
  const edits = [[path,{baseUrl:baseURL,apiKey:key,api,models:[{...descriptor,reasoning:true,maxTokens:128000}]}]]
  if (openclaw && obj.agents?.defaults?.models && !Object.hasOwn(obj.agents.defaults.models,id+'/'+model))
    edits.push([['agents','defaults','models',id+'/'+model],{}])
  return [editJson(a,edits)]
}
export function installAgent(agent, port, model, home = homedir()) {
  if (typeof agent !== 'string' || !Object.hasOwn(profiles,agent) || !models.includes(model) ||
      !Number.isInteger(port) || port < 1 || port > 65535) reject('客户端或模型无效。')
  const paths = filesFor(agent,home)
  const originals = paths.map(path => {
    for (let p=path;p!==home && p!==dirname(p);p=dirname(p)) {
      if (fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink()) reject('配置路径包含链接，请手动配置。')
    }
    if (!fs.existsSync(path)) return null
    if (!fs.statSync(path).isFile() || fs.statSync(path).size > 5000000) reject('配置文件大小或类型异常。')
    return fs.readFileSync(path,'utf8')
  })
  const next = build(agent,model,'http://127.0.0.1:'+port+'/v1',originals.map(s=>s?.replace(/^\uFEFF/,'')||''))
  const stamp = '.buddy-'+Date.now()+'-'+randomUUID().slice(0,6)
  const changed = [], temps = [], backups = []
  try {
    for (const [i,path] of paths.entries()) {
      if (originals[i] === next[i]) continue
      fs.mkdirSync(dirname(path),{recursive:true,mode:0o700})
      const temp = path+stamp+'.tmp'
      fs.writeFileSync(temp,next[i],{flag:'wx',mode:0o600})
      temps.push(temp)
      if (originals[i] !== null) {
        if (fs.readFileSync(path,'utf8') !== originals[i]) reject('配置刚被其他程序修改，请重试。')
        fs.writeFileSync(path+stamp+'.bak',originals[i],{flag:'wx',mode:0o600})
        backups.push(path+stamp+'.bak')
      } else if (fs.existsSync(path)) reject('发现新配置，请重试。')
      fs.renameSync(temp,path)
      changed.push(i)
    }
  } catch (error) {
    for (const i of changed.reverse()) {
      if (originals[i] === null) fs.unlinkSync(paths[i])
      else fs.copyFileSync(paths[i]+stamp+'.bak',paths[i])
    }
    throw error
  } finally {
    for (const temp of temps) if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
  return {ok:true, changed:changed.length, backups:backups.length}
}
