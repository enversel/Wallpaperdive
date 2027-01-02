import {ui} from './coreMessages'
import {Component,type ReactNode} from 'react'
import {post} from './studio'
type Props={scope:'studio'|'dive-workshop';onClose?:()=>void;children:ReactNode}
type State={failed:boolean;diagnostic?:string}
export class EditorErrorBoundary extends Component<Props,State>{
 state:State={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 componentDidCatch(error:unknown){
  const allowed=['Error','TypeError','RangeError','SyntaxError','AbortError','ReferenceError']
  const name=error instanceof Error&&allowed.includes(error.name)?error.name:'Error'
  // Never include message, stack, source paths, URL, project data or prompts.
  void post('diagnostic/client-error',{scope:this.props.scope,name})
   .then(r=>r.ok?r.json():null).then(v=>{if(v?.diagnostic)this.setState({diagnostic:v.diagnostic})}).catch(()=>{})
 }
 render(){
  if(!this.state.failed)return this.props.children
  const msg=<><p role="alert">{ui("편집 화면 오류가 발생했습니다. 저장된 프로젝트는 유지됩니다.")}{this.state.diagnostic?' · 진단 ID '+this.state.diagnostic:''}</p>
   <p>{ui("복원 시트 초안은 새로 열어 복구할 수 있습니다. 저장하지 않은 작업은 확인이 필요합니다.")}</p>
   {this.props.onClose?<button onClick={this.props.onClose}>{ui("Dive 닫고 다시 열기")}</button>:<button onClick={()=>location.reload()}>{ui("저장된 프로젝트 다시 열기")}</button>}</>
  return this.props.scope==='dive-workshop'?<div className="shade" role="dialog" aria-label={ui("Dive 제작 작업실")}><div className="workshop dive-workshop"><h3>{ui("Dive 화면 오류")}</h3>{msg}</div></div>:<section style={{padding:24}}>{msg}</section>
 }
}
