import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Problem, resolveStorageRoot } from './storage.ts'

const MAX = 32 * 1024 ** 2
// Codex's official image tool writes per-thread artifacts under CODEX_HOME/generated_images,
// or under the current workspace's generated_images directory. Do not scan either directory,
// follow links, read agent prose, or use arbitrary saved paths.
export function readGeneratedImage(
  item: { id: string; result?: unknown; savedPath?: unknown },
  threadId: string,
  workdir: string,
  startedAt: number,
  codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
): Buffer {
  if (typeof item.result === 'string' && item.result.length) {
    const encoded = item.result.trim()
    if (encoded.length > Math.ceil(MAX / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      throw new Problem('ImageGen 출력 인코딩 오류')
    const output = Buffer.from(encoded, 'base64')
    if (output.length > MAX || output.toString('base64') !== encoded)
      throw new Problem('잘린 이미지 데이터')
    return output
  }
  // Match the exact official artifact name to this completed tool event.
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(item.id) || !/^[a-f0-9-]{36}$/i.test(threadId) ||
      typeof item.savedPath !== 'string' || !path.isAbsolute(item.savedPath))
    throw new Problem('ImageGen PNG 데이터 없음 · 파일 가져오기를 이용하세요')
  const filename = item.id + '.png'
  const locations = [
    path.join(workdir, 'generated_images'),
    path.join(codexHome, 'generated_images', threadId),
  ]
  for (const directory of locations) {
    if (!path.isAbsolute(directory)) continue
    const expected = path.join(directory, filename)
    if (path.basename(item.savedPath).toLowerCase() !== filename.toLowerCase()) continue
    try {
      const canonical = resolveStorageRoot(directory)
      const file = path.join(canonical, filename)
      if (path.relative(expected, item.savedPath) !== '' && path.relative(file, item.savedPath) !== '') continue
      const stat = fs.lstatSync(file)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 ||
          stat.size > MAX || stat.size < 8 ||
          stat.mtimeMs < startedAt - 1000 || stat.birthtimeMs < startedAt - 1000 ||
          path.relative(file, fs.realpathSync.native(file)) !== '')
        throw Error('invalid artifact')
      const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
      try {
        const opened = fs.fstatSync(fd, { bigint: true })
        const expectedStat = fs.lstatSync(file, { bigint: true })
        if (!opened.isFile() || expectedStat.isSymbolicLink() || opened.nlink !== 1n ||
            opened.dev !== expectedStat.dev || opened.ino !== expectedStat.ino ||
            opened.size !== BigInt(stat.size) || opened.size > BigInt(MAX)) throw Error('changed artifact')
        const result = Buffer.alloc(Number(opened.size))
        let offset = 0
        while (offset < result.length) {
          const count = fs.readSync(fd, result, offset, result.length - offset, offset)
          if (!count) throw Error('short read')
          offset += count
        }
        return result
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      throw new Problem('ImageGen 결과 파일 확인 실패 · 직접 가져오기를 이용하세요')
    }
  }
  throw new Problem('ImageGen 결과 경로를 확인할 수 없습니다 · 파일 가져오기를 이용하세요')
}
