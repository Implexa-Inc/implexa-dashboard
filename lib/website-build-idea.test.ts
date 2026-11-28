import assert from 'node:assert/strict';
import {test} from 'node:test';
import {stageWebsiteBuildIdea, takeWebsiteBuildIdea, websiteBuildIdeaText} from './website-build-idea.ts';

const ID = '273eed05-b762-44c6-b7ea-0feb71436e02';
const OTHER = 'd4534500-c434-4d7f-b30c-38c414d2da83';

function storage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

test('the authentication redirect carries only the ticket for its exact idea', () => {
  const store = storage();
  assert.equal(stageWebsiteBuildIdea(store, ID, '  Private workshop idea ', 10), `/create?from=website&idea=${ID}`);
  assert.equal(takeWebsiteBuildIdea(store, OTHER, 11), null);
  assert.equal(takeWebsiteBuildIdea(store, ID, 11), 'Private workshop idea');
  assert.equal(takeWebsiteBuildIdea(store, ID, 11), null);
});

test('expired, malformed and missing tickets never populate a draft', () => {
  const store = storage();
  stageWebsiteBuildIdea(store, ID, 'Old prompt', 10);
  assert.equal(takeWebsiteBuildIdea(store, ID, 86400010), null);
  assert.equal(takeWebsiteBuildIdea(store, ID, 11), null);
  assert.equal(stageWebsiteBuildIdea(store, '../secret', 'Cut 1'), '/create?from=website');
  assert.equal(takeWebsiteBuildIdea(store, '../secret'), null);
  assert.equal(websiteBuildIdeaText(['Cross account']), null);
  assert.equal(websiteBuildIdeaText('a'.repeat(600))?.length, 500);
});
