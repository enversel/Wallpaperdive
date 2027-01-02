import {exportRigPack} from './rig-pack'
import http from 'node:http'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { uid, project } from '../../packages/schema.ts'
import {isLocale,LOCALES} from '../../packages/i18n.ts'
import {translateServerError} from '../../packages/i18n-errors.ts'
import {loadLocale,saveLocale} from './locale.ts'
import { AssemblyInputError } from '../../packages/assembly.ts'
import {requestDeadline,requestSignal,isTimeout} from './job-lifecycle.ts'
import {startDiagnosticSession,beginDiagnosticRequest,withDiagnosticRequest,endDiagnosticRequest,logEvent} from './diagnostics.ts'
import { bytes, check, create, exportScene, inspectMetadata, list, load, Problem, read, save, store, trashProject } from './storage.ts'
import { chat, chats, detect, request } from './providers.ts'

import { preview, stageImage, decide, imageRequest, keyDraft, resetDraft } from './images.ts'

import { suggest, prepare, partBytes, finishParts } from './parts.ts'
import {listSegmentationEngines} from './sam.ts'
import {startStr,reviewStr,openStr,exportStr,strPreview,repairStr} from './str.ts'
import {prepareUeco,uecoStatus,restoreUeco,uecoPreview,exportUeco} from './ueco.ts'
import {parallelOpen,parallelStart,parallelResume,parallelReassemble,parallelRecoverSheet,parallelRepair,parallelApprove,parallelExport,parallelImage,ForegroundReviewError} from './parallel-dday.ts'
import {DdayPlanError,planDday,remaskSamday,extendSamday,approveSamdayForeground,reviewSamdayFinal,startDday,openDday,candidateDday,adjustDday,decideDday,replanDday,reuseDday,deleteDdayCandidate,undoDdayCut,exportDday,ddayImage} from './dday.ts'
import {normalizeSourceAlpha} from './alpha-normalize.ts'
import { prepareDecomposition, prepareAnchoredOcclusion,prepareSeeThrough,refineSeeThrough,seeThroughDepthBytes, recoverAnchoredDraft, decompositionForegroundBytes, decompositionBytes, decompositionCompositeBytes, mergeDecompositionRepair, finishDecomposition,importDecompositionPsd,exportDecompositionPsd,applyPsdMetadata } from './decomposition.ts'
import { proposeRigEdit } from './rig-edit.ts'
import {preparePsdBrows,decidePsdBrows} from './psd-brow.ts'
import {logRigSource,decideMotionDiagnostic,diagnoseSavedRig} from './rig-diagnostics.ts'
import {prepareDraftUpscale} from './rig-upscale.ts'
import {inferAnchoredOcclusion,anchoredOwnershipMap,AnchorOrderError} from './anchored.ts'
import { reviewAssemblySheet } from './assembly-review.ts'
import { planDiveAgent } from './dive-agent.ts'
import {interveneDiveAgent} from './dive-intervention.ts'
import { generateAssemblySheet, importAssemblySheet, reopenAssemblySheet, recoverAssemblySheet, assemblySheetPreview, keyAssemblySheet, approveAssemblySheet, analyzeAssemblySheet, prepareAssemblySheet } from './assembly.ts'
import { DivePlanError, analyzeDive, analyzePsdRig, textDirectDive, repairDive, approveRepair, repairPreview, prepareRig, decideRig, rigPreview, rigPartBytes, standaloneRig } from './dive.ts'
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
  const trace=beginDiagnosticRequest(req.method,req.url)
  res.once('finish',()=>endDiagnosticRequest(trace,res.statusCode))
  res.once('close',()=>endDiagnosticRequest(trace,res.statusCode,!res.writableFinished))
  return withDiagnosticRequest(trace,async()=>{
  // Translate only presentation errors; keep logs, progress discriminators,
  // project objects, provider answers and saved strings intact.
  const uiResponse=(data:unknown)=>{
    if(data&&typeof data==='object'&&'error' in data&&typeof data.error==='string'){
      const header=req.headers['x-wd-locale'],uiLocale=isLocale(header)?header:loadLocale()??'en-US'
      return {...data,error:translateServerError(data.error,uiLocale)}
    }
    return data
  }
  const send = (data: unknown) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(uiResponse(data)))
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
              .replace('<head>', '<head><meta name="session" content="' + token + '"><meta name="wd-locale" content="'+(loadLocale()??'')+'">'),
          ),
          'text/html; charset=utf-8',
        )
      }
      if (/^\/assets\/[\w-]+\.(css|js)$/.test(route))
        return binary(
          fs.readFileSync('dist' + route),
          route.endsWith('js') ? 'text/javascript' : 'text/css',
        )
      if (h.cookie?.split('; ').includes('wd=' + assetToken)) {
        const str=route.match(/^\/str-image\/([a-z0-9-]+)\/([a-f0-9]{64}\.[a-z]+)\/([a-f0-9]{64})\/([a-f0-9]{64})\/([a-z0-9_-]+)$/i)
        if(str)return binary(strPreview(load(uid.parse(str[1])),str[2],str[3],str[4],str[5]),'image/png')
        const ue=route.match(/^\/ueco-image\/([a-z0-9-]+)\/([a-f0-9]{64}\.[a-z]+)\/([a-f0-9]{64})\/([a-z0-9_-]+)$/i)
        if(ue)return binary(await uecoPreview(load(uid.parse(ue[1])),ue[3],ue[2],ue[4]),'image/png')
        const pd=route.match(/^\/parallel-dday-image\/([a-z0-9-]+)\/([a-f0-9]{64}\.[a-z]+)\/([a-z0-9-]+)\/([a-z0-9_-]+)$/i)
        if(pd)return binary(await parallelImage(load(uid.parse(pd[1])),pd[2],pd[3],pd[4]),'image/png')
        const dd=route.match(/^\/dday-image\/([a-z0-9-]+)\/([a-f0-9]{64}\.[a-z]+)\/([a-z0-9-]+)\/([a-z0-9_-]+)$/i)
        if(dd)return binary(await ddayImage(load(uid.parse(dd[1])),dd[2],dd[3],dd[4],url.searchParams.get('candidate')??undefined,url.searchParams.get('zoom')==='1'),'image/png')
        const m=route.match(/^\/dive-part\/([a-z0-9-]+)\/([a-z0-9-]+)\/([\w-]+)\/(image|mask|repairMask)$/i)
        if(m){const [,id,job,key,kind]=m;return binary(decompositionBytes(id,job,key,z.enum(['image','mask','repairMask']).parse(kind)),'image/png')}
        const ownership=route.match(/^\/dive-anchor-map\/([a-z0-9-]+)\/([a-z0-9-]+)$/i)
        if(ownership)return binary((await anchoredOwnershipMap(ownership[1],ownership[2])).guide,'image/png')
        const seeDepth=route.match(/^\/dive-see-depth\/([a-z0-9-]+)\/([a-z0-9-]+)$/i)
        if(seeDepth)return binary(seeThroughDepthBytes(seeDepth[1],seeDepth[2]),'image/png')
        const foreground=route.match(/^\/dive-foreground\/([a-z0-9-]+)\/([a-z0-9-]+)$/i)
        if(foreground)return binary(await decompositionForegroundBytes(foreground[1],foreground[2]),'image/png')
        const composite=route.match(/^\/dive-composite\/([a-z0-9-]+)\/([a-z0-9-]+)$/i)
        if(composite)return binary(decompositionCompositeBytes(composite[1],composite[2]),'image/png')
        const sheet=route.match(/^\/dive-sheet-preview\/([a-z0-9-]+)\/([a-z0-9-]+)$/i)
        if(sheet)return binary(assemblySheetPreview(sheet[1],sheet[2]),'image/png')
        const aiRepair=route.match(/^\/dive-repair-preview\/([a-z0-9-]+)\/([a-z0-9-]+)$/i)
        if(aiRepair)return binary(repairPreview(aiRepair[1],aiRepair[2]),'image/png')
        const previewRig=route.match(/^\/dive-rig-preview\/([a-z0-9-]+)\/([a-z0-9-]+)$/i)
        if(previewRig)return binary(rigPreview(previewRig[1],previewRig[2]),'image/png')
        const rigImage=route.match(/^\/dive-rig-image\/([a-z0-9-]+)\/([a-z0-9-]+)\/([a-f0-9]{64}\.png)$/i)
        if(rigImage)return binary(rigPartBytes(rigImage[1],rigImage[2],rigImage[3]),'image/png')
      }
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
    // STR is the sole new PSD creation route. Older branches and standalone historical tests retain their implementation.
    if(/^\/(ueco|dday|parallel-dday)\//.test(route)||['/dive/prepare','/dive/see-through','/dive/see-refine','/dive/anchor-order','/dive/anchor-apply','/dive/anchor-recover','/dive/sheet-generate','/dive/sheet-import','/dive/sheet-reopen','/dive/sheet-key','/dive/sheet-approve','/dive/sheet-analyze','/dive/sheet-review','/dive/sheet-prepare','/dive/sheet-recover','/dive/repair','/dive/repair-file','/dive/manual-repair','/dive/repair-decide','/dive/analyze','/dive/direct'].includes(route))throw new Problem('STR 브랜치에서는 See-through 제작만 지원합니다.')
    const max = ['/str/open','/str/review'].includes(route) ? 16 * 1024 ** 2 : route === '/dive/psd-import' ? 64 * 1024 ** 2 : route === '/import' ? 96 * 1024 ** 2 : ['/upload', '/inspect-image','/dive/repair-file','/dive/sheet-import'].includes(route) ? 32 * 1024 ** 2 : 2e6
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
    if (route === '/dive/psd-import') {
      const id=uid.parse(url.searchParams.get('id')),p=load(id)
      const revision=z.coerce.number().int().nonnegative().parse(url.searchParams.get('revision'))
      const started=performance.now(),draft=await importDecompositionPsd(p,{id,revision,asset:url.searchParams.get('asset'),confirmed:url.searchParams.get('confirmed')==='true'},data)
      try{logRigSource(draft,performance.now()-started,data.length)}catch{/* no-op */}
      return send(draft)
    }
    if(route==='/str/export'){const input=JSON.parse(data.toString()),p=load(uid.parse(input.id));res.setHeader('Content-Disposition','attachment; filename=STR.psd');return binary(await exportStr(p,input),'image/vnd.adobe.photoshop')}
    if(route==='/ueco/export'){const input=JSON.parse(data.toString()),p=load(uid.parse(input.id));res.setHeader('Content-Disposition','attachment; filename="UECO.psd"');return binary(await exportUeco(p,input),'image/vnd.adobe.photoshop')}
    if(route==='/parallel-dday/export'){const input=JSON.parse(data.toString()),p=load(uid.parse(input.id));res.setHeader('Content-Disposition','attachment; filename="DDAY-parallel.psd"');return binary(parallelExport(p,input),'image/vnd.adobe.photoshop')}
    if(route==='/dday/export'){const input=JSON.parse(data.toString()),p=load(uid.parse(input.id));res.setHeader('Content-Disposition','attachment; filename="DDAY.psd"');return binary(await exportDday(p,input),'image/vnd.adobe.photoshop')}
    if (route === '/dive/psd-export') {
      const input=JSON.parse(data.toString()),p=load(uid.parse(input.id))
      res.setHeader('Content-Disposition','attachment; filename="Wallpaperdive-character.psd"')
      return binary(exportDecompositionPsd(p,input),'image/vnd.adobe.photoshop')
    }
    if (route === '/dive/sheet-import') {
      const id=uid.parse(url.searchParams.get('id')),p=load(id)
      const revision=z.coerce.number().int().nonnegative().parse(url.searchParams.get('revision'))
      return send(await importAssemblySheet(p,{id,revision,asset:url.searchParams.get('asset'),confirmed:url.searchParams.get('confirmed')==='true'},data))
    }
    if (route === '/dive/repair-file') {
      const id=uid.parse(url.searchParams.get('id')),p=load(id)
      const revision=z.coerce.number().int().nonnegative().parse(url.searchParams.get('revision'))
      const job=uid.parse(url.searchParams.get('job')),partId=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/).parse(url.searchParams.get('partId'))
      if(url.searchParams.get('confirmed')!=='true')throw new Problem('복원 입력을 먼저 확인하세요')
      const rawPlacement=url.searchParams.get('placement')
      return send(await mergeDecompositionRepair(p,{id,revision,job,partId,confirmed:true,...(rawPlacement?{placement:JSON.parse(rawPlacement)}:{})},data))
    }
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
    if(route==='/ui-locale'){
      const q=z.strictObject({locale:z.enum(LOCALES).optional()}).parse(input)
      return send({locale:q.locale?saveLocale(q.locale):loadLocale()})
    }
    if(input&&typeof input==='object'&&'provider' in input)logEvent('provider-selected',{provider:input?.provider})
    if(route==='/diagnostic/client-error'){
      const detail=z.strictObject({scope:z.enum(['studio','dive-workshop']),name:z.enum(['Error','TypeError','RangeError','SyntaxError','AbortError','ReferenceError'])}).parse(input)
      logEvent('client-error',{outcome:'error',reason:detail.scope==='studio'?'studio-render':'dive-render',error:{name:detail.name}})
      return send({diagnostic:trace.id.slice(0,8)})
    }
    if (route === '/list')
      return send({ projects: list(), imageAPI: !!process.env.WALLPAPERDIVE_IMAGE_KEY })
    if (route === '/delete-project') {
      const q = z.strictObject({ id: uid, revision: z.int().nonnegative(), confirmed: z.literal(true) }).parse(input)
      // Deletion must not race with an AI job, upload, export or other write.
      if (busy || imports > 1) throw new Problem('다른 작업이 완료된 후 프로젝트를 삭제하세요.')
      return send(trashProject(q.id, q.revision))
    }
    if (route === '/create') return send(await create(title.parse(input.title), input.sample === true))
    if (route === '/import') {
      const p = project.parse(input.project)
      return send(await create(p.title, false, p, z.record(z.string(), z.string()).parse(input.files)))
    }
    if (route === '/save') return send(save(project.parse(input)))
    if (route === '/detect') return send(await detect())
    if (route === '/dive/engines') return send(await listSegmentationEngines())
    if (['/dive/psd-brow','/dive/rig-upscale','/str/start','/str/repair','/ueco/restore','/chat', '/generate', '/suggest', '/split','/dive/analyze','/dday/plan','/dday/start','/dday/candidate','/dday/sam-remask','/dday/sam-review','/parallel-dday/start','/parallel-dday/resume','/parallel-dday/repair','/dive/psd-analyze','/dive/direct','/dive/rig-edit','/dive/agent-plan','/dive/agent-intervene','/dive/prepare','/dive/see-through','/dive/see-refine','/dive/repair','/dive/manual-repair','/dive/rig','/dive/sheet-generate','/dive/sheet-analyze','/dive/sheet-review','/dive/anchor-order','/dive/anchor-apply','/dive/anchor-recover','/dive/sheet-prepare'].includes(route)) {
      if (busy) throw new Problem('이미 작업 중입니다')
      busy = true
      const modelRequest=!(route==='/dday/candidate'&&input?.samStage==='local-cut')&&['/dive/psd-brow','/str/repair','/ueco/restore','/chat','/generate','/suggest','/dive/analyze','/dday/plan','/dday/candidate','/dday/sam-review','/parallel-dday/start','/parallel-dday/resume','/parallel-dday/repair','/dive/psd-analyze','/dive/direct','/dive/rig-edit','/dive/agent-plan','/dive/agent-intervene','/dive/repair','/dive/sheet-generate','/dive/sheet-analyze','/dive/sheet-review','/dive/anchor-order'].includes(route)
      let modelFailed=false
      // Motion preflight may reject locally; the rig-edit handler records its
      // actual provider planning stage only after that guard.
      const providerScoped=modelRequest&&route!=='/dive/rig-edit'
      if(providerScoped)logEvent('provider-start',{provider:input?.provider,outcome:'start'})
      const job = new AbortController(),
        signal = requestSignal(job.signal,(route==='/dive/prepare'&&input?.samEngine||route==='/dive/see-through'||route==='/dive/see-refine'||route==='/str/start'||route==='/dive/rig-upscale')?undefined:requestDeadline(route,input?.provider,modelRequest))
      res.once('close', () => job.abort())
      try {
        const p = load(uid.parse(input.id))
        if(route==='/dive/psd-brow')return send(await preparePsdBrows(p,input,signal))
        if(route==='/str/start')return send(await startStr(p,input,signal))
        if(route==='/str/repair')return send(await repairStr(p,input,signal))
        if(route==='/ueco/restore')return send(await restoreUeco(p,input,signal))
        if (route === '/suggest') return send(await suggest(p, input, signal))
        if (route === '/dive/sheet-generate') return send(await generateAssemblySheet(p,input,signal))
        if (route === '/dive/sheet-analyze') return send(await analyzeAssemblySheet(p,input,signal))
        if (route === '/dive/sheet-review') return send(await reviewAssemblySheet(p,input,signal))
        if (route === '/dive/sheet-prepare') return send(await prepareAssemblySheet(p,input))
        if(route==='/parallel-dday/start')return send(await parallelStart(p,input,signal))
        if(route==='/parallel-dday/resume')return send(await parallelResume(p,input,signal))
        if(route==='/parallel-dday/repair')return send(await parallelRepair(p,input,signal))
        if(route==='/dday/start')return send(await startDday(p,input,signal))
        if(route==='/dday/plan')return send(await planDday(p,input,signal))
        if(route==='/dday/sam-review')return send(await reviewSamdayFinal(p,input,signal))
        if(route==='/dday/sam-remask')return send(await remaskSamday(p,input,signal))
        if(route==='/dday/candidate')return send(await candidateDday(p,input,signal))
        if (route === '/dive/analyze') return send(await analyzeDive(p,input,signal))
        if (route === '/dive/psd-analyze') return send(await analyzePsdRig(p,input,signal))
        if (route === '/dive/direct') return send(await textDirectDive(p,input,signal))
        if (route === '/dive/agent-plan') return send(await planDiveAgent(p,input,signal))
        if (route === '/dive/agent-intervene') return send(await interveneDiveAgent(p,input,signal))
        if (route === '/dive/rig-edit') return send(await proposeRigEdit(p,input,signal))
        if (route === '/dive/rig-upscale') return send(await prepareDraftUpscale(p,input,signal))
        if (route === '/dive/prepare') return send(await prepareDecomposition(p,input,signal))
        if (route === '/dive/see-through') return send(await prepareSeeThrough(p,input,signal))
        if (route === '/dive/see-refine') return send(await refineSeeThrough(p,input,signal))
        if(route==='/dive/anchor-order')return send(await inferAnchoredOcclusion(p,input,signal))
        if(route==='/dive/anchor-apply')return send(await prepareAnchoredOcclusion(p,input))
        if(route==='/dive/anchor-recover')return send(await recoverAnchoredDraft(p,input))
        if (route === '/dive/repair') return send(await repairDive(p,input,signal))
        if (route === '/dive/manual-repair') return send(await mergeDecompositionRepair(p,input))
        if (route === '/dive/rig') {logEvent('rig-prepare',{outcome:'start'});const result=await prepareRig(p,input);logEvent('rig-validation',{outcome:'ok',stats:{bones:result.stats.bones,slots:result.stats.slots,triangles:result.stats.triangles, warnings:result.warnings.length}});return send(result)}
        if (route === '/split') return send(await prepare(p, input))
        res.setHeader('Content-Type', 'application/x-ndjson')
        const emit = (event: object) => res.write(JSON.stringify(uiResponse(event)) + '\n')
        emit({ status: '요청 시작' })
        try {
          if (route === '/generate') await stageImage(p, imageRequest.parse(input), signal, emit)
          else await chat(p, request.parse(input), signal, emit)
        } catch (err) {
          modelFailed=true
          logEvent('provider-error',{error:err,provider:input?.provider,outcome:'error',reason:isTimeout(err)?'provider-timeout':undefined})
          emit({ error: isTimeout(err)?'AI 제공자 응답 시간 초과 · 진단 ID '+trace.id.slice(0,8):err instanceof Problem||err instanceof AssemblyInputError ? err.message : '작업 중단 또는 응답 오류 · 진단 ID '+trace.id.slice(0,8) })
        }
        res.end()
        return
      } catch(error) {
        modelFailed=true
        if(providerScoped)logEvent('provider-error',{provider:input?.provider,error,outcome:'error',reason:isTimeout(error)?'provider-timeout':undefined})
        throw error
      } finally {
        if(providerScoped&&!modelFailed)logEvent('provider-complete',{provider:input?.provider,outcome:'ok'})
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
    if(route==='/dive/motion-decision')return send(decideMotionDiagnostic(p,input))
    check({ ...p, revision: input.revision })
    if(route==='/str/open')return send(await openStr(p,input))
    if(route==='/str/review')return send(await reviewStr(p,input))
    if(route==='/ueco/prepare')return send(await prepareUeco(p,input))
    if(route==='/ueco/status')return send(await uecoStatus(p,input))
    if(route==='/parallel-dday/open')return send(await parallelOpen(p,input))
    if(route==='/parallel-dday/reassemble')return send(await parallelReassemble(p,input))
    if(route==='/parallel-dday/recover-sheet')return send(await parallelRecoverSheet(p,input))
    if(route==='/parallel-dday/approve')return send(await parallelApprove(p,input))
    if(route==='/dday/sam-budget')return send(await extendSamday(p,input))
    if(route==='/dday/open')return send(await openDday(p,input))
    if(route==='/dday/sam-foreground')return send(await approveSamdayForeground(p,input))
    if(route==='/dday/adjust')return send(await adjustDday(p,input))
    if(route==='/dday/reuse')return send(await reuseDday(p,input))
    if(route==='/dday/delete-candidate')return send(await deleteDdayCandidate(p,input))
    if(route==='/dday/undo-cut')return send(await undoDdayCut(p,input))
    if(route==='/dday/decide')return send(await decideDday(p,input))
    if(route==='/dday/replan')return send(await replanDday(p,input))
    if(route==='/dive/rig-diagnostic')return send(diagnoseSavedRig(p,input))
    if (route === '/dive/psd-brow-decision') return send(await decidePsdBrows(p,input))
    if (route === '/dive/psd-plan') return send(applyPsdMetadata(p,input))
    if (route === '/dive/normalize-alpha') return send(await normalizeSourceAlpha(p,input))
    if (route === '/dive/sheet-recover') return send(await recoverAssemblySheet(p,input))
    if (route === '/dive/sheet-reopen') return send(await reopenAssemblySheet(p,input))
    if (route === '/dive/sheet-key') return send(await keyAssemblySheet(p,input))
    if (route === '/dive/sheet-approve') return send(await approveAssemblySheet(p,input))
    if (route === '/dive/repair-decide') return send(await approveRepair(p,input))
    if (route === '/dive/asset-pack') {res.setHeader('Content-Disposition','attachment; filename="OpenBone-character.zip"');return binary(await exportRigPack(p,input),'application/zip')}
    if (route === '/dive/standalone') {res.setHeader('Content-Disposition','attachment; filename="OpenBone-character.html"');return binary(await standaloneRig(p,input),'text/html; charset=utf-8')}
    if (route === '/dive/decide') {const result=await decideRig(p,input);logEvent(input.accept===true?'rig-approved':'draft-rejected',{outcome:input.accept===true?'ok':'rejected'});return send(result)}
    if (route === '/dive/finish') return send(await finishDecomposition(p,uid.parse(input.job),z.boolean().parse(input.accept)))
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
    logEvent('request-error',{error:e,outcome:'error',reason:isTimeout(e)?'provider-timeout':undefined})
    res.statusCode = 400
    send({
      error:
        isTimeout(e)
          ? 'AI 제공자 응답 시간 초과 · 진단 ID '+trace.id.slice(0,8)
          : e instanceof Problem || e instanceof AssemblyInputError
          ? e.message
          : e instanceof Error && (e.message.startsWith('DDAY ')||e.message.startsWith('MotionPlan · ')) ? e.message
          : e instanceof z.ZodError
            ? '입력값을 확인하세요 · ' + e.issues[0]?.path.join('.')
            : '파일이나 프로젝트를 처리할 수 없습니다. 저장 폴더와 로그를 확인하세요. · 진단 ID '+trace.id.slice(0,8),
      requestId:trace.id,
      ...(e instanceof ForegroundReviewError?{foregroundReview:e.foregroundReview}:e instanceof DivePlanError||e instanceof AnchorOrderError?{code:e.code,candidate:e.candidate}:e instanceof DdayPlanError?{candidate:e.candidate}:{}),
    })
  }
  })
})
server.on('error', (error) => {
  logEvent('server-error',{error,outcome:'error'})
  console.error('포트 사용 중입니다. 기존 창을 확인하거나 PORT를 변경하세요. ' + origin)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  try { list() } catch (error) {
    logEvent('server-error',{error,reason:'storage-unavailable',outcome:'error'})
    console.error(error instanceof Problem ? error.message : '저장 폴더 초기화 실패')
    server.close(); process.exitCode=1; return
  }
  startDiagnosticSession()
  logEvent('server-start',{outcome:'ok'})
  console.log('Wallpaperdive ' + origin + ' · Ctrl+C 종료')
  if (process.argv.includes('--open') && process.platform === 'win32') spawn('explorer.exe', [origin])
})
