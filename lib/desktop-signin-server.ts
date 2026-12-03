import { createHmac } from 'node:crypto';

export function desktopSignInBackendRequest(purpose: 'desktop-sign-in' | 'verified-email-signup', proof: string) {
  const secret = process.env.DESKTOP_SIGN_IN_BFF_SECRET;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return null;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(`tukido:${purpose}:v1\n${timestamp}\n${proof}`).digest('hex');
  return { headers: { 'X-Tukido-Desktop-Time': timestamp, 'X-Tukido-Desktop-Signature': signature },
    origin: process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'https://core.implexa.ai' };
}
