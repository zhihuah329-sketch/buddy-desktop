const request = async (route, body) => {
  const response = await fetch('/api/'+route,{method:body?'POST':'GET',headers:{'x-buddy-settings':'1','content-type':'application/json'},
    body:body && JSON.stringify(body),cache:'no-store'})
  const result = await response.json()
  if (!response.ok || result.error) throw new Error(result.error || '操作失败')
  return result
}
function el(tag, text, cls) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text) node.textContent = text
  return node
}
function row(title, hint) {
  const box = el('div',null,'bd-row')
  const info = el('div')
  info.append(el('strong',title),el('small',hint))
  box.append(info)
  return box
}
function link(label, page) {
  const a = el('a',label)
  a.href = '#/'+page
  return a
}
function report(box, message, bad=false) {
  box.textContent = message
  box.classList.toggle('bd-error',bad)
}
function status() {
  const box = el('div',null,'bd-status')
  box.setAttribute('role','status')
  return box
}
async function agents(panel) {
  const head = row('一键导入 Agent','本机接口  ·  '+location.origin+'/v1')
  const select = el('select')
  select.setAttribute('aria-label','导入模型')
  for (const [suffix,label] of [['cn','WorkBuddy 国内版'],['ai','WorkBuddy 国际版'],['codebuddy-cn','CodeBuddy 国内站']]) {
    select.add(new Option(label,'deepseek-v4.1-flash-'+suffix))
  }
  head.append(select)
  const note = el('small','只添加 Buddy 服务商，保留默认模型。已有文件会在同目录备份。请先退出目标客户端，导入后重新打开并选择模型。')
  const grid = el('div',null,'bd-grid')
  const result = status()
  panel.append(head,note,grid,result)
  const model = row('DeepSeek V4.1 Flash',select.value)
  const copy = el('button','复制接入参数')
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify({baseURL:location.origin+'/v1',model:select.value,apiKey:'buddy-local'},null,2))
      report(result,'已复制 OpenAI Chat Completions 参数，仅供本机使用。')
    } catch { report(result,'剪贴板不可用，请手动复制上方地址和模型名。',true) }
  }
  model.append(copy)
  panel.append(model,el('small','本机使用占位密钥 buddy-local。Codex 与 Claude Code 需另接协议转换服务。'))
  select.onchange = () => {
    model.querySelector('small').textContent = select.value
    report(result,'')
  }
  try {
    const {agents} = await request('agents')
    for (const a of agents) {
      const card = row(a.name,a.id==='aider'?'独立启动配置':a.found?'已检测到配置':'新建配置')
      card.title = a.files.join('\n')
      const button = el('button','导入')
      button.setAttribute('aria-label','导入 '+a.name)
      button.onclick = async () => {
        select.disabled = button.disabled = true
        report(result,'正在写入 '+a.name+'…')
        try {
          const r = await request('agents',{id:a.id,model:select.value})
          const action = a.id==='aider'?'运行 aider --config "' + (navigator.platform.startsWith('Win')?'$HOME':'~') + '/.aider.buddy.yml"':'重启后选择 '+select.value
          report(result,a.name+' · '+(r.changed?'已写入 '+r.changed+' 个文件，备份 '+r.backups+' 个':'配置已是最新')+'。'+action+'。')
        } catch (e) { report(result,a.name+' · '+e.message,true) }
        finally { select.disabled = button.disabled = false }
      }
      card.append(button)
      grid.append(card)
    }
  } catch(e) { report(result,e.message,true) }
}
const clock = t => t ? new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}) : '—'
function checkin(panel) {
  const head = row('国内版自动签到','北京时间 · 启动后检查，跨天自动签到')
  const toggle = el('button','读取中')
  toggle.setAttribute('role','switch')
  toggle.setAttribute('aria-label','自动签到')
  toggle.disabled = true
  head.append(toggle)
  const stats = el('div',null,'bd-stats')
  const list = el('div')
  const msg = status()
  const manual = el('button','立即检查')
  const bottom = row('仅处理可用的国内版账号','应用运行时每 30 分钟检查新增和未完成账号，已签到账号当天跳过。')
  bottom.append(manual)
  panel.append(head,stats,list,bottom,msg)
  let enabled, pending = false
  async function refresh(mode) {
    if (pending) return
    pending = manual.disabled = toggle.disabled = true
    if (mode) report(msg,'正在处理…')
    try {
      const {checkin:c} = await request(mode==='auto'?'checkin/auto':'checkin',mode==='auto'?{enabled:!enabled}:mode?{force:true}:undefined)
      enabled = c.autoCheckin
      toggle.textContent = enabled?'已开启':'已关闭'
      toggle.setAttribute('aria-checked',String(enabled))
      const accounts = c.checkinAccounts || []
      const done = accounts.filter(a=>['already','claimed'].includes(a.outcome)).length
      stats.replaceChildren(...[['今日完成',done+' / '+accounts.length],['今日积分',String(c.checkin?.credits??'—')],['下次检查',clock(c.nextAt)]].map(([title,value])=>{
        const cell=el('div')
        cell.append(el('small',title),el('strong',value))
        return cell
      }))
      list.replaceChildren()
      const labels = {already:'今日已签',claimed:'领取成功',inactive:'活动未开放',failed:'检查失败',skipped:'已跳过'}
      for (const a of accounts) {
        const item = row(a.label || '国内版账号',a.error || (a.credits!=null?'今日积分 '+a.credits:''))
        item.append(el('span',labels[a.outcome]||'待确认',['already','claimed'].includes(a.outcome)?'bd-good':'bd-error'))
        list.append(item)
      }
      if (!accounts.length) list.append(el('small',c.checkin?'暂无可签到的账号':'尚未检查，可点击立即检查。'))
      report(msg,c.error || (c.busy?'正在检查…':c.checkin?'上次检查 '+clock(c.checkin.at):''),!!c.error)
      manual.disabled = c.busy
    } catch(e) { report(msg,e.message,true); manual.disabled = false }
    finally { pending=false; toggle.disabled = enabled===undefined }
  }
  manual.onclick = ()=>refresh('manual')
  toggle.onclick = ()=>refresh('auto')
  refresh()
  const timer = setInterval(()=>{if(!panel.isConnected) clearInterval(timer); else if(!document.hidden) refresh()},10000)
}
function mount() {
  const page = document.querySelector('main .page')
  const header = page?.querySelector('header')
  if (!header) return
  const route = location.hash.replace(/^#\/?/,'')
  const title = header.querySelector('h1')?.textContent.trim()
  const section = title==='每日签到'?'checkin':title==='接入与密钥'?'access':route==='cn' && title?.includes('国内')?'cn':''
  const prev = page.querySelector('.bd-panel')
  if (prev && prev.dataset.section === section) return
  prev?.remove()
  page.classList.toggle('bd-checkin',section==='checkin')
  if (!section) return
  const panel=el('section',null,'bd-panel')
  panel.dataset.section=section
  header.after(panel)
  if (section==='access') agents(panel)
  if (section==='checkin') checkin(panel)
  if (section==='cn') {
    const info=row('DeepSeek V4.1 Flash','Magpie 0.2.73 · 未指定推理强度时沿用提供方默认值')
    info.append(link('每日签到','checkin'),link('接入 Agent','access'))
    panel.append(info)
  }
}
new MutationObserver(mount).observe(document.querySelector('#app'),{subtree:true,childList:true,characterData:true})
window.addEventListener('hashchange',mount)
mount()
