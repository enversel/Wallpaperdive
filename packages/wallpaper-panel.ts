// Original, lightweight DOM controls. No independent frame loop, remote assets
// or desktop APIs; input events feed the same settings adapter as WE.
import {definitions,hexToRgb,rgbToHex,normalizedValue,type PropertyKey,type Values} from './properties'
import {wt,type WallpaperTextKey} from './wallpaper-i18n'
import type {Locale} from './i18n'
import type {Project} from './schema'

export function createWallpaperPanel(p:Project,apply:(values:Values)=>void,reset:()=>void,locale:Locale='ko-KR'){
  const defs=definitions(p,locale)
  const labels:((locale:Locale)=>void)[]=[]
  function localized(el:HTMLElement,key:WallpaperTextKey,attribute?:string,prefix=''){
    const update=(value:Locale)=>{const label=prefix+wt(key,value);if(attribute)el.setAttribute(attribute,label);else el.textContent=label}
    labels.push(update);update(locale)
  }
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
  toggle.id='wd-settings-toggle';toggle.type='button';toggle.textContent='⚙';localized(toggle,'settings','title');localized(toggle,'settings','aria-label');toggle.setAttribute('aria-expanded','false')
  const panel=document.createElement('section')
  panel.id='wd-settings-panel';panel.hidden=true;localized(panel,'panel','aria-label')
  toggle.setAttribute('aria-controls',panel.id)
  function open(value:boolean){panel.hidden=!value;toggle.setAttribute('aria-expanded',String(value));if(value)syncScroll()}
  toggle.addEventListener('click',()=>open(Boolean(panel.hidden)))
  root.addEventListener('keydown',e=>{if(e.key==='Escape'){open(false);toggle.focus()}})
  const title=document.createElement('h2');localized(title,'settings');panel.append(title)
  // The desktop host supplies left clicks, but neither wheel nor keyboard
  // input. Keep paging and closing reachable outside the scroll area.
  const body=document.createElement('div');body.id='wd-settings-body';panel.append(body)
  const nav=document.createElement('div');nav.id='wd-settings-nav'
  const up=document.createElement('button'),down=document.createElement('button')
  up.type=down.type='button';localized(up,'up',undefined,'▲ ');localized(down,'down',undefined,'▼ ')
  localized(up,'up','aria-label');localized(down,'down','aria-label')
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
  const groups:[WallpaperTextKey,PropertyKey[]][]=[
    ['fitGroup',['wd_fit','wd_scene_scale']],
    ['characterGroup',['wd_subject_scale','wd_subject_x','wd_subject_y','wd_subject_rotation','wd_opacity','wd_motion_speed','wd_reactions']],
    ['clockGroup',['wd_clock','wd_clock_style','wd_clock_color','wd_clock_size','wd_clock_format','wd_clock_x','wd_clock_y','wd_caption']],
    ['mediaGroup',['wd_media','wd_media_style','wd_media_size','wd_media_x','wd_media_y','wd_media_color','wd_media_hide']],
    ['effectsGroup',['wd_weather','wd_color','wd_amount','wd_speed']],
  ]
  for(const [name,keys] of groups){
    if(!keys.some(k=>p.properties.includes(k)&&k!=='wd_caption'))continue
    const heading=document.createElement('h3');localized(heading,name);body.append(heading)
    for(const key of keys){
      if(!p.properties.includes(key))continue
      const [,,d]=defs[key]
      if(d.type==='file'||d.type==='directory'||d.type==='textinput')continue
      const label=document.createElement('label'),span=document.createElement('span')
      localized(span,key);label.append(span)
      let input:HTMLInputElement|HTMLSelectElement
      let output:HTMLOutputElement|undefined
      if(d.type==='combo'){
        input=document.createElement('select')
        for(const option of d.options){const item=document.createElement('option');item.value=option.value;localized(item,option.value as WallpaperTextKey);input.append(item)}
      }else{
        input=document.createElement('input')
        if(d.type==='bool')input.type='checkbox'
        if(d.type==='color')input.type='color'
        if(d.type==='slider'){
          input.type='range';input.min=String(d.min);input.max=String(d.max);input.step=d.fraction?'0.1':'1'
          output=document.createElement('output')
        }
      }
      input.id='wd-panel-'+key;localized(input,key,'aria-label');label.append(input)
      if(output)label.append(output)
      controls.set(key,{input,output})
      input.addEventListener('input',()=>{
        const value=d.type==='bool'?(input as HTMLInputElement).checked:d.type==='slider'?Number(input.value):d.type==='color'?hexToRgb(input.value):input.value
        const valid=normalizedValue(p,key,value);if(valid!==undefined)apply({[key]:{value:valid}})
      })
      body.append(label)
    }
  }
  const note=document.createElement('p');localized(note,'note');body.append(note)
  const restore=document.createElement('button');restore.type='button';localized(restore,'reset');restore.addEventListener('click',reset)
  const close=document.createElement('button');close.type='button';localized(close,'close');close.addEventListener('click',()=>open(false))
  const footer=document.createElement('div');footer.id='wd-settings-footer';footer.append(restore,close)
  panel.append(nav,footer);root.append(toggle,panel);document.body.append(root)
  const sync=(values:Values)=>{
    for(const [key,{input,output}] of controls){
      const d=defs[key][2],value=values[key]?.value??d.value
      if(d.type==='bool')(input as HTMLInputElement).checked=!!value
      else input.value=d.type==='color'?rgbToHex(value)??'#ffffff':String(value)
      if(output)output.value=String(value)
    }
  }
  return Object.assign(sync,{setLocale(value:Locale){locale=value;for(const update of labels)update(value);if(!panel.hidden)syncScroll()}})
}
