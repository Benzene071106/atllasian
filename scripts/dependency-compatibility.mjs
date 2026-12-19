import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url);
const cheerio=require('cheerio');
const $=cheerio.load('<main><article class="claim"><p>CSV export</p></article><article><p>PDF</p></article></main>');
assert.equal($('article.claim > p').text(),'CSV export');
assert.equal($('article:not(.claim)').text(),'PDF');
const css=require('css-what');
assert.equal(css.stringify(css.parse('main > article.claim')),'main > article.claim');
const manifest=require('@forge/manifest');
assert.ok(Object.keys(manifest).length>0,'Forge manifest exports unavailable');
const {glob}=await import('glob');
const {minimatch}=await import('minimatch');
const root=await mkdtemp(join(tmpdir(),'lp-compat-'));
try{
 await mkdir(join(root,'nested'));
 await writeFile(join(root,'claim.json'),'{}');
 await writeFile(join(root,'nested','other.json'),'{}');
 await writeFile(join(root,'nested','hidden.txt'),'private fixture');
 const found=(await glob('**/*.json',{cwd:root,ignore:['nested/**']})).sort();
 assert.deepEqual(found,['claim.json']);
 assert.equal(minimatch('claim.json','*.json'),true);
 assert.equal(minimatch('claim.txt','*.json'),false);
}finally{await rm(root,{recursive:true,force:true})}
console.log('PASS real Cheerio, CSS parser, Forge manifest import, glob and minimatch APIs');
