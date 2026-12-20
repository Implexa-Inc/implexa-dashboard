import ReviewRoomPage from '../../_components/review-room-page';
export const dynamic='force-dynamic';
export default function Page(props:{params:{runId:string};searchParams?:{artifact?:string;sha256?:string;editDraft?:string;revisionChat?:string}}){return ReviewRoomPage(props);}
