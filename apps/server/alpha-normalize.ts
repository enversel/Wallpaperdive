import sharp from 'sharp'
import {z} from 'zod'
import {uid,hash,type Project} from '../../packages/schema.ts'
import {normalizeOpaqueInterior} from '../../packages/alpha-normalize.ts'
import {bytes,check,store,Problem} from './storage.ts'

export async function normalizeSourceAlpha(p:Project,input:unknown){
 const q=z.strictObject({id:uid,revision:z.int().nonnegative(),asset:hash,confirmed:z.literal(true)}).parse(input)
 if(q.id!==p.id||q.revision!==p.revision)throw new Problem('장면이 변경됐습니다. 다시 시도하세요.')
 check(p)
 const a=p.assets.find(x=>x.id===q.asset)
 if(!a||!a.transparent||a.width*a.height>12_000_000)throw new Problem('투명 정지 이미지(최대 1,200만 픽셀)를 선택하세요.')
 const {data,info}=await sharp(bytes(p.id,a.id),{limitInputPixels:12_000_000,failOn:'warning'}).autoOrient().toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
 if(info.channels!==4||info.width!==a.width||info.height!==a.height)throw new Problem('원본 이미지 크기 확인 실패')
 const result=normalizeOpaqueInterior(data,a.width,a.height)
 if(!result.changed)return {changed:0,asset:null}
 const data2=await sharp(result.rgba,{raw:{width:a.width,height:a.height,channels:4}}).png().toBuffer()
 const stored=await store(p.id,data2,'불투명 내부-'+a.name.replace(/\.[^.]+$/,'').slice(0,80)+'.png','불투명 내부 알파 보정')
 check(p)
 return {changed:result.changed,asset:{...stored,category:a.category,derivedFrom:a.id}}
}
