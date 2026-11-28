import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../lib/test/render.ts';

const fixture='../../../test/fixtures/get-app-platform.tsx';

test('Mac setup has one download button and advances to opening the app after the click',async()=>{
 const view=await render(fixture,{platform:'MacIntel',userAgent:'Macintosh'});
 try{
  const download=view.document.querySelector<HTMLAnchorElement>('a.btn-primary');
  assert.equal(download?.textContent,'Download Tukido for Mac');
  assert.equal(view.document.querySelectorAll('.btn-primary').length,1);
  assert.ok(view.document.querySelector('a[href="implexa://start"]'));
  download!.addEventListener('click',event=>event.preventDefault());
  await view.click(download!);
  assert.equal(view.document.querySelector('a.btn-primary')?.getAttribute('href'),'implexa://start');
  assert.match(view.text(),/continues automatically when Tukido connects/);
 }finally{view.cleanup();}
});

test('an iPad presenting as a Mac gets the computer handoff and no installer',async()=>{
 const view=await render(fixture,{platform:'MacIntel',userAgent:'Macintosh',touchPoints:5});
 try{
  assert.match(view.text(),/Continue on a computer/);
  assert.equal(view.document.querySelector('a[href$=".dmg"]'),null);
  assert.equal(view.queryByText('Copy setup command'),null);
 }finally{view.cleanup();}
});
