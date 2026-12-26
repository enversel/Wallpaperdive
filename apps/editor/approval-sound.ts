import {useEffect,useRef,useState} from 'react'

const key='wd-dive-approval-sound-v1'
function enabledInitially(){try{return localStorage.getItem(key)!=='off'}catch{return true}}
/** Small original two-tone UI notification; no assets, network or export audio.
 * A real user gesture unlocks Web Audio under browser autoplay policies. */
function ring(context:AudioContext){
 if(context.state!=='running')return
 const start=context.currentTime+.015,osc=context.createOscillator(),gain=context.createGain()
 osc.type='sine'
 osc.frequency.setValueAtTime(1047,start)
 osc.frequency.setValueAtTime(1568,start+.105)
 gain.gain.setValueAtTime(.0001,start)
 gain.gain.exponentialRampToValueAtTime(.10,start+.012)
 gain.gain.exponentialRampToValueAtTime(.025,start+.09)
 gain.gain.exponentialRampToValueAtTime(.075,start+.115)
 gain.gain.exponentialRampToValueAtTime(.0001,start+.34)
 osc.connect(gain);gain.connect(context.destination)
 osc.onended=()=>{osc.disconnect();gain.disconnect()}
 osc.start(start);osc.stop(start+.35)
}
export function useApprovalSound(gate:string|undefined){
 const [enabled,setEnabled]=useState(enabledInitially),context=useRef<AudioContext|undefined>(undefined),previous=useRef<string|undefined>(undefined)
 useEffect(()=>{
  try{localStorage.setItem(key,enabled?'on':'off')}catch{/* Optional preference. */}
  if(!enabled)return
  const unlock=(event:Event)=>{
   if(!event.isTrusted)return
   try{
    if(!window.AudioContext)return
    if(!context.current||context.current.state==='closed')context.current=new AudioContext()
    if(context.current.state==='suspended')void context.current.resume().catch(()=>{})
   }catch{/* Sound must never interrupt the editor. */}
  }
  document.addEventListener('click',unlock,true);document.addEventListener('keydown',unlock,true)
  return()=>{document.removeEventListener('click',unlock,true);document.removeEventListener('keydown',unlock,true)}
 },[enabled])
 useEffect(()=>{
  const newGate=!!gate&&gate!==previous.current
  previous.current=gate
  if(newGate&&enabled&&context.current)try{ring(context.current)}catch{/* Audio is best effort. */}
 },[gate,enabled])
 useEffect(()=>()=>{if(context.current)void context.current.close().catch(()=>{})},[])
 return {enabled,toggle:()=>setEnabled(v=>!v)}
}
