import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '../../../lib/test/render.ts';

function skill(slug: string, name: string, scope: string, org: string, author = 'teammate') {
  return {
    id: slug,
    slug,
    name,
    scope,
    organization_id: org,
    created_by: { userId: author },
    status: 'active',
    trigger_phrases: [],
  };
}

test('the library keeps authored, team, installed, and base entries without a public ranking tab', async (t) => {
  const library = await render('../skills/skills-library.tsx', {
    currentUserId: 'viewer',
    currentOrgId: 'team',
    orgSkills: [],
    universalSkills: [
      skill('authored', 'My published method', 'universal', 'former-team', 'viewer'),
      skill('teammate', 'Team published method', 'universal', 'team'),
      skill('unrelated', 'Unrelated public method', 'universal', 'other-team'),
    ],
    installedSkills: [skill('installed', 'Installed from a share link', 'universal', 'other-team')],
    systemSkills: [skill('starter', 'Base playbook', 'system', 'system')],
  });
  t.after(() => library.cleanup());

  assert.equal(library.document.querySelectorAll('[role="tab"]').length, 3);
  assert.doesNotMatch(library.text(), /Trending Globally|Unrelated public method/);
  assert.equal(library.getByText('My published method').closest('a')?.getAttribute('href'), '/skills/authored');
  assert.equal(library.getByText('Installed from a share link').closest('a')?.getAttribute('href'), '/skills/installed');

  await library.click(library.document.getElementById('tab-org')!);
  assert.equal(library.getByText('Team published method').closest('a')?.getAttribute('href'), '/skills/teammate');
  assert.doesNotMatch(library.text(), /My published method|Unrelated public method/);

  await library.click(library.document.getElementById('tab-base')!);
  assert.ok(library.getByText('Base playbook'));
});
