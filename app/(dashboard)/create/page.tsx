import Link from 'next/link';
import {ChatBuildCanvas,ChatBuildIdea} from '../_components/tukido-chat-context';

export const dynamic='force-dynamic';
/** The authenticated shell owns the draft while this page hosts the setup and plan. */
export default function CreatePage({searchParams}:{searchParams?:{from?:string;idea?:string;intent?:string}}){
 return <div className="app-page workspace-page"><div className="app-content">
  <Link href={searchParams?.from==='training'?'/training':'/workflows'} className="text-secondary text-ink-400 hover:text-ink-100">← Back</Link>
  <header className="my-6"><h1 className="text-3xl font-medium tracking-tight">Build an agent</h1><p className="mt-2 text-reading text-ink-400">Start with a goal. We’ll work out the tools, inputs and outputs together.</p></header>
  <ChatBuildIdea token={searchParams?.idea} text={searchParams?.intent}/>
  <ChatBuildCanvas/>
 </div></div>;
}
