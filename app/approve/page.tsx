import type { Metadata } from 'next';
import ChatApproval from './chat-approval';

export const metadata: Metadata = {
  title: 'Review a request · Tukido',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function Page() {
  return <ChatApproval />;
}
