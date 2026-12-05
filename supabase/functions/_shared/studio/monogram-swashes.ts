import type { Cmd, Box } from './geometry.ts';

type Point = [number, number];
type Segment = [Point, Point];
type Terminal = { x: number; y: number; slope: number; thickness: number };

// Sample the actual glyph outline, preserving closed contours and winding.
function segments(cmds: Cmd[]): Segment[] {
  const result: Segment[] = [];
  let p: Point = [0,0], start: Point = p;
  const line = (q: Point) => { result.push([p,q]); p=q; };
  for (const c of cmds) {
    if(c[0]==='M') { p=start=[c[1],c[2]]; }
    else if(c[0]==='L') line([c[1],c[2]]);
    else if(c[0]==='Z') line(start);
    else {
      const [x,y]=p;
      for(let j=1;j<=48;j++){
        const t=j/48,u=1-t;
        line([u*u*u*x+3*u*u*t*c[1]+3*u*t*t*c[3]+t*t*t*c[5],
          u*u*u*y+3*u*u*t*c[2]+3*u*t*t*c[4]+t*t*t*c[6]]);
      }
    }
  }
  return result;
}

// Vertical cross-section of filled ink using nonzero winding, not a guessed
// point on the bounding box. The two sides of a thin stroke give its center.
function inkAt(lines: Segment[], x: number): {y:number; thickness:number}[] {
  const hits: {y:number; sign:number}[]=[];
  for(const [a,b] of lines){
    if((a[0]<=x&&x<b[0])||(b[0]<=x&&x<a[0])){
      hits.push({y:a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]),sign:b[0]>a[0]?1:-1});
    }
  }
  hits.sort((a,b)=>a.y-b.y);
  let winding=0, top=0;
  const out:{y:number;thickness:number}[]=[];
  for(const hit of hits){
    const old=winding; winding+=hit.sign;
    if(old===0&&winding!==0)top=hit.y;
    if(old!==0&&winding===0&&hit.y>top)out.push({y:(top+hit.y)/2,thickness:hit.y-top});
  }
  return out;
}

// Each terminal letter has its own normalized guide outline. The guide
// determines the baseline neighborhood and the search extent; final location,
// thickness and slope are measured on the shaped surname (kerning included).
export function terminalGuide(cmds:Cmd[], box:Box, side:1|-1):number {
  const lines=segments(cmds);
  const span=box.r-box.l;
  if(span<=0)return 0;
  let best:{score:number;y:number}|undefined;
  for(let i=1;i<=28;i++){
    const x=(side===1?box.l:box.r)+side*span*i/80;
    for(const ink of inkAt(lines,x)){
      const score=i/80+Math.abs(ink.y)/Math.max(1e-6,box.b-box.t)*.65+ink.thickness/Math.max(1e-6,box.b-box.t)*.45;
      if(!best||score<best.score)best={score,y:ink.y};
    }
  }
  return best?.y??0;
}

function terminal(lines:Segment[], box:Box, baseline:number, em:number, side:1|-1, guideY:number, extent:number):Terminal|null {
  const start=side===1?box.l:box.r;
  const step=Math.max(em*.009,(box.r-box.l)/300);
  const limit=Math.min(extent,(box.r-box.l)*.48);
  const target=baseline+guideY*em;
  let best:{score:number;terminal:Terminal}|null=null;
  for(let i=1;i*step<limit;i++){
    const x=start+side*i*step;
    for(const a of inkAt(lines,x)){
      if(a.thickness<em*.004||a.thickness>em*.15||Math.abs(a.y-target)>em*.24)continue;
      const inner=inkAt(lines,x+side*step*2)
        .filter(b=>Math.abs(b.y-a.y)<em*.07&&b.thickness<em*.18)
        .sort((b,c)=>Math.abs(b.y-a.y)-Math.abs(c.y-a.y))[0];
      if(!inner)continue;
      const slope=(inner.y-a.y)/(side*step*2);
      if(Math.abs(slope)>2.2)continue;
      const score=i*step/em*.9+Math.abs(a.y-target)/em*1.3+a.thickness/em*.65+Math.abs(slope)*.035;
      if(!best||score<best.score)best={score,terminal:{x,y:a.y,slope,thickness:a.thickness}};
    }
  }
  return best?.terminal??null;
}

// Cubic centerline has the measured terminal tangent. Offset by a varying
// normal to form a single filled ribbon, tapered at the outside edge.
function ribbon(t:Terminal, edge:number, em:number):Cmd[] {
  const direction=edge<t.x?-1:1;
  const span=Math.abs(edge-t.x);
  if(span<em*.015)return [];
  const overlap=Math.min(em*.012,span*.06);
  const x0=t.x-direction*overlap,y0=t.y-direction*overlap*t.slope;
  const dx=edge-x0;
  const c1:Point=[x0+dx*.24,y0+t.slope*dx*.24];
  const amplitude=Math.min(span*.14,em*.10);
  const endY=t.y+amplitude*.26;
  const c2:Point=[edge-dx*.30,endY-amplitude];
  const end:Point=[edge,endY];
  const left:Point[]=[],right:Point[]=[];
  for(let i=0;i<=64;i++){
    const u=i/64,v=1-u;
    const x=v*v*v*x0+3*v*v*u*c1[0]+3*v*u*u*c2[0]+u*u*u*end[0];
    const y=v*v*v*y0+3*v*v*u*c1[1]+3*v*u*u*c2[1]+u*u*u*end[1];
    const vx=3*v*v*(c1[0]-x0)+6*v*u*(c2[0]-c1[0])+3*u*u*(end[0]-c2[0]);
    const vy=3*v*v*(c1[1]-y0)+6*v*u*(c2[1]-c1[1])+3*u*u*(end[1]-c2[1]);
    const len=Math.hypot(vx,vy)||1;
    const normalX=-vy/len,normalY=vx/len;
    // Vertical measured thickness converted to perpendicular pen width.
    const joinWidth=t.thickness/Math.hypot(1,t.slope);
    const width=joinWidth*(1-u)*(1-u)+Math.max(em*.008,joinWidth*.55)*2*u*(1-u)+em*.003*u*u;
    left.push([x+normalX*width/2,y+normalY*width/2]);
    right.push([x-normalX*width/2,y-normalY*width/2]);
  }
  const ring=[...left,...right.reverse()];
  return [['M',...ring[0]],...ring.slice(1).map((p):Cmd=>['L',...p]),['Z']];
}
export function connectedSwashes(cmds:Cmd[],box:Box,baseline:number,em:number,leftEdge:number,rightEdge:number,first:{y:number;width:number},last:{y:number;width:number}):Cmd[][] {
  const lines=segments(cmds);
  const left=terminal(lines,box,baseline,em,1,first.y,Math.max(em*.25,first.width*em*.8));
  const right=terminal(lines,box,baseline,em,-1,last.y,Math.max(em*.25,last.width*em*.8));
  if(!left||!right)return [];
  return [ribbon(left,leftEdge,em),ribbon(right,rightEdge,em)].filter(c=>c.length>0);
}
