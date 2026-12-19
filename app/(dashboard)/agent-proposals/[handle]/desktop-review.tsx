'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { desktopBridge } from '../../_components/run-attachments';

export default function DesktopReview({ handle, children }: { handle: string; children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'web' | 'ready' | 'update'>('checking');
  useEffect(() => {
    const bridge = desktopBridge();
    setState(!bridge ? 'web' : bridge.pickDeferredRunInput && bridge.startRunInputPreparation
      && bridge.executionMachineId ? 'ready' : 'update');
  }, []);
  if (state === 'checking') return <p role="status">Checking Desktop…</p>;
  if (state === 'update') return <p role="alert">Update Tukido Desktop to select a local video for this proposal.</p>;
  if (state === 'web') return <section className="card space-y-4">
    <p>Open this proposal only if you requested it. You’ll choose your video and confirm the run separately in Tukido Desktop.</p>
    <p className="text-secondary text-ink-400">Tukido is published by Implexa Inc. Your browser may ask to open the installed app using an implexa:// link. Cancel if you don’t recognize the app.</p>
    <a className="btn-primary inline-flex" href={`implexa://agent-proposals/${handle}`}>Open Tukido</a>
  </section>;
  return <>{children}</>;
}
