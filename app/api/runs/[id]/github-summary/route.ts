import { BackendError, callBackend } from '@/lib/api';
import { parsePlaybookGithubIssueTitle, recoverGithubIssueTitleSummary } from '@/lib/playbook-github-issue-title';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const { data: { session } } = await createClient().auth.getSession();
  if (!session?.access_token) return new Response(null, { status: 401, headers: privateHeaders });
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.id))
    return new Response(null, { status: 404, headers: privateHeaders });
  try {
    const response = await callBackend(`/api/v2/runs/${encodeURIComponent(params.id)}?continuationMedia=1`,
      { jwt: session.access_token });
    const run = response?.run;
    const summary = run?.id === params.id
      ? recoverGithubIssueTitleSummary(run.runState, parsePlaybookGithubIssueTitle(run.playbookGithubIssueTitle))
      : null;
    if (!summary) return new Response(null, { status: 404, headers: privateHeaders });
    return new Response(summary, { headers: {
      ...privateHeaders,
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': 'attachment; filename="github-title-summary.md"',
    } });
  } catch (error) {
    const status = error instanceof BackendError && [401, 403, 404].includes(error.status) ? error.status : 503;
    return new Response(null, { status, headers: privateHeaders });
  }
}
