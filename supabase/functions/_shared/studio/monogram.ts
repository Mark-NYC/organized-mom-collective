import type { StackConfig, ComposeContext } from './compose.ts';
import type { Values } from './personalization.ts';
import { bounds, translate, transformCmds, type Cmd } from './geometry.ts';
import { shapeLine, missingGlyphs, capHeightMm, sceneInk, type Scene, type EngineResult, type Issue } from './scene.ts';

export function composeMonogram(c: StackConfig, values: Values, ctx: ComposeContext): EngineResult {
  const {w,h}=ctx.trimMm;
  if(w>=h) return {ok:false,issues:[{code:'aspect_unsupported'}]};
  const surname=typeof values.surname==='string'?values.surname.trim():'';
  const date=typeof values.established==='string'?values.established:'';
  if(!surname||!date) return {ok:false,issues:[{code:'empty'}]};
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const [year,month,day]=date.split('-');
  const dateLabel=month?(day?months[Number(month)-1]+' '+Number(day)+', '+year:months[Number(month)-1]+' '+year):year;
  const scene:Scene={trimMm:{w,h},paper:c.palette.paper,shapes:[],texts:[]};
  const issues:Issue[]=[];
  const margin=Math.max(ctx.clearanceMm,c.margin*w);
  const avail=w-2*margin;
  function draw(text:string,index:number,centerY:number,maxW:number,maxH:number,field:string|null){
    const e=c.elements[index];
    if(!e||e.type!=='text') {issues.push({code:'empty',detail:'missing text style'});return null;}
    const font=ctx.fonts[e.style.font];
    if(!font){issues.push({code:'asset_missing',detail:e.style.font});return null;}
    const missing=missingGlyphs(font,text);
    if(missing.length){issues.push({code:'missing_glyphs',detail:missing.join(''),field:field??undefined});return null;}
    const unit=shapeLine(font,text,1,e.style.tracking??0);
    if(!unit.ink){issues.push({code:'empty'});return null;}
    const em=Math.min(maxW/(unit.ink.r-unit.ink.l),maxH/(unit.ink.b-unit.ink.t));
    const run=shapeLine(font,text,em,e.style.tracking??0);
    if(!run.ink)return null;
    const cmds=transformCmds(run.cmds,translate(w/2-(run.ink.l+run.ink.r)/2,centerY-(run.ink.t+run.ink.b)/2));
    const box=bounds(cmds);
    scene.shapes.push({kind:'fill',cmds,rule:'nonzero',color:c.palette.ink,role:'text',field:field??undefined});
    const cap=capHeightMm(font,em);
    scene.texts.push({field,text,emMm:em,capHeightMm:cap,box,scale:1});
    if(cap<ctx.minCapHeightMm)issues.push({code:'text_too_small',field:field??undefined});
    return {box,cmds,baseline:centerY-(run.ink.t+run.ink.b)/2};
  }
  draw(Array.from(surname.toLocaleUpperCase('en-US'))[0],0,h*.355,avail*.82,h*.46,'surname');
  const name=draw(surname.toLocaleLowerCase('en-US'),1,h*.675,avail*.76,h*.15,'surname');
  if(name){
    // Trace the actual shaped outline, including cubic curves. Join to ink at the
    // writing baseline rather than placing decorative strokes next to the bounding box.
    const points: [number,number][]=[];
    let x=0,y=0,mx=0,my=0;
    for(const cmd of name.cmds){
      if(cmd[0]==='M'){x=mx=cmd[1];y=my=cmd[2];points.push([x,y]);}
      else if(cmd[0]==='L'||cmd[0]==='Z'){
        const nx=cmd[0]==='L'?cmd[1]:mx,ny=cmd[0]==='L'?cmd[2]:my;
        for(let i=1;i<=32;i++)points.push([x+(nx-x)*i/32,y+(ny-y)*i/32]);
        x=nx;y=ny;
      }else if(cmd[0]==='C'){
        for(let i=1;i<=48;i++){const t=i/48,u=1-t;points.push([u*u*u*x+3*u*u*t*cmd[1]+3*u*t*t*cmd[3]+t*t*t*cmd[5],u*u*u*y+3*u*u*t*cmd[2]+3*u*t*t*cmd[4]+t*t*t*cmd[6]]);}
        x=cmd[5];y=cmd[6];
      }
    }
    const height=name.box.b-name.box.t;
    const target=name.baseline-height*.14;
    const band=points.filter(p=>Math.abs(p[1]-target)<height*.16);
    const candidates=band.length?band:points;
    if(candidates.length){
      const left=candidates.reduce((a,b)=>a[0]<b[0]?a:b);
      const right=candidates.reduce((a,b)=>a[0]>b[0]?a:b);
      const edge=ctx.clearanceMm+w*.006,far=w-edge;
      const width=Math.max(w*.0022,height*.022),amp=Math.min(height*.13,w*.015);
      // Both ends terminate ON the original glyph contour; the filled tapered
      // ribbons overlap that contour by a small amount to eliminate visible seams.
      const ribbon=(p:[number,number],end:number,side:1|-1)=>{
        const [px,py]=p, span=Math.abs(px-end),join=px+side*width*.65;
        const q=side===1?1:-1;
        const eY=py+amp*.12, c1=end+q*span*.30,c2=px-q*span*.32;
        const cmds:Cmd[]=[
          ['M',end,eY-width*.40],
          ['C',c1,eY-amp-width*.40,c2,py+amp-width*.42,join,py-width*.5],
          ['L',join,py+width*.5],
          ['C',c2,py+amp+width*.42,c1,eY-amp+width*.40,end,eY+width*.40],
          ['Z']
        ];
        scene.shapes.push({kind:'fill',cmds,rule:'nonzero',color:c.palette.ink,role:'ornament'});
      };
      ribbon(left,edge,1);
      ribbon(right,far,-1);
    }
  }
  draw('Est. '+dateLabel,2,h*.815,avail*.82,h*.042,'established');
  const ink=sceneInk(scene);
  if(!ink||ink.l<ctx.clearanceMm||ink.r>w-ctx.clearanceMm||ink.t<ctx.clearanceMm||ink.b>h-ctx.clearanceMm)issues.push({code:'ink_outside_safe_area'});
  return issues.length?{ok:false,issues,scene}:{ok:true,scene};
}
