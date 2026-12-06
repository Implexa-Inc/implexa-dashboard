import {notFound} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import MarketplaceReview from './review';
import MarketplaceEditorial from './editorial';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams?:{submission?:string}}){
 const {data:{session}}=await createClient().auth.getSession();
 const allowed=(process.env.NEXT_PUBLIC_ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase());
 if(!session?.user.email||!allowed.includes(session.user.email.toLowerCase()))notFound();
 const submission=typeof searchParams?.submission==='string'&&/^[a-f0-9-]{36}$/i.test(searchParams.submission)?searchParams.submission:undefined;
 return <main className="mx-auto max-w-4xl px-6 py-10"><a href="/admin" className="text-secondary text-ink-400">← Admin</a><h1 className="mt-6 text-3xl font-medium">Review marketplace listings</h1><p className="mt-3 text-reading text-ink-400">Review submitted agents for the beta. Eligible free agents with local tools can also be published for customers to run in Tukido.</p><MarketplaceReview initialSubmissionId={submission}/><MarketplaceEditorial/></main>;
}
