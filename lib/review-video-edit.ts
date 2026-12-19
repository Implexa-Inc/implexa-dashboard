import type { ReviewArtifact } from './review';
import { isValidatedVideoOutput } from './generation-entry-eligibility.ts';
import { MAX_TIME_MS } from './review-anchor.ts';

export type VideoEditLink = { reference: string; ownerId: string; runId: string; artifactId: string };
type Request = Omit<VideoEditLink, 'artifactId'> & { artifacts: {id: string; sha256: string}[] };
type Desktop = { readVideoEditDraft?: (request: Request) => Promise<unknown> };
export type VideoEdit = { correction: string; atMs: number | null };

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// The MP4 alone isn't unique across edits. Desktop checks the entire delivered
// set, including the project. Never send file paths or fall back to a partial set.
export function videoEditRequest(link: VideoEditLink, files: ReviewArtifact[]): Request | null {
  const { reference, ownerId, runId, artifactId } = link;
  if (!/^td_[A-HJ-NP-Z2-9]{12}$/.test(reference) || ![ownerId, runId, artifactId].every(id => uuid.test(id))) return null;
  const artifacts: Request['artifacts'] = [];
  let video = false;
  for (const file of files) {
    if (file.role !== 'final_output' || file.status !== 'validated') continue;
    if (file.runId !== runId || !uuid.test(file.id) || !file.sha256 || !/^[a-f0-9]{64}$/.test(file.sha256)
      || artifacts.some(a => a.id === file.id)) return null;
    if (file.id === artifactId) video = isValidatedVideoOutput(file);
    artifacts.push({ id: file.id, sha256: file.sha256 });
  }
  artifacts.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return video ? { reference, ownerId, runId, artifacts } : null;
}

export async function readVideoEdit(request: Request, artifactId: string): Promise<VideoEdit | null> {
  try {
    const desktop = (window as Window & { implexaDesktop?: Desktop }).implexaDesktop;
    const result = await desktop?.readVideoEditDraft?.(request);
    if (!result || typeof result !== 'object') return null;
    const { ok, artifactId: returnedId, correction, atMs } = result as Record<string, unknown>;
    if (ok !== true || returnedId !== artifactId || typeof correction !== 'string'
      || !correction.trim() || correction.length > 1000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(correction)
      || (atMs !== null && (typeof atMs !== 'number' || !Number.isInteger(atMs) || atMs < 0 || atMs > MAX_TIME_MS))) return null;
    return { correction, atMs };
  } catch {
    // IPC errors may contain private text. Never forward them to logs or the UI.
    return null;
  }
}
