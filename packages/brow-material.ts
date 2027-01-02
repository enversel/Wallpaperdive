// The imported role may be wrong for "속눈썹"; never offer lash redraw here.
export function isPsdBrow(part:{role:string;name:string}){
 return part.role==='brow'&&!/eyelash|(?:^|[_ -])lash(?:es)?(?:$|[_ -])|속눈썹|まつげ|睫毛/i.test(part.name)
}
