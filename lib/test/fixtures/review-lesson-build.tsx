import TukidoChat from '../../../app/(dashboard)/_components/tukido-chat';
import {ReviewLessons} from '../../../app/(dashboard)/_components/customer-feedback-sharing';

export default function LessonBuild({runId}:{runId:string}){
  return <TukidoChat ownerId="80000000-0000-4000-8000-000000000099" connected={false}>
    <ReviewLessons runId={runId}/>
  </TukidoChat>;
}
