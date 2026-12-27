// JSON number grammar permits ASCII digits only. Some language models emit
// other Unicode decimal digits (e.g. 0.১৭). Their numeric values are exact.
// Never modify quoted content, escaped strings, syntax, or missing tokens.
const decimal=/^\p{Decimal_Number}$/u
export function normalizeJsonDigits(input:string):{text:string;count:number}{
 let quoted=false,escaped=false,count=0
 const result:string[]=[]
 for(const char of input){
  if(quoted){
   result.push(char)
   if(escaped)escaped=false
   else if(char==='\\')escaped=true
   else if(char==='"')quoted=false
   continue
  }
  if(char==='"'){quoted=true;result.push(char);continue}
  const cp=char.codePointAt(0)!
  if(cp>127&&decimal.test(char)){
   // Every Unicode Nd run consists of contiguous ten-digit sets starting at 0.
   let start=cp
   while(start>0&&decimal.test(String.fromCodePoint(start-1)))start--
   result.push(String((cp-start)%10));count++
  }else result.push(char)
 }
 return {text:count?result.join(''):input,count}
}
