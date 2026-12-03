import sharp from 'sharp';
import { readdir, mkdir, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
const source = 'public/images/articles/home-command-center';
const output = join(source, 'optimized');
const files = (await readdir(source)).filter(f => /^omc-command-center-\d{2}-.+\.(?:jpe?g|webp)$/i.test(f)).sort();
if (files.length !== 55 || new Set(files.map(f => f.match(/center-(\d{2})-/)[1])).size !== 55) throw new Error('Expected 55 distinct command center originals');
await mkdir(output, {recursive:true});
for (const file of files) {
  const stem = file.replace(/\.(?:jpe?g|webp)$/i,'');
  for (const width of [600, 1000]) {
    await sharp(join(source,file)).rotate().resize({width}).webp({quality:84,effort:5}).toFile(join(output,stem+'-'+width+'.webp'));
  }
}
console.log('Prepared 110 responsive command center WebP images');

// Use the owner-supplied landscape hero directly, without recropping or recompressing the full-size image.
const heroSource = join(source, 'command-center-hero.webp');
const heroOutput = 'public/images/resources';
await mkdir(heroOutput, {recursive:true});
const meta = await sharp(heroSource).metadata();
if (meta.width !== 960 || meta.height !== 640) throw new Error('Unexpected command center hero dimensions');
await copyFile(heroSource, join(heroOutput,'fp-03-command-center-hero-960.webp'));
await sharp(heroSource).resize(640, 427).webp({quality:90}).toFile(join(heroOutput,'fp-03-command-center-hero-640.webp'));
