const installer =
  'https://github.com/Implexa-Inc/implexa-releases/releases/latest/download/Tukido-universal.dmg';

export function GET() {
  return new Response(null, {
    status: 302,
    headers: { location: installer, 'Cache-Control': 'public, max-age=60' },
  });
}
