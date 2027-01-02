import {w as workshopText} from './workshop-messages'
import {useEffect,useState} from 'react'

// This measures time waiting for the request, not model token progress.
export function JobElapsed({active}:{active:boolean}){
 const [seconds,setSeconds]=useState(0)
 useEffect(()=>{
  setSeconds(0)
  if(!active)return
  const from=Date.now(),timer=setInterval(()=>setSeconds(Math.floor((Date.now()-from)/1000)),1000)
  return()=>clearInterval(timer)
 },[active])
 if(!active)return null
 return <small aria-hidden="true" data-job-elapsed="true"> · {workshopText("elapsed")} {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</small>
}
