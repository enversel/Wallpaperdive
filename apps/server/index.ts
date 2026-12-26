import http from 'node:http'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { uid, project } from '../../packages/schema.ts'
import { bytes, check, create, exportScene, inspectMetadata, list, load, Problem, read, save, store } from './storage.ts'
import { chat, chats, detect, request } from './providers.ts'

import { preview, stageImage, decide, imageRequest, keyDraft, resetDraft } from './images.ts'

import { suggest, prepare, partBytes, finishParts } from './parts.ts'
const port = z.coerce
  .number()
  .int()
  .min(1024)
  .max(65535)
  .parse(process.env.PORT || 4731)
const host = '127.0.0.1:' + port,
  origin = 'http://' + host
const token = randomBytes(32).toString('hex')
const assetToken = randomBytes(32).toString('hex')
const title = z.string().trim().min(1).max(128)
let busy = false,
  imports = 0
const server = http.createServer(async (req, res) => {
  const send = (data: unknown) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(data))
  }
  const binary = (data: Buffer, type: string) => {
    res.setHeader('Content-Type', type)
    res.end(data)
  }
  const h = req.headers
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  )
  if (h.host !== host || (h.origin && h.origin !== origin) || h['sec-fetch-site'] === 'cross-site') {
    res.writeHead(403).end()
    return
  }
  try {
    const url = new URL(req.url!, origin),
      route = url.pathname
    if (req.method === 'GET') {
      if (route === '/favicon.ico') {
        res.writeHead(204).end()
        return
      }
      if (route === '/') {
        res.setHeader('Set-Cookie', 'wd=' + assetToken + '; SameSite=Strict; HttpOnly; Path=/')
        return binary(
          Buffer.from(
            fs
              .readFileSync('dist/index.html', 'utf8')
              .replace('<head>', '<head><meta name="session" content="' + token + '">'),
          ),
          'text/html; charset=utf-8',
        )
      }
      if (/^\/assets\/[\w-]+\.(css|js)$/.test(route))
        return binary(
          fs.readFileSync('dist' + route),
          route.endsWith('js') ? 'text/javascript' : 'text/css',
        )
      if (route.startsWith('/part/') && h.cookie?.split('; ').includes('wd=' + assetToken)) {
        const [, , id, job, key] = route.split('/')
        return binary(partBytes(id, job, key), 'image/png')
      }
      if (route.startsWith('/draft/') && h.cookie?.split('; ').includes('wd=' + assetToken)) {
        const [, , id, job] = route.split('/')
        return binary(preview(id, job).data, 'image/png')
      }
      if (route.startsWith('/image/') && h.cookie?.split('; ').includes('wd=' + assetToken)) {
        const [, , id, key] = route.split('/')
        return binary(bytes(id, key), 'image/' + key.split('.')[1])
      }
      res.writeHead(404).end()
      return
    }
    if (req.method !== 'POST' || h.origin !== origin || h['x-wd'] !== token) {
      res.writeHead(403).end()
      return
    }
    const max = route === '/import' ? 96 * 1024 ** 2 : ['/upload', '/inspect-image'].includes(route) ? 32 * 1024 ** 2 : 2e6
    if (!h['content-length'] || Number(h['content-length']) > max || imports >= 4)
      throw new Problem('요청 크기 또는 동시 작업 수 제한 초과')
    const parts: Buffer[] = []
    imports++
    res.once('close', () => imports--)
    let received = 0
    for await (const chunk of req) {
      if ((received += chunk.length) > max) throw new Problem('요청 크기 제한 초과')
      parts.push(chunk)
    }
    const data = Buffer.concat(parts)
    if (route === '/inspect-image') return send(await inspectMetadata(data, url.searchParams.get('name') || ''))
    if (route === '/upload') {
      const id = uid.parse(url.searchParams.get('id'))
      return send(
        await store(
          id,
          data,
          url.searchParams.get('name') || '',
          url.searchParams.get('derived') === '1' ? '파생 이미지' : undefined,
        ),
      )
    }
    const input = JSON.parse(data.toString())
    if (route === '/list')
      return send({ projects: list(), imageAPI: !!process.env.WALLPAPERDIVE_IMAGE_KEY })
    if (route === '/create') return send(await create(title.parse(input.title), input.sample === true))
    if (route === '/import') {
      const p = project.parse(input.project)
      return send(await create(p.title, false, p, z.record(z.string(), z.string()).parse(input.files)))
    }
    if (route === '/save') return send(save(project.parse(input)))
    if (route === '/detect') return send(await detect())
    if (['/chat', '/generate', '/suggest', '/split'].includes(route)) {
      if (busy) throw new Problem('이미 작업 중입니다')
      busy = true
      const job = new AbortController(),
        signal = AbortSignal.any([
          job.signal,
          AbortSignal.timeout(route === '/generate' ? 300000 : 180000),
        ])
      res.once('close', () => job.abort())
      try {
        const p = load(uid.parse(input.id))
        if (route === '/suggest') return send(await suggest(p, input, signal))
        if (route === '/split') return send(await prepare(p, input))
        res.setHeader('Content-Type', 'application/x-ndjson')
        const emit = (event: object) => res.write(JSON.stringify(event) + '\n')
        emit({ status: '요청 시작' })
        try {
          if (route === '/generate') await stageImage(p, imageRequest.parse(input), signal, emit)
          else await chat(p, request.parse(input), signal, emit)
        } catch (err) {
          emit({ error: err instanceof Problem ? err.message : '작업 중단 또는 시간 초과' })
        }
        res.end()
        return
      } finally {
        busy = false
      }
    }
    const p = load(uid.parse(input.id))
    if (route === '/open') return send({ project: p, history: chats(p.id) })
    if (route === '/restore')
      return send(
        project.parse(
          JSON.parse(
            read(2e6, p.id, 'revisions', z.int().min(0).parse(input.number) + '.json').toString(),
          ),
        ),
      )
    check({ ...p, revision: input.revision })
    if (route === '/parts/decide')
      return send(await finishParts(p, uid.parse(input.job), z.boolean().parse(input.accept)))
    if (route === '/draft/key')
      return send(await keyDraft(p, uid.parse(input.job), z.string().regex(/^#[0-9a-f]{6}$/i).parse(input.color), z.number().min(0).max(100).parse(input.tolerance)))
    if (route === '/draft/reset') return send(await resetDraft(p, uid.parse(input.job)))
    if (route === '/decide')
      return send(await decide(p, uid.parse(input.job), z.boolean().parse(input.accept), input.allowOpaque === true))
    if (route === '/duplicate') return send(await create(title.parse(input.title), false, p))
    if (route === '/export') return send(exportScene(p))
    if (route === '/backup') {
      if (p.assets.reduce((sum, a) => sum + a.bytes, 0) > 68 * 1024 ** 2)
        throw new Problem('이동용 백업은 에셋 합계 68 MiB까지 가능합니다')
      return send({
        project: p,
        files: Object.fromEntries(p.assets.map((a) => [a.id, bytes(p.id, a.id).toString('base64')])),
      })
    }
    throw new Problem('지원하지 않는 작업')
  } catch (e) {
    res.statusCode = 400
    send({
      error:
        e instanceof Problem
          ? e.message
          : e instanceof z.ZodError
            ? '입력값을 확인하세요 · ' + e.issues[0]?.path.join('.')
            : '파일이나 프로젝트를 처리할 수 없습니다. 저장 폴더와 파일을 확인하세요.',
    })
  }
})
server.on('error', () => {
  console.error('포트 사용 중입니다. 기존 창을 확인하거나 PORT를 변경하세요. ' + origin)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  try { list() } catch (error) {
    console.error(error instanceof Problem ? error.message : '저장 폴더 초기화 실패')
    server.close(); process.exitCode=1; return
  }
  console.log('Wallpaperdive ' + origin + ' · Ctrl+C 종료')
  if (process.argv.includes('--open') && process.platform === 'win32') spawn('explorer.exe', [origin])
})
