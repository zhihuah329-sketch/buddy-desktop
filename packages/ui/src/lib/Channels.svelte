<script>
  let { appState, activity, onOpen } = $props()
  const rejected = value => value?.code === 'WORKBUDDY_CHANNEL_REJECTED'
    || Number(value?.upstreamCode ?? value?.upstream_code) === 11128

  function recentRefusal(id) {
    if (id === 'codebuddy') return null
    const calls = (activity?.recent ?? []).filter(call => call.site === id
      && !call.model?.includes('codebuddy') && call.at >= appState.at - 86400000)
    const last = calls.filter(rejected).sort((a, b) => b.at - a.at)[0]
    if (!last) return null
    return {
      time: new Date(last.at).toLocaleString('zh-CN', { hour12: false }),
      code: Number(last.upstreamCode) === 11128 ? ' · 11128' : '',
      mixed: calls.some(call => call.ok && call.at >= last.at - 60000)
    }
  }
  const channels = [
    { id: 'cn', title: 'WorkBuddy 国内版', model: 'deepseek-v4.1-flash-workbuddy-cn' },
    { id: 'ai', title: 'WorkBuddy 国际版', model: 'deepseek-v4.1-flash-ai' },
    { id: 'chat', title: 'DeepSeek 纯聊天', model: 'deepseek-v4.1-flash-ai-chat' },
    { id: 'codebuddy', title: 'CodeBuddy 国内站', model: 'deepseek-v4.1-flash-codebuddy-cn' }
  ]
  let tests = $state({})
  const gateway = { id: 'gateway', model: 'buddy-local-gateway' }
  let copied = $state('')
  let copyError = $state('')
  let timer

  function status(id) {
    if (id === 'codebuddy') return appState.codeBuddy?.installed
      ? ['已安装', '登录状态请通过测试确认', '']
      : ['未安装', '打开通道配置客户端', 'warn']
    const region = id === 'cn' ? '国内版' : '国际版'
    const accounts = (appState.accounts ?? []).filter(a => a.site === id)
    const selected = appState.settings?.[id === 'cn' ? 'selectedCnAccount' : 'selectedAiAccount']
    const pool = accounts.filter(a => a.enabled !== false && (!selected || selected === a.id))
    const n = pool.filter(a => a.usable).length
    if (!appState.switches?.effective?.[id]) return ['已暂停', '请检查下方服务开关', '']
    if (!accounts.length) return ['未配置', '请先添加账号', 'warn']
    if (pool.length && pool.every(a => a.status === 'expired'))
      return ['授权过期', '请重新登录 WorkBuddy ' + region + ' 并更新授权', 'bad']
    if (!n) return ['暂无可用账号', '请检查账号选择、授权和额度', 'warn']
    return ['账号可用', selected ? '已指定 1 个可用账号' : n + ' / ' + accounts.length + ' 个账号可用', 'good']
  }

  async function copy(value) {
    clearTimeout(timer)
    copied = copyError = ''
    try { await navigator.clipboard.writeText(value); copied = value }
    catch { copyError = '无法写入剪贴板，请选中文字手动复制' }
    timer = setTimeout(() => { copied = copyError = '' }, 2200)
  }

  async function test(channel, model) {
    const id = channel.id
    if (tests[id]?.busy) return
    tests[id] = { busy: true, text: '等待模型回复…' }
    const start = performance.now()
    try {
      const response = await fetch('/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply only with OK.' }], stream: false }),
        signal: AbortSignal.timeout(90000)
      })
      const data = await response.json()
      const text = data.choices?.[0]?.message?.content
      const ok = response.ok && typeof text === 'string' && text.trim().length > 0
      const reason = rejected(data.error) ? '上游拒绝该渠道，请使用官方客户端'
        : data.error?.code === 'WORKBUDDY_ACCOUNT_EXPIRED' ? '授权过期'
        : response.ok ? '未收到有效回复' : '请求失败'
      const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
      tests[id] = { ok, text: time + ' · ' + (ok ? '已收到回复' : reason) + ' · HTTP ' + response.status + ' · ' + ((performance.now() - start) / 1000).toFixed(1) + ' s' }
    } catch (e) {
      tests[id] = { ok: false, text: e.name === 'TimeoutError' ? '请求超时，请稍后重试' : '连接异常，请检查本地服务' }
    }
  }
</script>

<section aria-label="模型通道">
  <header>
    <div><strong>模型通道</strong><small>OpenAI Chat Completions</small></div>
    <div class="address"><code>{appState.endpoint}</code>
      <button onclick={() => copy(appState.endpoint)}>{copied === appState.endpoint ? '已复制' : '复制地址'}</button>
    </div>
  </header>
  {#each channels.filter(c => c.id !== 'chat' || appState.models?.includes(c.model)) as channel (channel.id)}
    {@const id = channel.id}
    {@const site = id === 'chat' ? 'ai' : id}
    {@const model = id === 'cn' && !appState.models?.includes(channel.model) ? 'deepseek-v4.1-flash-cn' : channel.model}
    {@const info = status(site)}
    {@const result = tests[id]}
    {@const refusal = recentRefusal(site)}
    <article class={id}>
      <div class="details">
        <div class="name"><button class="link" onclick={() => onOpen(site)}>{channel.title} ›</button>
          {#if refusal && info[2] === 'good'}
            <span class="warn">{refusal.mixed ? '部分请求被拒' : '近期请求被拒'}</span>
          {:else}
            <span class={info[2]}>{info[0]}</span>
          {/if}</div>
        <code>{model}</code>
        {#if id === 'chat'}<small>使用国际版额度 · 默认低推理 · 不调用工具，建议新建对话</small>{/if}
        <small>{info[1]}</small>
        <small aria-live="polite" class:good={result?.ok} class:bad={result?.ok === false}>{result?.text ?? ''}</small>
      </div>
      <div class="actions">
        <button aria-label={'复制 ' + channel.title + ' 模型名'} onclick={() => copy(model)}>{copied === model ? '已复制' : '复制模型'}</button>
        <button class="test" aria-label={'测试 ' + channel.title} disabled={result?.busy} onclick={() => test(channel, model)}>{result?.busy ? '测试中' : '测试'}</button>
      </div>
      {#if refusal}
        <aside>
          <strong>上游拒绝该调用渠道{refusal.code}</strong>
          <small>最近记录 · {refusal.time}</small>
          <div>请在 WorkBuddy 官方客户端中继续处理。此错误与账号过期无关，无需反复登录或重试。</div>
        </aside>
      {/if}
    </article>
  {/each}
  <article>
    <div class="details">
      <div class="name"><strong>独立本地网关</strong>
        <span>{appState.models?.includes(gateway.model) ? '已配置，需测试' : '未启用'}</span>
      </div>
      {#if appState.models?.includes(gateway.model)}
        <code>{gateway.model}</code>
        <small>使用网关自己的授权和额度，受国内版开关控制。</small>
        <small aria-live="polite" class:good={tests.gateway?.ok} class:bad={tests.gateway?.ok === false}>{tests.gateway?.text ?? ''}</small>
      {:else}
        <details><summary>配置方法</summary>
          <small>在用户目录的 <code>.buddy-desktop/local-gateway.json</code> 填入本机网关端口和已授权的模型 ID。配置示例</small>
          <code>{JSON.stringify({enabled:true,port:3425,model:'实际模型 ID'})}</code>
          <small>如需密钥，设置用户环境变量 BUDDY_LOCAL_GATEWAY_KEY 并重启应用。不会自动切换现有线路。</small>
        </details>
      {/if}
    </div>
    {#if appState.models?.includes(gateway.model)}
      <div class="actions">
        <button onclick={() => copy(gateway.model)}>{copied === gateway.model ? '已复制' : '复制模型'}</button>
        <button class="test" disabled={tests.gateway?.busy} onclick={() => test(gateway, gateway.model)}>{tests.gateway?.busy ? '测试中' : '测试'}</button>
      </div>
    {/if}
  </article>
  <footer aria-live="polite">{copyError || '点击通道名称管理账号。每次测试发送一条简短请求，可能消耗少量额度。'}</footer>
</section>

<style>
  section { background:var(--bg-card); border:1px solid var(--line); border-radius:14px; overflow:hidden; }
  header,article,.address,.actions,.name { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
  header,article { justify-content:space-between; padding:14px 18px; }
  header,footer { background:var(--wash); }
  article,footer { border-top:1px solid var(--line); }
  article { --accent:var(--cn); }
  .ai,.chat { --accent:var(--ai); }
  .codebuddy { --accent:var(--good); }
  .details { border-left:3px solid var(--accent); padding-left:12px; }
  aside { flex:1 0 100%; min-width:0; background:var(--warn-glow); border-radius:8px; padding:10px 12px; font-size:12px; line-height:1.7; }
  aside small { display:inline-block; margin-left:10px; }
  @media(max-width:700px) { aside small { display:block; margin-left:0; } }
  .details,.address { min-width:0; }
  summary { color:var(--cn); cursor:pointer; font-size:12px; margin-top:5px; }
  details { overflow-wrap:anywhere; }
  code { display:block; color:var(--ink-mid); font:12px/1.6 Consolas,monospace; user-select:text; overflow-wrap:anywhere; }
  .details code { margin-top:4px; }
  small,footer { display:block; color:var(--ink-mid); font-size:12px; line-height:1.6; }
  small:empty { display:none; }
  footer { padding:9px 18px; }
  span { color:var(--ink-mid); font-size:11px; border-radius:5px; padding:2px 6px; background:var(--bg-raised); }
  .good { color:var(--good); } .bad { color:var(--bad); } .warn { color:var(--warn); }
  button { font:inherit; font-size:12px; cursor:pointer; color:var(--ink); background:var(--bg-raised); border:1px solid var(--line-strong); border-radius:7px; padding:6px 10px; }
  button:hover { border-color:var(--cn); color:var(--cn); }
  button:disabled { opacity:.65; cursor:wait; }
  .link { font-size:14px; font-weight:600; padding:0; background:none; border:0; }
  .test { color:var(--cn); background:var(--cn-soft); border-color:transparent; min-width:58px; }
  @media(max-width:700px) { header,article { padding:12px; } .actions { margin-left:auto; } }
</style>
