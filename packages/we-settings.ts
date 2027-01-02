import {propertyGuide} from './properties'
import type {Project} from './schema'

function dict(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('올바른 Wallpaper Engine 프로젝트 JSON이 아닙니다.')
  return v as Record<string,unknown>
}
/** A patch to an app-created project, never manufacture publishing metadata.
 * Preserve unselected options, translations, publishing identity, editor fields.
 * The caller returns a separate download and never writes the source file. */
export function patchWeProject(source:unknown,p:Project):Record<string,unknown>{
  const project=dict(source)
  if((project.type!==undefined&&project.type!=='web')||project.file!=='index.html')throw Error('Wallpaper Engine에서 가져온 index.html 웹 배경화면의 project.json을 선택하세요.')
  const general=dict(project.general), old=dict(general.properties)
  if(!Object.hasOwn(old,'schemecolor'))throw Error('Wallpaper Engine이 생성한 구성표 색 항목이 없습니다.')
  const guide=propertyGuide(p)
  const props={...old}
  let order=Math.max(99,...Object.values(old).map(v=>typeof v==='object'&&v!==null&&'order' in v&&typeof v.order==='number'&&Number.isFinite(v.order)?v.order:0))
  for(const [key,definition] of Object.entries(guide.properties)){
    if(Object.hasOwn(old,key)){
      const previous=dict(old[key])
      if(previous.type!==definition.type)throw Error('기존 속성 유형 충돌: '+key+' · 기존 속성을 보존했습니다.')
      // Existing published property definitions and values remain intact.
      continue
    }
    props[key]={...definition,order:++order}
  }
  const localization=general.localization===undefined?{}:{...dict(general.localization)}
  for(const [lang,translations] of Object.entries(guide.localization)){
    localization[lang]={...translations,...(localization[lang]===undefined?{}:dict(localization[lang]))}
  }
  return {...project,general:{...general,properties:props,localization}}
}
