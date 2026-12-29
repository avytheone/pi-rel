export const clip=(x,y)=>[Math.max(x[0],y[0]),Math.min(x[1],y[1])];
export function union(xs){
 const out=[];
 for(const [a,b] of xs.filter(([a,b])=>a<b).sort((a,b)=>a[0]-b[0])){
  const last=out.at(-1);
  if(last&&a<=last[1]) last[1]=Math.max(last[1],b);
  else out.push([a,b]);
 }
 return out;
}
export const sum=xs=>xs.reduce((acc,[a,b])=>acc+Math.max(0,b-a),0);
