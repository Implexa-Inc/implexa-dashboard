import {NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';

const base=(process.env.NEXT_PUBLIC_IMPLEXA_API_URL||'https://core.implexa.ai').replace(/\/$/,'');
async function forward(request:Request) {
  const {data:{session}}=await createClient().auth.getSession();
  if(!session?.access_token)return NextResponse.json({ok:false,reason:'unauthorized'},{status:401});
  const {searchParams}=new URL(request.url);
  const slug=searchParams.get('slug');
  if(!slug||!(/^[a-z0-9][a-z0-9-]{0,199}$/).test(slug))return NextResponse.json({ok:false,reason:'invalid_request'},{status:400});
  const write=request.method==='POST';
  if(write&&!request.headers.get('content-type')?.startsWith('application/json')){
    return NextResponse.json({ok:false,reason:'invalid_request'},{status:400});
  }
  const preview=searchParams.get('preview');
  const target=new URL(`${base}/api/v2/agent-training/agents/${encodeURIComponent(slug)}/marketplace-stripe`);
  if(preview&&!write)target.searchParams.set('preview',preview);
  try {
    const response=await fetch(target,{method:request.method,
      headers:{authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},
      ...(write?{body:JSON.stringify(await request.json())}:{}),cache:'no-store',signal:AbortSignal.timeout(20000)});
    return NextResponse.json(await response.json(),{status:response.status,headers:{'Cache-Control':'private, no-store'}});
  }catch {
    return NextResponse.json({ok:false,reason:'marketplace_stripe_unavailable'},{status:503});
  }
}
export const GET=forward;
export const POST=forward;
