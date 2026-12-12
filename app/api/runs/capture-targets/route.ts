import {BackendError, callBackend} from '@/lib/api';
import {createClient} from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type CaptureTarget = {runId:string; label:string; deliveredAt:string};

function isCaptureTarget(value:unknown):value is CaptureTarget {
  const target = value as Partial<CaptureTarget> | null;
  return !!target && typeof target.runId==='string' && uuid.test(target.runId)
    && typeof target.label==='string' && typeof target.deliveredAt==='string' && Number.isFinite(Date.parse(target.deliveredAt));
}

export async function GET(request:Request) {
  const ids = new URL(request.url).searchParams.getAll('runId');
  if (ids.length > 1 || (ids.length && !uuid.test(ids[0]))) {
    return Response.json({ok:false},{status:400,headers});
  }
  const {data:{session}} = await createClient().auth.getSession();
  if (!session?.access_token) return Response.json({ok:false},{status:401,headers});
  try {
    const runId = ids[0]?.toLowerCase();
    const query = runId ? `?runId=${encodeURIComponent(runId)}` : '';
    const result = await callBackend(`/api/v2/runs/capture-targets${query}`, {jwt:session.access_token,signal:request.signal});
    if (runId && (result?.ok !== true || result.runId !== runId || result.ownerId !== session.user.id)) {
      return Response.json({ok:false},{status:503,headers});
    }
    if (runId) return Response.json({ok:true,runId,ownerId:session.user.id},{headers});
    const targets:unknown[] | null = result?.ok === true && Array.isArray(result.targets) ? result.targets : null;
    if (!targets) return Response.json({ok:false},{status:503,headers});
    return Response.json({ok:true,targets:targets.slice(0,20).filter(isCaptureTarget)
      .map(({runId,label,deliveredAt})=>({runId,label:label.slice(0,120),deliveredAt}))},{headers});
  } catch (error) {
    const status = error instanceof BackendError && [401,403,404].includes(error.status) ? error.status : 503;
    return Response.json({ok:false},{status,headers});
  }
}
