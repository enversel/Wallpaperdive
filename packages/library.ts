// Removing an item from the current library is reversible: the storage layer
// retains its content-addressed bytes for old revisions and Undo. Never unlink
// a live texture, source, reference or recorded reconstruction input.
import { project, type Project } from './schema.ts'

export function assetUsage(p: Project, id: string): string[] {
  const uses = new Set<string>()
  for (const l of p.layers) {
    const r = l.boneRig
    if (l.clickImage?.assetId===id)uses.add('클릭 이미지 효과: '+(l.name||'이름 없음'))
    if (l.assetId === id || r?.assetIds.includes(id) || r?.assembly?.sheetAssetId === id ||
        r?.parts.some(part => part.assetId === id || part.repairSource === id ||
          part.generation?.source === id || part.generation?.output === id)) {
      uses.add('레이어: ' + (l.name || '이름 없음'))
    }
  }
  for (const a of p.assets) {
    if (a.id !== id && (a.derivedFrom === id || a.generation?.references.includes(id))) {
      uses.add('연결 에셋: ' + a.name)
    }
  }
  return [...uses]
}

export function removeLibraryAsset(p: Project, id: string): Project {
  if (!p.assets.some(a => a.id === id)) throw new Error('에셋이 이미 삭제되었거나 존재하지 않습니다.')
  const uses = assetUsage(p, id)
  if (uses.length) {
    throw new Error('사용 중인 에셋은 삭제할 수 없습니다. 연결된 레이어/에셋을 먼저 정리하세요. · ' +
      uses.slice(0, 3).join(', ') + (uses.length > 3 ? ' 외 ' + (uses.length - 3) + '개' : ''))
  }
  return project.parse({ ...p, assets: p.assets.filter(a => a.id !== id) })
}
