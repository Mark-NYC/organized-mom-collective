import sharp from 'sharp';
import { readdir, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
const source = 'public/images/articles/home-command-center';
const output = join(source, 'optimized');
const files = (await readdir(source)).filter(f => /^omc-command-center-\d{2}-.+\.jpe?g$/i.test(f)).sort();
if (files.length !== 39 || new Set(files.map(f => f.match(/center-(\d{2})-/)[1])).size !== 39) throw new Error('Expected 39 distinct command center originals');
await mkdir(output, {recursive:true});
for (const file of files) {
  const stem = file.replace(/\.jpe?g$/i,'');
  for (const width of [600, 1000]) {
    await sharp(join(source,file)).rotate().resize({width}).webp({quality:84,effort:5}).toFile(join(output,stem+'-'+width+'.webp'));
  }
}
console.log('Prepared 78 responsive command center WebP images');

// Article hero: crop the original uploaded #21 photograph, without generative edits.
const heroSource = join(source, 'omc-command-center-21-color-coded-family-schedule.jpeg');
const heroOutput = 'public/images/resources';
await mkdir(heroOutput, {recursive:true});
const meta = await sharp(heroSource).metadata();
const cropWidth = Math.min(meta.width, Math.floor(meta.height * 1.5));
const cropHeight = Math.floor(cropWidth * 2 / 3);
const left = Math.floor((meta.width - cropWidth) / 2);
const top = Math.max(0, Math.min(meta.height - cropHeight, Math.round(meta.height * .52 - cropHeight / 2)));
for (const width of [640, 960]) {
  await sharp(heroSource).extract({left,top,width:cropWidth,height:cropHeight}).resize(width, Math.round(width*2/3)).webp({quality:86,effort:5}).toFile(join(heroOutput,'fp-03-command-center-hero-'+width+'.webp'));
}
