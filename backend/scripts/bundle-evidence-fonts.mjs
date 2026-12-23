import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const resolve = createRequire(import.meta.url).resolve;
// Bundle literal JS imports so serverless tracing need not discover PDFKit's font paths.
const fonts = ['DejaVuSans','DejaVuSans-Bold'].map(name =>
  readFileSync(resolve('dejavu-fonts-ttf/ttf/'+name+'.ttf')).toString('base64'));
const license = readFileSync(resolve('dejavu-fonts-ttf/LICENSE'),'utf8');
writeFileSync(new URL('../src/modules/authorizations/evidence-fonts.generated.mjs',import.meta.url),
  '/*! '+license.replaceAll('*/','* /')+' */\nexport default '+JSON.stringify(fonts)+'.map(value => Buffer.from(value,"base64"));\n');
