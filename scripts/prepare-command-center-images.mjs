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
