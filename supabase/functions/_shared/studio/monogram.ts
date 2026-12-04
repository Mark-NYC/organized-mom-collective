import type { StackConfig, ComposeContext } from './compose.ts';
import type { Values } from './personalization.ts';
import { bounds, translate, transformCmds } from './geometry.ts';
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
    return box;
  }
  draw(Array.from(surname.toLocaleUpperCase('en-US'))[0],0,h*.355,avail*.82,h*.46,'surname');
  const name=draw(surname.toLocaleLowerCase('en-US'),1,h*.665,avail*.79,h*.14,'surname');
  if(name){
    const y=name.t+(name.b-name.t)*.68;
    const k=(name.b-name.t)*.15;
    // Decorative detached curves stay inside trim; never cross an unknown glyph contour.
    scene.shapes.push({kind:'stroke',cmds:[['M',margin,y],['C',margin+(name.l-margin)*.35,y+k,name.l-(name.l-margin)*.35,y-k,name.l-w*.012,y]],width:w*.0018,color:c.palette.ink,role:'ornament'});
    scene.shapes.push({kind:'stroke',cmds:[['M',name.r+w*.012,y],['C',name.r+(w-margin-name.r)*.35,y-k,w-margin-(w-margin-name.r)*.35,y+k,w-margin,y]],width:w*.0018,color:c.palette.ink,role:'ornament'});
  }
  draw('Est. '+dateLabel,2,h*.815,avail*.78,h*.038,'established');
  const ink=sceneInk(scene);
  if(!ink||ink.l<ctx.clearanceMm||ink.r>w-ctx.clearanceMm||ink.t<ctx.clearanceMm||ink.b>h-ctx.clearanceMm)issues.push({code:'ink_outside_safe_area'});
  return issues.length?{ok:false,issues,scene}:{ok:true,scene};
}
