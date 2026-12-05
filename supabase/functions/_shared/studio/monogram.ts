import type { StackConfig, ComposeContext } from './compose.ts';
import { connectedSwashes, terminalGuide } from './monogram-swashes.ts';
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
    return {box,cmds,em,font,baseline:centerY-(run.ink.t+run.ink.b)/2};
  }
  draw(Array.from(surname.toLocaleUpperCase('en-US'))[0],0,h*.355,avail*.82,h*.46,'surname');
  const name=draw(surname.toLocaleLowerCase('en-US'),1,h*.675,avail*.76,h*.15,'surname');
  if(name){
    const letters=Array.from(surname.toLocaleLowerCase('en-US'));
    const guide=(ch:string,side:1|-1)=>{
      const glyph=shapeLine(name.font,ch,1);
      return glyph.ink?{y:terminalGuide(glyph.cmds,glyph.ink,side),width:glyph.ink.r-glyph.ink.l}:{y:0,width:.5};
    };
    const edge=ctx.clearanceMm+w*.012;
    const swashes=connectedSwashes(name.cmds,name.box,name.baseline,name.em,edge,w-edge,guide(letters[0],1),guide(letters[letters.length-1],-1));
    if(swashes.length!==2)issues.push({code:'text_too_long',field:'surname',detail:'Could not fit connected script terminals safely'});
    for(const cmds of swashes)scene.shapes.push({kind:'fill',cmds,rule:'nonzero',color:c.palette.ink,role:'ornament'});
  }
  draw('Est. '+dateLabel,2,h*.815,avail*.82,h*.042,'established');
  const ink=sceneInk(scene);
  if(!ink||ink.l<ctx.clearanceMm||ink.r>w-ctx.clearanceMm||ink.t<ctx.clearanceMm||ink.b>h-ctx.clearanceMm)issues.push({code:'ink_outside_safe_area'});
  return issues.length?{ok:false,issues,scene}:{ok:true,scene};
}
