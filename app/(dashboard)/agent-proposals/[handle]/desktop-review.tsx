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
    <p>Open this proposal on the Mac with your video. You’ll choose the file and confirm before it starts.</p>
    <a className="btn-primary inline-flex" href={`implexa://agent-proposals/${handle}`}>Open Tukido</a>
  </section>;
  return <>{children}</>;
}
