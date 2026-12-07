import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { readUserProfile } from '@/lib/profile-read';
import InstallToast from './install-toast';
import WelcomeBanner from './welcome-banner';
import SkillsLibrary from './skills-library';
import AnnouncementsBanner from '@/components/announcements-banner';

export const dynamic = 'force-dynamic';

type SkillsSearchParams = { installed?: string; welcome?: string; forked?: string };

export default async function SkillsPage({ searchParams }: { searchParams?: SkillsSearchParams }) {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');

  const profile = await readUserProfile(supabase
    .from('users').select('id, organization_id').eq('id', session.user.id));
  if (!profile?.organization_id) redirect('/onboarding');

  // Keep the team library and base Playbooks in their existing recency order.
  const { data: skills } = await supabase
    .from('org_skills')
    .select('id, slug, name, description, scope, status, usage_count, trigger_phrases, outcome_stats, tags, created_by, organization_id, forked_from_skill_id, created_at')
    .in('status', ['active', 'draft'])
    .in('scope', ['org', 'private', 'system'])
    .order('created_at',   { ascending: false })
    .order('last_used_at', { ascending: false, nullsFirst: false })
    .limit(100);

  // Publicly shared rows can still belong to the viewer or their team.
  const { data: universalSkillsRaw } = await supabase
    .from('org_skills')
    .select('id, slug, name, description, scope, status, usage_count, trigger_phrases, outcome_stats, tags, created_by, organization_id, forked_from_skill_id, created_at')
    .eq('status', 'active')
    .eq('scope', 'universal')
    .or(`organization_id.eq.${profile.organization_id},created_by->>userId.eq.${profile.id}`)
    .order('created_at',  { ascending: false })
    .limit(50);

  // Active library references (user_skill_installs from migration
  // 0021). The user's "Your skills" tab now merges authored skills with
  // installed canonical references; installed rows live in OTHER orgs (the
  // whole point of install-as-reference is no copy in the caller's org),
  // so we need a dedicated query that bypasses the org-scope filters above.
  // RLS scopes user_skill_installs reads to the caller's own rows so a
  // simple status='active' filter is enough.
  const { data: installRefs } = await supabase
    .from('user_skill_installs')
    .select('skill_id')
    .eq('user_id', profile.id)
    .eq('status', 'active');
  const installedSkillIds = (installRefs || []).map((r) => r.skill_id);

  const { data: installedSkillsRaw } = installedSkillIds.length > 0
    ? await supabase
        .from('org_skills')
        .select('id, slug, name, description, scope, status, usage_count, trigger_phrases, outcome_stats, tags, created_by, organization_id, forked_from_skill_id, created_at')
        .in('status', ['active', 'draft'])
        .in('id', installedSkillIds)
    : { data: [] };

  const orgSkills       = (skills || []).filter((s) => s.scope === 'org' || s.scope === 'private');
  const systemSkills    = (skills || []).filter((s) => s.scope === 'system');
  const universalSkills = universalSkillsRaw || [];
  const installedSkills = installedSkillsRaw || [];

  return (
    <main className="app-page">
      <div className="app-content">
        <InstallToast installed={searchParams?.installed} />
        <WelcomeBanner welcome={searchParams?.welcome} forked={searchParams?.forked} />
        {/* Platform-wide announcements — controlled by the backend's
         * src/config/announcements.js. Update messaging by editing that
         * file and pushing — no dashboard deploy, no plugin reinstall.
         * Users dismiss individual announcements via the ✕ button
         * (state stored in localStorage). */}
        <AnnouncementsBanner />
        <header className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight text-ink-50">Skill library</h1>
          <p className="text-ink-300 text-reading mt-1">
            Access your saved skills, team skills, and base Playbooks.
          </p>
          <Link href="/workflows?tab=rent" className="btn-primary mt-4">
            Expert Agents Marketplace
          </Link>
        </header>

        <SkillsLibrary
          orgSkills={orgSkills}
          systemSkills={systemSkills}
          universalSkills={universalSkills}
          installedSkills={installedSkills}
          currentUserId={profile.id}
          currentOrgId={profile.organization_id}
        />
      </div>
    </main>
  );
}
