const releasePage = 'https://github.com/Implexa-Inc/implexa-releases/releases';
const releasesApi = 'https://api.github.com/repos/Implexa-Inc/implexa-releases/releases/latest';
const defaultDownload = `${releasePage}/latest`;

export async function GET() {
  let location = defaultDownload;
  try {
    const response = await fetch(releasesApi, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) {
      const release = await response.json();
      const tag = release?.tag_name;
      if (typeof tag === 'string' && /^v\d+\.\d+\.\d+$/.test(tag)
          && release.draft === false && release.prerelease === false && Array.isArray(release.assets)) {
        const installerName = ['Tukido-universal.dmg', 'Implexa-universal.dmg']
          .find(name => release.assets.some((asset: { name?: string }) => asset?.name === name));
        location = installerName
          ? `${releasePage}/download/${tag}/${installerName}`
          : `${releasePage}/tag/${tag}`;
      }
    }
  } catch {
    // The downloads page remains usable during a GitHub API outage.
  }
  return new Response(null, { status: 302, headers: { location, 'Cache-Control': 'public, max-age=60' } });
}
