import type { Project, Effects } from './schema'
import { clockStyles, clockFormats, clockStyleLabels, clockFormatLabels, type ClockStyle, type ClockFormat } from './clock'
import {defaultMedia,mediaStyles,mediaStyleLabels,type MediaStyle} from './media-widget'
export const mediaProperties=['wd_media','wd_media_style','wd_media_size','wd_media_x','wd_media_y','wd_media_color','wd_media_hide'] as const
export type PropertyKey = Project['properties'][number]
export type ViewSettings = {scale:number;x:number;y:number;rotation:number;reactions:boolean;motionSpeed:number;sceneScale:number}
export const defaultView = ():ViewSettings => ({scale:100,x:0,y:0,rotation:0,reactions:true,motionSpeed:100,sceneScale:100})
export const recommendedProperties:PropertyKey[] = ['wd_fit','wd_scene_scale','wd_clock','wd_clock_style','wd_clock_color','wd_clock_size','wd_clock_format','wd_clock_x','wd_clock_y','wd_color','wd_weather','wd_amount','wd_speed','wd_subject_scale','wd_subject_x','wd_subject_y','wd_subject_rotation','wd_reactions','wd_motion_speed']
export const hexToRgb=(hex:string)=>hex.slice(1).match(/../g)!.map(n=>parseInt(n,16)/255).join(' ')
export function rgbToHex(value:unknown){if(typeof value!=='string')return undefined;const rgb=value.trim().split(/\s+/).map(Number);return rgb.length===3&&rgb.every(n=>Number.isFinite(n)&&n>=0&&n<=1)?'#'+rgb.map(n=>Math.round(n*255).toString(16).padStart(2,'0')).join(''):undefined}
export function definitions(p: Project) {
  const f = p.effects,m=f.media??defaultMedia()
  return {
    wd_media:['미디어 위젯 표시','Show media widget',{type:'bool',value:m.enabled}],
    wd_media_style:['미디어 위젯 디자인','Media widget style',{type:'combo',value:m.style,options:mediaStyles.map(value=>({value,label:mediaStyleLabels[value]}))}],
    wd_media_size:['미디어 위젯 크기 (%)','Media widget size (%)',{type:'slider',value:Math.round(m.size*100),min:18,max:80,fraction:false}],
    wd_media_x:['미디어 위젯 가로 위치 (%)','Media widget X (%)',{type:'slider',value:Math.round(m.x*100),min:0,max:100,fraction:false}],
    wd_media_y:['미디어 위젯 세로 위치 (%)','Media widget Y (%)',{type:'slider',value:Math.round(m.y*100),min:0,max:100,fraction:false}],
    wd_media_color:['미디어 위젯 강조색','Media widget accent',{type:'color',value:hexToRgb(m.color)}],
    wd_media_hide:['미재생 시 미디어 위젯 숨기기','Hide media widget when stopped',{type:'bool',value:m.hideWhenStopped}],
    wd_fit: ['화면 채우는 방식','Screen fit',{type:'combo',value:p.fit,options:[{label:'채우기 (잘림 가능)',value:'cover'},{label:'전체 보이기 (비율 유지)',value:'contain'},{label:'늘리기 (비율 변경)',value:'stretch'}]}],
    wd_scene_scale: ['크기 비율 (%)','Scene scale (%)',{type:'slider',value:100,min:25,max:200,fraction:false}],
    wd_clock: ['시계 표시', 'Show clock', { type: 'bool', value: f.clock }],
    wd_clock_style: ['시계 디자인','Clock style',{type:'combo',value:f.clockStyle??'bold',options:clockStyles.map(value=>({label:clockStyleLabels[value],value}))}],
    wd_clock_color: ['시계 색상','Clock color',{type:'color',value:hexToRgb(f.clockColor??f.tint)}],
    wd_clock_size: ['시계 크기','Clock size',{type:'slider',value:Math.round((f.clockSize??.105)*1000)/10,min:3,max:25,fraction:true,precision:2,step:.1}],
    wd_clock_format: ['시계 시간 형식','Clock format',{type:'combo',value:f.clockFormat??'24h',options:clockFormats.map(value=>({label:clockFormatLabels[value],value}))}],
    wd_clock_x: ['시계·문구 가로 위치','Clock / caption X',{type:'slider',value:Math.round(f.cx*100),min:0,max:100,fraction:false}],
    wd_clock_y: ['시계·문구 세로 위치','Clock / caption Y',{type:'slider',value:Math.round(f.cy*100),min:0,max:100,fraction:false}],
    wd_subject_scale: ['주 대상 크기 (%)','Subject scale (%)',{type:'slider',value:100,min:25,max:200,fraction:false}],
    wd_subject_x: ['주 대상 가로 이동 (%)','Subject horizontal offset (%)',{type:'slider',value:0,min:-100,max:100,fraction:false}],
    wd_subject_y: ['주 대상 세로 이동 (%)','Subject vertical offset (%)',{type:'slider',value:0,min:-100,max:100,fraction:false}],
    wd_subject_rotation: ['주 대상 회전 (°)','Subject rotation (°)',{type:'slider',value:0,min:-180,max:180,fraction:false}],
    wd_motion_speed: ['캐릭터·레이어 애니메이션 속도 (%)','Character / layer animation speed (%)',{type:'slider',value:100,min:25,max:200,fraction:false}],
    wd_reactions: ['클릭·호버 반응','Click / hover reactions',{type:'bool',value:true}],
    wd_caption: ['문구', 'Caption', { type: 'textinput', value: f.caption }],
    wd_color: [
      '효과 색상',
      'Effect color',
      {
        type: 'color',
        value: f.tint
          .slice(1)
          .match(/../g)!
          .map((n) => parseInt(n, 16) / 255)
          .join(' '),
      },
    ],
    wd_weather: [
      '파티클',
      'Particles',
      {
        type: 'combo',
        value: f.weather,
        options: ['off', 'stars', 'rain', 'snow'].map((value) => ({ label: value, value })),
      },
    ],
    wd_amount: [
      '파티클 개수',
      'Particle count',
      { type: 'slider', value: f.count, min: 1, max: 600, fraction: false },
    ],
    wd_speed: [
      '파티클 속도',
      'Particle speed',
      { type: 'slider', value: f.speed, min: 0.1, max: 4, fraction: true, precision: 2, step: 0.1 },
    ],
    wd_opacity: [
      '맨 앞 레이어 불투명도',
      'Front layer opacity',
      { type: 'slider', value: 100, min: 0, max: 100, fraction: false },
    ],
    wd_folder: [
      '배경 폴더',
      'Background directory',
      { type: 'directory', mode: 'ondemand', fileType: 'image', value: '' },
    ],
    wd_background: ['배경 이미지', 'Background image', { type: 'file', fileType: 'image', value: '' }],
  } as const
}
function propertyCondition(p:Project,key:PropertyKey){
  if(key!=='wd_media'&&mediaProperties.some(k=>k===key)&&p.properties.includes('wd_media'))return {condition:'wd_media.value == true'}
  if((key==='wd_amount'||key==='wd_speed')&&p.properties.includes('wd_weather'))return {condition:"wd_weather.value != 'off'"}
  if(['wd_clock_style','wd_clock_color','wd_clock_size','wd_clock_format'].includes(key)&&p.properties.includes('wd_clock'))return {condition:'wd_clock.value == true'}
  return {}
}
const englishOptions:Record<string,string>={cover:'Fill (may crop)',contain:'Fit (keep aspect ratio)',stretch:'Stretch (change aspect ratio)',bold:'Bold digital',thin:'Thin digital',serif:'Classic serif',rounded:'Rounded',mono:'Monospaced',segmented:'7-segment LED',outline:'Outline',neon:'Neon',analog:'Minimal analog',roman:'Roman analog','24h':'24-hour','12h':'12-hour AM/PM','24h-seconds':'24-hour with seconds','12h-seconds':'12-hour with seconds',glass:'Frosted glass',minimal:'Minimal',vinyl:'Vinyl record',album:'Album card',off:'Off',stars:'Stars',rain:'Rain',snow:'Snow'}
const koreanWeather:Record<string,string>={off:'없음',stars:'별',rain:'비',snow:'눈'}
export function propertyGuide(p: Project) {
  const lang: Record<string, Record<string, string>> = { 'ko-kr': {}, 'en-us': {} }
  const properties = Object.fromEntries(
    p.properties.map((key, i) => {
      const [ko, en, fields] = definitions(p)[key],
        text = 'user_' + key
      lang['ko-kr'][text] = ko
      lang['en-us'][text] = en
      return [
        key,
        {
          ...fields,
          ...(fields.type==='combo'?{options:fields.options.map(option=>{
            const token=text+'_'+option.value.replaceAll('-','_')
            lang['en-us'][token]=englishOptions[option.value]??option.label
            lang['ko-kr'][token]=koreanWeather[option.value]??option.label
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
