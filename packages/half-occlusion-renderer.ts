import {CanvasRenderer,type CanvasRenderOptions,type ImageResolver} from '@openbone/render-canvas'
import type {Skeleton,DrawItem} from '@openbone/runtime'
import {applyHalfOcclusionRegion,halfOcclusionRegions,intersectRect,type HalfOcclusionRule,type HalfRaster,type HalfRect} from './half-occlusion'

type ScratchFactory=()=>CanvasRenderingContext2D
export function rigHalfOcclusion(doc:unknown):readonly HalfOcclusionRule[]{
 return ((doc as {wdHalfOcclusion?:HalfOcclusionRule[]})?.wdHalfOcclusion??[])
}
const boundsOf=(items:DrawItem[],view:{x:number;y:number;zoom:number},originX:number,originY:number):HalfRect=>{
 let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity
 for(const item of items)for(let i=0;i<item.vertices.length;i+=2){
  const x=view.x+(item.vertices[i]+originX)*view.zoom,y=view.y+(originY-item.vertices[i+1])*view.zoom
  l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
 }
 if(!Number.isFinite(l))return{x:0,y:0,width:0,height:0}
 const x=Math.floor(l)-1,y=Math.floor(t)-1
 return {x,y,width:Math.ceil(r)+1-x,height:Math.ceil(b)+1-y}
}
function tilesOf(region:HalfRect,size=256):HalfRect[]{
 // Keep scratch memory bounded regardless of source canvas size.
 const out:HalfRect[]=[]
 for(let y=region.y;y<region.y+region.height;y+=size)for(let x=region.x;x<region.x+region.width;x+=size)
  out.push({x,y,width:Math.min(size,region.x+region.width-x),height:Math.min(size,region.y+region.height-y)})
 return out
}
/** Render a standard native frame, then patch only raster intersections where
 * a user-defined half-occlusion applies. Scratch uses the same native runtime
 * draw items, including weighted meshes, alpha holes, clip polygons, current
 * slot variants/switches, and deformed positions. No original textures or
 * native skeleton are modified. Ordinary rigs never allocate scratch canvases.
 */
export class HalfOcclusionCanvasRenderer{
 private renderer:CanvasRenderer
 private scratch?:CanvasRenderingContext2D
 private scratchRenderer?:CanvasRenderer
 constructor(private ctx:CanvasRenderingContext2D,private resolve:ImageResolver,private makeScratch:ScratchFactory){this.renderer=new CanvasRenderer(ctx,resolve)}
 render(sk:Skeleton,opts:CanvasRenderOptions={}){
  this.renderer.render(sk,opts)
  const rules=rigHalfOcclusion(sk.doc)
  if(!rules.length)return
  const items=sk.drawList(),view=opts.view??{x:0,y:0,zoom:1}
  const byId=new Map<string,DrawItem[]>()
  for(const item of items){if(!item.image)continue;const id=item.slot.data.id;const group=byId.get(id);if(group)group.push(item);else byId.set(id,[item])}
  const groups=[...byId].map(([id,drawItems])=>({id,drawItems,box:boundsOf(drawItems,view,sk.doc.originX,sk.doc.originY),halfOccludedBy:rules.find(r=>r.target===id)?.sources}))
  const areas=halfOcclusionRegions(groups,this.ctx.canvas.width,this.ctx.canvas.height)
  if(!areas.length)return
  if(!this.scratch){this.scratch=this.makeScratch();this.scratchRenderer=new CanvasRenderer(this.scratch,this.resolve)}
  const scratch=this.scratch,renderer=this.scratchRenderer!
  const facade=Object.create(sk) as Skeleton
  for(const area of areas)for(const tile of tilesOf(area)){
   if(scratch.canvas.width!==tile.width)scratch.canvas.width=tile.width
   if(scratch.canvas.height!==tile.height)scratch.canvas.height=tile.height
   const nearby=groups.filter(g=>intersectRect(tile,g.box)),rasters:HalfRaster[]=[]
   for(const group of nearby){
    // Draw items already contain their native clip and pose. Rendering only
    // one slot at the same zoom preserves exact affine map / mesh deformation.
    facade.drawList=()=>group.drawItems
    renderer.render(facade,{background:null,view:{x:view.x-tile.x,y:view.y-tile.y,zoom:view.zoom}})
    const rgba=scratch.getImageData(0,0,tile.width,tile.height).data
    rasters.push({id:group.id,box:tile,rgba,blend:group.drawItems[0].blend,halfOccludedBy:group.halfOccludedBy})
   }
   const image=this.ctx.getImageData(tile.x,tile.y,tile.width,tile.height)
   if(applyHalfOcclusionRegion(tile,rasters,image.data))this.ctx.putImageData(image,tile.x,tile.y)
  }
 }
 dispose(){if(this.scratch){this.scratch.canvas.width=1;this.scratch.canvas.height=1}this.scratch=undefined;this.scratchRenderer=undefined}
}
