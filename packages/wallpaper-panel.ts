// Original, lightweight DOM controls. No independent frame loop, remote assets
// or desktop APIs; input events feed the same settings adapter as WE.
import {definitions,hexToRgb,rgbToHex,normalizedValue,type PropertyKey,type Values} from './properties'
import type {Project} from './schema'

export function createWallpaperPanel(p:Project,apply:(values:Values)=>void,reset:()=>void){
  const defs=definitions(p)
  const root=document.createElement('aside')
  root.id='wd-settings'
  const css=document.createElement('style')
  css.textContent=`
#wd-settings{position:fixed;top:12px;right:12px;z-index:10000;color:#e9f4fa;font:14px system-ui,sans-serif;max-width:calc(100vw - 24px);pointer-events:none}
#wd-settings button,#wd-settings input,#wd-settings select{font:inherit}
#wd-settings button{cursor:pointer;color:#e9f4fa;border:1px solid #51606d;background:#182631;border-radius:7px;padding:8px 12px}
#wd-settings-toggle{float:right;pointer-events:auto;opacity:.68}
#wd-settings-toggle:hover,#wd-settings-toggle:focus-visible{opacity:1}
#wd-settings-panel[hidden]{display:none}
#wd-settings-panel{pointer-events:auto;clear:both;margin-top:6px;width:min(340px,calc(100vw - 24px));max-height:calc(100vh - 74px);display:flex;flex-direction:column;gap:6px;overflow:hidden;box-sizing:border-box;color:#e9f4fa;background:rgba(14,25,35,.96);border:1px solid #455867;border-radius:12px;padding:12px;box-shadow:0 8px 28px #0007}
#wd-settings-panel h2{font-size:17px;margin:0;flex-shrink:0}
#wd-settings-body{min-height:0;overflow-y:auto;overscroll-behavior:contain;padding-right:5px}
#wd-settings-nav,#wd-settings-footer{display:flex;gap:6px;flex-shrink:0}
#wd-settings-nav button,#wd-settings-footer button{flex:1;padding:5px 8px}
#wd-settings button:disabled{opacity:.35;cursor:default}
#wd-settings-panel h3{font-size:12px;color:#82dbc9;margin:16px 0 6px}
#wd-settings-panel label{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:5px 0}
#wd-settings-panel input[type=range]{width:108px;accent-color:#55dac4}
#wd-settings-panel input[type=checkbox]{accent-color:#55dac4}
#wd-settings-panel output{min-width:32px;text-align:right;font-variant-numeric:tabular-nums}
#wd-settings-panel select{min-width:0;max-width:145px;color:#e9f4fa;background:#263845;border:1px solid #51606d;border-radius:5px;padding:5px}
#wd-settings-panel p{font-size:11px;line-height:1.5;color:#aabac6}
`
  document.head.append(css)
  const toggle=document.createElement('button')
  toggle.id='wd-settings-toggle';toggle.type='button';toggle.textContent='⚙';toggle.title='배경화면 설정 / Wallpaper settings';toggle.setAttribute('aria-label','배경화면 설정');toggle.setAttribute('aria-expanded','false')
  const panel=document.createElement('section')
  panel.id='wd-settings-panel';panel.hidden=true;panel.setAttribute('aria-label','배경화면 사용자 설정')
  toggle.setAttribute('aria-controls',panel.id)
  function open(value:boolean){panel.hidden=!value;toggle.setAttribute('aria-expanded',String(value));if(value)syncScroll()}
  toggle.addEventListener('click',()=>open(Boolean(panel.hidden)))
  root.addEventListener('keydown',e=>{if(e.key==='Escape'){open(false);toggle.focus()}})
  const title=document.createElement('h2');title.textContent='배경화면 설정';panel.append(title)
  // The desktop host supplies left clicks, but neither wheel nor keyboard
  // input. Keep paging and closing reachable outside the scroll area.
  const body=document.createElement('div');body.id='wd-settings-body';panel.append(body)
  const nav=document.createElement('div');nav.id='wd-settings-nav'
  const up=document.createElement('button'),down=document.createElement('button')
  up.type=down.type='button';up.textContent='▲ 위로';down.textContent='▼ 아래로'
  up.setAttribute('aria-label','설정 위로 이동');down.setAttribute('aria-label','설정 아래로 이동')
  function syncScroll(){
    up.disabled=body.scrollTop<=1
    down.disabled=body.scrollTop+body.clientHeight>=body.scrollHeight-1
  }
  function scrollPage(direction:number){
    body.scrollTop+=direction*Math.max(40,body.clientHeight-32)
    syncScroll()
  }
  up.addEventListener('click',()=>scrollPage(-1));down.addEventListener('click',()=>scrollPage(1))
  body.addEventListener('scroll',syncScroll)
  window.addEventListener('resize',()=>{if(!panel.hidden)syncScroll()})
  nav.append(up,down)
  const controls=new Map<PropertyKey,{input:HTMLInputElement|HTMLSelectElement;output?:HTMLOutputElement}>()
  const groups:[string,PropertyKey[]][]=[
    ['화면 맞춤',['wd_fit','wd_scene_scale']],
    ['캐릭터·레이어',['wd_subject_scale','wd_subject_x','wd_subject_y','wd_subject_rotation','wd_opacity','wd_motion_speed','wd_reactions']],
    ['시계·문구',['wd_clock','wd_clock_style','wd_clock_color','wd_clock_size','wd_clock_format','wd_clock_x','wd_clock_y','wd_caption']],
    ['미디어 위젯',['wd_media','wd_media_style','wd_media_size','wd_media_x','wd_media_y','wd_media_color','wd_media_hide']],
    ['화면 효과',['wd_weather','wd_color','wd_amount','wd_speed']],
  ]
  for(const [name,keys] of groups){
    if(!keys.some(k=>p.properties.includes(k)&&k!=='wd_caption'))continue
    const heading=document.createElement('h3');heading.textContent=name;body.append(heading)
    for(const key of keys){
      if(!p.properties.includes(key))continue
      const [ko,,d]=defs[key]
      if(d.type==='file'||d.type==='directory'||d.type==='textinput')continue
      const label=document.createElement('label'),span=document.createElement('span')
      span.textContent=ko;label.append(span)
      let input:HTMLInputElement|HTMLSelectElement
      let output:HTMLOutputElement|undefined
      if(d.type==='combo'){
        input=document.createElement('select')
        for(const option of d.options){const item=document.createElement('option');item.value=option.value;item.textContent=option.label;input.append(item)}
      }else{
        input=document.createElement('input')
        if(d.type==='bool')input.type='checkbox'
        if(d.type==='color')input.type='color'
        if(d.type==='slider'){
          input.type='range';input.min=String(d.min);input.max=String(d.max);input.step=d.fraction?'0.1':'1'
          output=document.createElement('output')
        }
      }
      input.id='wd-panel-'+key;input.setAttribute('aria-label',ko);label.append(input)
      if(output)label.append(output)
      controls.set(key,{input,output})
      input.addEventListener('input',()=>{
        const value=d.type==='bool'?(input as HTMLInputElement).checked:d.type==='slider'?Number(input.value):d.type==='color'?hexToRgb(input.value):input.value
        const valid=normalizedValue(p,key,value);if(valid!==undefined)apply({[key]:{value:valid}})
      })
      body.append(label)
    }
  }
  const note=document.createElement('p');note.textContent='크기 비율: 화면 중앙 기준 전체 레이어를 확대·축소합니다. 시계·파티클의 화면 위치는 유지됩니다. 주 대상: 가장 앞쪽 리깅 캐릭터 (없으면 맨 앞 일반 레이어). Wallpaper Engine 앱의 설정 변경이 우선합니다. 문구 입력·파일·폴더 선택은 앱에서만 지원합니다.';body.append(note)
  const restore=document.createElement('button');restore.type='button';restore.textContent='설정 초기화';restore.addEventListener('click',reset)
  const close=document.createElement('button');close.type='button';close.textContent='닫기';close.addEventListener('click',()=>open(false))
  const footer=document.createElement('div');footer.id='wd-settings-footer';footer.append(restore,close)
  panel.append(nav,footer);root.append(toggle,panel);document.body.append(root)
  return (values:Values)=>{
    for(const [key,{input,output}] of controls){
      const d=defs[key][2],value=values[key]?.value??d.value
      if(d.type==='bool')(input as HTMLInputElement).checked=!!value
      else input.value=d.type==='color'?rgbToHex(value)??'#ffffff':String(value)
      if(output)output.value=String(value)
    }
  }
}
