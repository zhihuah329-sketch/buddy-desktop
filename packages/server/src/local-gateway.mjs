import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export const GATEWAY_MODEL = 'buddy-local-gateway'

export function gatewayConfig(dir = join(homedir(), '.buddy-desktop')) {
  try {
    const { port, model, enabled } = JSON.parse(readFileSync(join(dir, 'local-gateway.json'), 'utf8').replace(/^\uFEFF/, ''))
    if (enabled !== true || !Number.isInteger(port) || port < 1024 || port > 65535 ||
        typeof model !== 'string' || !model.trim() || model.length > 200 || model === GATEWAY_MODEL) return null
    return { port, model: model.trim() }
  } catch { return null }
}

export function gatewayModels(dir) {
  return gatewayConfig(dir) ? [GATEWAY_MODEL] : []
}

export async function relayGateway(req, res, payload, options, fail) {
  const config = gatewayConfig(options.dataDir)
  if (!config) return fail(404, '本地网关尚未配置。', 'gateway_unconfigured')
  if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))
    return fail(403, '仅允许本机调用独立网关。', 'gateway_local_only')
  if (options.switches?.allows('cn') !== true) return fail(503, '请打开服务总开关和国内版线路。', 'gateway_disabled')
  if (config.port === req.socket.localPort) return fail(409, '网关不能指向 Buddy Desktop 自身。', 'gateway_loop')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 300000)
  const close = () => ctrl.abort()
  res.once('close', close)
  try {
    const headers = { 'content-type': 'application/json' }
    const key = process.env.BUDDY_LOCAL_GATEWAY_KEY
    if (key) headers.authorization = 'Bearer ' + key
    const response = await fetch('http://127.0.0.1:' + config.port + '/v1/chat/completions', {
      method: 'POST', headers, redirect: 'error', signal: ctrl.signal,
      body: JSON.stringify({ ...payload, model: config.model })
    })
    if (!response.ok) {
      await response.body?.cancel()
      const reason = [401,403].includes(response.status) ? '请检查本地网关的独立授权。'
        : response.status === 429 ? '本地网关限流或额度不足。' : '本地网关拒绝了请求，请检查模型名和上游状态。'
      return fail(response.status, reason, 'gateway_rejected')
    }
    const type = payload.stream === true ? 'text/event-stream' : 'application/json'
    if (!response.body || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== type) {
      await response.body?.cancel()
      return fail(502, '网关响应格式不匹配。', 'gateway_protocol')
    }
    res.writeHead(200, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' })
    await pipeline(Readable.fromWeb(response.body), res, { signal: ctrl.signal })
  } catch {
    if (res.destroyed) return
    if (res.headersSent) return res.destroy()
    return ctrl.signal.aborted ? fail(504, '本地网关响应超时。', 'gateway_timeout')
      : fail(502, '无法连接本地网关，请检查服务和端口。', 'gateway_offline')
  } finally {
    clearTimeout(timer)
    res.off('close', close)
  }
}
