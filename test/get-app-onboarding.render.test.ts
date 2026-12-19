import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../lib/test/render.ts';
import {hasUsedSetupKey} from '../lib/setup-status.ts';

const fixture='../../../test/fixtures/get-app-platform.tsx';

test('the Claude setup tabs name Tukido and preserve the actual plugin and connector addresses', async () => {
  const view = await render('../install/install-flow.tsx', { hasKey: false, keyPrefix: null });
  try {
    for (const tab of ['Code (Desktop)', 'Cowork', 'Chat (Desktop)']) {
      await view.click(view.getByText(tab));
      assert.match(view.text(), /Tukido/);
      assert.doesNotMatch(view.text(), /\bImplexa\b(?!-Inc)/);
      if (tab === 'Chat (Desktop)') {
        assert.match(view.text(), /Enter Tukido in Name/);
        assert.match(view.text(), /Tukido, stop recording/);
        assert.match(view.text(), /https:\/\/core\.implexa\.ai\/api\/v2\/mcp/);
      } else {
        assert.match(view.text(), /github\.com\/Implexa-Inc\/implexa-claude-plugin/);
      }
    }
  } finally { view.cleanup(); }
});

test('the copied run prompt and its accessible title address Tukido', async () => {
  const view = await render('copy-run-command.tsx', { slug: 'sample', kind: 'workflow' });
  try {
    const copied: string[] = [];
    Object.defineProperty(view.window.navigator, 'clipboard', {
      value: { writeText: async (text: string) => { copied.push(text); } },
    });
    const button = view.document.querySelector('button')!;
    assert.match(button.title, /Tukido, run the sample agent/);
    await view.click(button);
    assert.deepEqual(copied, ['Tukido, run the sample agent']);
  } finally { view.cleanup(); }
});

test('Mac setup has one download button and advances to opening the app after the click',async()=>{
 const view=await render(fixture,{platform:'MacIntel',userAgent:'Macintosh'});
 try{
  const download=view.document.querySelector<HTMLAnchorElement>('a.btn-primary');
  assert.equal(download?.textContent,'Download Tukido for Mac');
  assert.equal(view.document.querySelectorAll('.btn-primary').length,1);
  assert.match(view.text(),/macOS 12 or later/);
  assert.doesNotMatch(view.text(),/Implexa in Finder/);
  assert.ok(view.document.querySelector('a[href="implexa://start?browser=1"]'));
  download!.addEventListener('click',event=>event.preventDefault());
  await view.click(download!);
  assert.equal(view.document.querySelector('a.btn-primary')?.getAttribute('href'),'implexa://start?browser=1');
  assert.match(view.text(),/Open the downloaded disk image in Finder\. Drag Tukido into Applications, then choose Open Tukido/);
  assert.doesNotMatch(view.text(),/Implexa in Finder/);
  assert.match(view.text(),/open your workspace when this computer connects/);
 }finally{view.cleanup();}
});

test('setup recognizes only a used active key for this account and treats read failure as unconfirmed',async()=>{
 const calls:unknown[][]=[];
 function db(data:unknown,error:unknown=null) {
  const query={select:(...args:unknown[])=>{calls.push(['select',...args]);return query;},
   eq:(...args:unknown[])=>{calls.push(['eq',...args]);return query;},
   not:(...args:unknown[])=>{calls.push(['not',...args]);return query;},
   limit:(...args:unknown[])=>{calls.push(['limit',...args]);return Promise.resolve({data,error});}};
  return {from:(...args:unknown[])=>{calls.push(['from',...args]);return query;}} as unknown as Parameters<typeof hasUsedSetupKey>[0];
 }
 assert.equal(await hasUsedSetupKey(db([{last_used_at:'2026-11-01T00:00:00Z'}]),'owner'),true);
 assert.deepEqual(calls,[['from','api_keys'],['select','last_used_at'],['eq','user_id','owner'],['eq','status','active'],['not','last_used_at','is',null],['limit',1]]);
 assert.equal(await hasUsedSetupKey(db([]),'owner'),false);
 assert.equal(await hasUsedSetupKey(db([{last_used_at:'2026-11-01T00:00:00Z'}],{code:'unavailable'}),'owner'),false);
});

test('an iPad presenting as a Mac gets the computer handoff and no installer',async()=>{
 const view=await render(fixture,{platform:'MacIntel',userAgent:'Macintosh',touchPoints:5});
 try{
  assert.match(view.text(),/Continue on a computer/);
  assert.doesNotMatch(view.text(),/Implexa in Finder|Drag Tukido/);
  assert.equal(view.document.querySelector('a[href$=".dmg"]'),null);
  assert.equal(view.queryByText('Copy setup command'),null);
 }finally{view.cleanup();}
});

test('Open Tukido carries the exact selected Agent into Desktop', async () => {
  const id = '129f9893-24e6-4531-b374-06bb60c83416';
  const view = await render(fixture, { platform: 'MacIntel', userAgent: 'Macintosh', destination: `/s/agent/${id}?open=1` });
  try {
    const download = view.document.querySelector<HTMLAnchorElement>('a.btn-primary')!;
    download.addEventListener('click', event => event.preventDefault());
    await view.click(download);
    assert.equal(view.document.querySelector('a.btn-primary')?.getAttribute('href'), `implexa://s/agent/${id}?browser=1`);
  } finally { view.cleanup(); }
});

test('a connected browser offers Open Tukido and a cold app waits for its check-in', async () => {
  const id = '129f9893-24e6-4531-b374-06bb60c83416';
  const props = { platform: 'MacIntel', userAgent: 'Macintosh', destination: `/s/agent/${id}?open=1` };
  const web = await render(fixture, { ...props, preferOpen: true });
  try {
    assert.equal(web.document.querySelector('a.btn-primary')?.getAttribute('href'), `implexa://s/agent/${id}?browser=1`);
    assert.deepEqual(web.calls.replace, []);
  } finally { web.cleanup(); }
  const native = await render(fixture, { ...props, nativeHandoff: true });
  try {
    assert.match(native.text(), /Your agent will open when Tukido checks in/);
    assert.equal(native.document.querySelector('a[href$=".dmg"]'), null);
  } finally { native.cleanup(); }
});

test('computer onboarding offers the guide without copying shell instructions', async () => {
  const view = await render(fixture, { platform: 'Win32', userAgent: 'Windows' });
  try {
    assert.equal(view.getByText('See installation options').getAttribute('href'), '/install');
    assert.doesNotMatch(view.text(), /curl |Copy setup command|paste the command/i);
    assert.equal(view.document.querySelector('button'), null);
  } finally { view.cleanup(); }
});

test('optional installers use public HTTPS scripts without account tokens or clipboard actions', async () => {
  const view = await render('../install/hero-install.tsx', { hasKey: false, keyPrefix: null, installName: null, lastConnected: null });
  try {
    assert.deepEqual(Array.from(view.document.querySelectorAll('a'), a => a.getAttribute('href')), [
      'https://core.implexa.ai/install.sh', 'https://core.implexa.ai/install-for-codex.sh',
    ]);
    assert.match(view.text(), /review it in a text editor/);
    assert.equal(view.document.querySelector('button'), null);
    assert.equal(view.calls.backend.length, 0);
  } finally { view.cleanup(); }
});
