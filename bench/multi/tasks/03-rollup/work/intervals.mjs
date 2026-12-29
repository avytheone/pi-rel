export const clip=(x,y)=>[Math.max(x[0],y[0]),Math.min(x[1],y[1])];
export const sum=xs=>xs.reduce((acc,[a,b])=>acc+Math.max(0,b-a),0);
