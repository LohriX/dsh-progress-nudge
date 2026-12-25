/** 写一个 JSON 响应；所有错误都走这里，保证客户端拿到的形状一致。 */
export function sendJson(res, code, data) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

/** 读请求体并解析成对象；超限或非法 JSON 会 reject。 */
export function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text.trim() ? JSON.parse(text) : {})
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

/** 从请求里取 URL；host 头缺失时退回本机。 */
export function urlOf(req) {
  return new URL(`http://${String(req.headers?.host || '127.0.0.1')}${String(req.url || '/')}`)
}
