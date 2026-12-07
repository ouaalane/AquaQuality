import puppeteer from '../build/browser-check/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
import {readFile,writeFile} from 'node:fs/promises';
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-sandbox']});
try {
  const page=await browser.newPage();
  for(const n of [2,3,4,5]) {
    const src=`C:/Users/acer/Downloads/téléchargement (${n}).svg`;
    const svg=await readFile(src,'utf8');
    await writeFile(`assets/supplied-${n}.svg`,svg);
    const v=svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    await page.setViewport({width:Number(v[1])*2,height:Number(v[2])*2,deviceScaleFactor:2});
    await page.setContent(`<html><body style="margin:0;background:white">${svg}</body></html>`);
    await page.screenshot({path:`assets/supplied-${n}.png`});
  }
} finally {await browser.close();}
