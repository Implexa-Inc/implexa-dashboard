'use client';
import {useState} from 'react';
import {createClient} from '@/lib/supabase/client';
export default function LinkX() {
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  async function link() {
    setBusy(true); setFailed(false);
    try {
      const {error} = await createClient().auth.linkIdentity({provider:'x',
        options:{redirectTo:window.location.origin+'/auth/callback?next=/creator'}});
      if (error) throw error;
    } catch { setFailed(true); setBusy(false); }
  }
  return <div><button className="btn-primary" disabled={busy} onClick={link}>Connect X</button>
    {failed && <p role="alert">X could not be connected. Check which Tukido account you signed in to and try again.</p>}</div>;
}
