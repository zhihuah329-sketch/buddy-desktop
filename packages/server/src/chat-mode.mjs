export const CHAT_MODEL = 'deepseek-v4.1-flash-ai-chat'

export function chatPayload(input) {
  const messages = input.messages
  const hasInstructions = messages.some(m => /^(system|developer)$/i.test(m?.role))
  const body = { ...input, tool_choice: 'none' }
  for (const key of ['tools', 'functions', 'function_call', 'parallel_tool_calls']) delete body[key]
  if (!hasInstructions && !input.response_format) {
    body.messages = [{ role: 'system', content: '请用对方的语言自然交流，结合前文直接回应。闲聊时像日常对话一样简洁，需要解释时再展开。不要虚构经历或声称执行了未执行的操作。' }, ...messages]
  }
  if (body.reasoning_effort == null && body.reasoning?.effort == null &&
      body.reasoning?.enabled !== false && body.thinking?.type !== 'disabled') {
    body.reasoning_effort = 'low'
  }
  return body
}
