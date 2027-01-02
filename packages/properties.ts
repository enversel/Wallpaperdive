import {wt,weLocales,type WallpaperTextKey} from './wallpaper-i18n'
import type {Locale} from './i18n'
import type { Project, Effects } from './schema'
import { clockStyles, clockFormats, type ClockStyle, type ClockFormat } from './clock'
import {defaultMedia,mediaStyles,type MediaStyle} from './media-widget'
export const mediaProperties=['wd_media','wd_media_style','wd_media_size','wd_media_x','wd_media_y','wd_media_color','wd_media_hide'] as const
export type PropertyKey = Project['properties'][number]
export type ViewSettings = {scale:number;x:number;y:number;rotation:number;reactions:boolean;motionSpeed:number;sceneScale:number}
export const defaultView = ():ViewSettings => ({scale:100,x:0,y:0,rotation:0,reactions:true,motionSpeed:100,sceneScale:100})
export const recommendedProperties:PropertyKey[] = ['wd_fit','wd_scene_scale','wd_clock','wd_clock_style','wd_clock_color','wd_clock_size','wd_clock_format','wd_clock_x','wd_clock_y','wd_color','wd_weather','wd_amount','wd_speed','wd_subject_scale','wd_subject_x','wd_subject_y','wd_subject_rotation','wd_reactions','wd_motion_speed']
export const hexToRgb=(hex:string)=>hex.slice(1).match(/../g)!.map(n=>parseInt(n,16)/255).join(' ')
export function rgbToHex(value:unknown){if(typeof value!=='string')return undefined;const rgb=value.trim().split(/\s+/).map(Number);return rgb.length===3&&rgb.every(n=>Number.isFinite(n)&&n>=0&&n<=1)?'#'+rgb.map(n=>Math.round(n*255).toString(16).padStart(2,'0')).join(''):undefined}
export function definitions(p: Project,locale:Locale='ko-KR') {
  const f = p.effects,m=f.media??defaultMedia()
  return {
    wd_media:[wt('wd_media',locale),wt('wd_media','en-US'),{type:'bool',value:m.enabled}],
    wd_media_style:[wt('wd_media_style',locale),wt('wd_media_style','en-US'),{type:'combo',value:m.style,options:mediaStyles.map(value=>({value,label:wt(value,locale)}))}],
    wd_media_size:[wt('wd_media_size',locale),wt('wd_media_size','en-US'),{type:'slider',value:Math.round(m.size*100),min:18,max:80,fraction:false}],
    wd_media_x:[wt('wd_media_x',locale),wt('wd_media_x','en-US'),{type:'slider',value:Math.round(m.x*100),min:0,max:100,fraction:false}],
    wd_media_y:[wt('wd_media_y',locale),wt('wd_media_y','en-US'),{type:'slider',value:Math.round(m.y*100),min:0,max:100,fraction:false}],
    wd_media_color:[wt('wd_media_color',locale),wt('wd_media_color','en-US'),{type:'color',value:hexToRgb(m.color)}],
    wd_media_hide:[wt('wd_media_hide',locale),wt('wd_media_hide','en-US'),{type:'bool',value:m.hideWhenStopped}],
    wd_fit:[wt('wd_fit',locale),wt('wd_fit','en-US'),{type:'combo',value:p.fit,options:[{label:wt('cover',locale),value:'cover'},{label:wt('contain',locale),value:'contain'},{label:wt('stretch',locale),value:'stretch'}]}],
    wd_scene_scale:[wt('wd_scene_scale',locale),wt('wd_scene_scale','en-US'),{type:'slider',value:100,min:25,max:200,fraction:false}],
    wd_clock:[wt('wd_clock',locale),wt('wd_clock','en-US'), { type: 'bool', value: f.clock }],
    wd_clock_style:[wt('wd_clock_style',locale),wt('wd_clock_style','en-US'),{type:'combo',value:f.clockStyle??'bold',options:clockStyles.map(value=>({label:wt(value,locale),value}))}],
    wd_clock_color:[wt('wd_clock_color',locale),wt('wd_clock_color','en-US'),{type:'color',value:hexToRgb(f.clockColor??f.tint)}],
    wd_clock_size:[wt('wd_clock_size',locale),wt('wd_clock_size','en-US'),{type:'slider',value:Math.round((f.clockSize??.105)*1000)/10,min:3,max:25,fraction:true,precision:2,step:.1}],
    wd_clock_format:[wt('wd_clock_format',locale),wt('wd_clock_format','en-US'),{type:'combo',value:f.clockFormat??'24h',options:clockFormats.map(value=>({label:wt(value,locale),value}))}],
    wd_clock_x:[wt('wd_clock_x',locale),wt('wd_clock_x','en-US'),{type:'slider',value:Math.round(f.cx*100),min:0,max:100,fraction:false}],
    wd_clock_y:[wt('wd_clock_y',locale),wt('wd_clock_y','en-US'),{type:'slider',value:Math.round(f.cy*100),min:0,max:100,fraction:false}],
    wd_subject_scale:[wt('wd_subject_scale',locale),wt('wd_subject_scale','en-US'),{type:'slider',value:100,min:25,max:200,fraction:false}],
    wd_subject_x:[wt('wd_subject_x',locale),wt('wd_subject_x','en-US'),{type:'slider',value:0,min:-100,max:100,fraction:false}],
    wd_subject_y:[wt('wd_subject_y',locale),wt('wd_subject_y','en-US'),{type:'slider',value:0,min:-100,max:100,fraction:false}],
    wd_subject_rotation:[wt('wd_subject_rotation',locale),wt('wd_subject_rotation','en-US'),{type:'slider',value:0,min:-180,max:180,fraction:false}],
    wd_motion_speed:[wt('wd_motion_speed',locale),wt('wd_motion_speed','en-US'),{type:'slider',value:100,min:25,max:200,fraction:false}],
    wd_reactions:[wt('wd_reactions',locale),wt('wd_reactions','en-US'),{type:'bool',value:true}],
    wd_caption:[wt('wd_caption',locale),wt('wd_caption','en-US'), { type: 'textinput', value: f.caption }],
    wd_color:[wt('wd_color',locale),wt('wd_color','en-US'),
      {
        type: 'color',
        value: f.tint
          .slice(1)
          .match(/../g)!
          .map((n) => parseInt(n, 16) / 255)
          .join(' '),
      },
    ],
    wd_weather:[wt('wd_weather',locale),wt('wd_weather','en-US'),
      {
        type: 'combo',
        value: f.weather,
        options: ['off', 'stars', 'rain', 'snow'].map((value) => ({ label: wt(value as WallpaperTextKey,locale), value })),
      },
    ],
    wd_amount:[wt('wd_amount',locale),wt('wd_amount','en-US'),
      { type: 'slider', value: f.count, min: 1, max: 600, fraction: false },
    ],
    wd_speed:[wt('wd_speed',locale),wt('wd_speed','en-US'),
      { type: 'slider', value: f.speed, min: 0.1, max: 4, fraction: true, precision: 2, step: 0.1 },
    ],
    wd_opacity:[wt('wd_opacity',locale),wt('wd_opacity','en-US'),
      { type: 'slider', value: 100, min: 0, max: 100, fraction: false },
    ],
    wd_folder:[wt('wd_folder',locale),wt('wd_folder','en-US'),
      { type: 'directory', mode: 'ondemand', fileType: 'image', value: '' },
    ],
    wd_background:[wt('wd_background',locale),wt('wd_background','en-US'), { type: 'file', fileType: 'image', value: '' }],
  } as const
}
function propertyCondition(p:Project,key:PropertyKey){
  if(key!=='wd_media'&&mediaProperties.some(k=>k===key)&&p.properties.includes('wd_media'))return {condition:'wd_media.value == true'}
  if((key==='wd_amount'||key==='wd_speed')&&p.properties.includes('wd_weather'))return {condition:"wd_weather.value != 'off'"}
  if(['wd_clock_style','wd_clock_color','wd_clock_size','wd_clock_format'].includes(key)&&p.properties.includes('wd_clock'))return {condition:'wd_clock.value == true'}
  return {}
}
export function propertyGuide(p: Project) {
  const lang: Record<string, Record<string, string>> = Object.fromEntries(Object.keys(weLocales).map(code=>[code,{}]))
  const properties = Object.fromEntries(
    p.properties.map((key, i) => {
      const fields = definitions(p)[key][2], text = 'user_' + key
      for(const [code,locale] of Object.entries(weLocales))lang[code][text]=wt(key,locale)
      return [
        key,
        {
          ...fields,
          ...(fields.type==='combo'?{options:fields.options.map(option=>{
            const token=text+'_'+option.value.replaceAll('-','_')
            for(const [code,locale] of Object.entries(weLocales))lang[code][token]=wt(option.value as WallpaperTextKey,locale)
            return {label:token,value:option.value}
          })}:{}),
          order: i + 100,
          text,
          ...propertyCondition(p,key),
        },
      ]
    }),
  )
  return { properties, localization: lang }
}
export type Values = Record<string, { value: unknown }>
export function merge(
  p: Project,
  props: Values,
  setImage: (url: string) => void,
  setOpacity?: (opacity: number) => void,
  view?: ViewSettings,
) {
  const f: Effects = p.effects
  for (const key of p.properties) {
    const value = props[key]?.value
    if(mediaProperties.some(k=>k===key)&&value!==undefined){
      const m={...f.media??defaultMedia()}
      if(key==='wd_media'&&typeof value==='boolean')m.enabled=value
      if(key==='wd_media_hide'&&typeof value==='boolean')m.hideWhenStopped=value
      if(key==='wd_media_style'&&mediaStyles.includes(value as MediaStyle))m.style=value as MediaStyle
      if(key==='wd_media_color'){const c=rgbToHex(value);if(c)m.color=c}
      if(typeof value==='number'&&Number.isFinite(value)){
        if(key==='wd_media_size')m.size=Math.max(18,Math.min(80,value))/100
        if(key==='wd_media_x')m.x=Math.max(0,Math.min(100,value))/100
        if(key==='wd_media_y')m.y=Math.max(0,Math.min(100,value))/100
      }
      f.media=m
    }
    if (key === 'wd_opacity' && typeof value === 'number' && Number.isFinite(value))
      setOpacity?.(Math.max(0, Math.min(1, value / 100)))
    if(key==='wd_fit'&&(value==='cover'||value==='contain'||value==='stretch'))p.fit=value
    if (key === 'wd_clock' && typeof value === 'boolean') f.clock = value
    if(key==='wd_clock_style'&&clockStyles.includes(value as ClockStyle))f.clockStyle=value as ClockStyle
    if(key==='wd_clock_format'&&clockFormats.includes(value as ClockFormat))f.clockFormat=value as ClockFormat
    if(key==='wd_clock_color'){const color=rgbToHex(value);if(color)f.clockColor=color}
    if(typeof value==='number'&&Number.isFinite(value)){
      if(key==='wd_clock_size')f.clockSize=Math.max(3,Math.min(25,value))/100
      if(key==='wd_clock_x')f.cx=Math.max(0,Math.min(100,value))/100
      if(key==='wd_clock_y')f.cy=Math.max(0,Math.min(100,value))/100
      if(view&&key==='wd_scene_scale')view.sceneScale=Math.max(25,Math.min(200,value))
      if(view&&key==='wd_motion_speed')view.motionSpeed=Math.max(25,Math.min(200,value))
      if(view&&key==='wd_subject_scale')view.scale=Math.max(25,Math.min(200,value))
      if(view&&key==='wd_subject_x')view.x=Math.max(-100,Math.min(100,value))
      if(view&&key==='wd_subject_y')view.y=Math.max(-100,Math.min(100,value))
      if(view&&key==='wd_subject_rotation')view.rotation=Math.max(-180,Math.min(180,value))
    }
    if(view&&key==='wd_reactions'&&typeof value==='boolean')view.reactions=value
    if (key === 'wd_caption' && typeof value === 'string') f.caption = value.slice(0, 80)
    if (key === 'wd_amount' && typeof value === 'number' && Number.isFinite(value))
      f.count = Math.max(1, Math.min(600, Math.round(value)))
    if (key === 'wd_speed' && typeof value === 'number' && Number.isFinite(value))
      f.speed = Math.max(0.1, Math.min(4, value))
    if (
      key === 'wd_weather' &&
      (value === 'off' || value === 'rain' || value === 'snow' || value === 'stars')
    )
      f.weather = value
    if (key === 'wd_color' && typeof value === 'string') {
      const rgb = value.trim().split(/\s+/).map(Number)
      if (rgb.length === 3 && rgb.every((n) => n >= 0 && n <= 1))
        f.tint =
          '#' +
          rgb
            .map((n) =>
              Math.ceil(255 * n)
                .toString(16)
                .padStart(2, '0'),
            )
            .join('')
    }
    if (key === 'wd_background' && typeof value === 'string')
      setImage(/^[a-z]%3a\//i.test(value) ? 'file:///' + value : '')
  }
}

// All controls share these bounded data types. File and folder paths are only
// handled by the native host, never retained by the desktop panel.
export function normalizedValue(p:Project,key:PropertyKey,value:unknown){
  const d=definitions(p)[key][2]
  if(d.type==='bool')return typeof value==='boolean'?value:undefined
  if(d.type==='textinput')return typeof value==='string'?value.slice(0,80):undefined
  if(d.type==='color'){const hex=rgbToHex(value);return hex?hexToRgb(hex):undefined}
  if(d.type==='combo')return typeof value==='string'&&d.options.some(x=>x.value===value)?value:undefined
  if(d.type==='slider'&&typeof value==='number'&&Number.isFinite(value)){
    const n=Math.max(d.min,Math.min(d.max,value))
    return d.fraction?Math.round(n*10)/10:Math.round(n)
  }
  return undefined
}
export function scalarValues(p:Project,raw:unknown):Values{
  const result:Values={}
  if(!raw||typeof raw!=='object')return result
  for(const key of p.properties){
    const d=(raw as Values)[key],v=normalizedValue(p,key,d?.value)
    if(v!==undefined)result[key]={value:v}
  }
  return result
}
