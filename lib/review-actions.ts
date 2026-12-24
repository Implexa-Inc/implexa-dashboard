/**
 * lib/review-actions.ts — the Review write-path allowlist.
 *
 * PURE ON PURPOSE. The mapping from a client action to exactly one upstream call is
 * the security boundary of the write path — an open `[...path]` proxy carrying the
 * user's JWT would let any client-side bug reach an arbitrary backend endpoint as that
 * user. Keeping it free of next/server means every branch is executable in a test
 * instead of being asserted by reading the file.
 */

export type Upstream = { path: string; method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown };

/**
 * The backend's own bound, not ours.
 *
 * `REVISION_NOTE_MAX` in implexa-backend@8c0f71d `src/lib/review-submission.js`, applied
 * AFTER `.trim()`. Duplicated here because the client must refuse the same input the
 * server would; if the two ever disagree the server wins and the user sees its refusal.
 */
export const REVISION_NOTE_MAX = 2000;
export const PATTERN_RULE_MAX = 2000;
export const PATTERN_SOURCE_MIN = 2;
export const PATTERN_SOURCE_MAX = 100;
export const PATTERN_ARTIFACT_MAX = 50;

export type ReviewPatternApplication = {
  rule: string;
  sourceIssueIds: string[];
  targetArtifactIds: string[];
  scope: 'full_artifact' | 'after_last_explicit_issue';
  confirmedByUser: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v.trim()) ? v.trim() : null);

function uuidList(value: unknown, min: number, max: number): string[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > max) return null;
  const values = value.map(id);
  if (values.some((value) => !value)) return null;
  const out = values as string[];
  return new Set(out.map((value) => value.toLowerCase())).size === out.length ? out : null;
}

/**
 * Parse the untrusted synthesis response before it reaches component state. The
 * server remains authoritative, but the browser must not render or later submit an
 * object whose scope or evidence identities differ from the exact selection the
 * reviewer made.
 */
export function parsePatternCandidate(
  raw: unknown,
  expected: { sourceIssueIds: string[]; targetArtifactIds: string[] },
): ReviewPatternApplication | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const exactKeys = ['confirmedByUser', 'rule', 'scope', 'sourceIssueIds', 'targetArtifactIds'];
  if (Object.keys(value).sort().join('|') !== exactKeys.join('|')) return null;
  if (value.confirmedByUser !== false) return null;
  const rule = typeof value.rule === 'string' ? value.rule.trim() : '';
  const sources = uuidList(value.sourceIssueIds, PATTERN_SOURCE_MIN, PATTERN_SOURCE_MAX);
  const targets = uuidList(value.targetArtifactIds, 1, PATTERN_ARTIFACT_MAX);
  if (!rule || rule.length > PATTERN_RULE_MAX || !sources || !targets
      || (value.scope !== 'full_artifact' && value.scope !== 'after_last_explicit_issue')) return null;
  const canonical = (values: string[]) => values.map((entry) => entry.toLowerCase()).sort().join('|');
  if (canonical(sources) !== canonical(expected.sourceIssueIds)
      || canonical(targets) !== canonical(expected.targetArtifactIds)) return null;
  return {
    rule,
    sourceIssueIds: sources,
    targetArtifactIds: targets,
    scope: value.scope,
    confirmedByUser: false,
  };
}

function confirmedPattern(raw: unknown): ReviewPatternApplication | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const exactKeys = ['confirmedByUser', 'rule', 'scope', 'sourceIssueIds', 'targetArtifactIds'];
  if (Object.keys(value).sort().join('|') !== exactKeys.join('|') || value.confirmedByUser !== true) return null;
  const rule = typeof value.rule === 'string' ? value.rule.trim() : '';
  const sources = uuidList(value.sourceIssueIds, PATTERN_SOURCE_MIN, PATTERN_SOURCE_MAX);
  const targets = uuidList(value.targetArtifactIds, 1, PATTERN_ARTIFACT_MAX);
  if (!rule || rule.length > PATTERN_RULE_MAX || !sources || !targets
      || (value.scope !== 'full_artifact' && value.scope !== 'after_last_explicit_issue')) return null;
  return {
    rule,
    sourceIssueIds: sources,
    targetArtifactIds: targets,
    scope: value.scope,
    confirmedByUser: true,
  };
}

/**
 * Map an action to its single upstream call. Returns a string on refusal so the
 * client gets a real reason instead of a generic 400.
 */
export function resolveReviewAction(action: string, b: Record<string, unknown>): Upstream | string {
  switch (action) {
    case 'ensure_session': {
      const runId = id(b.runId);
      if (!runId) return 'A valid runId is required.';
      const artifactId = id(b.artifactId);
      return {
        path: `/api/v2/review/runs/${runId}/session`, method: 'POST',
        body: { ...(artifactId ? { artifactId } : {}), ...(b.recoveredFeedback === true ? { recoveredFeedback: true } : {}) },
      };
    }
    case 'create_issue': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      return {
        path: `/api/v2/review/sessions/${sessionId}/issues`, method: 'POST',
        // `anchor` is forwarded verbatim to the backend's typed validator. There is
        // deliberately no "any JSON is fine" shortcut on either side.
        body: { artifactId: id(b.artifactId), kind: b.kind, anchor: b.anchor, body: b.body,
          ...(b.purpose === 'training' || b.purpose === 'recovered_feedback' ? { purpose: b.purpose } : {}) },
      };
    }
    case 'update_issue': {
      const issueId = id(b.issueId);
      if (!issueId) return 'A valid issueId is required.';
      const patch: Record<string, unknown> = {};
      if (b.kind !== undefined) patch.kind = b.kind;
      if (b.anchor !== undefined) patch.anchor = b.anchor;
      if (b.body !== undefined) patch.body = b.body;
      return { path: `/api/v2/review/issues/${issueId}`, method: 'PATCH', body: patch };
    }
    case 'dismiss_issue': {
      const issueId = id(b.issueId);
      if (!issueId) return 'A valid issueId is required.';
      return { path: `/api/v2/review/issues/${issueId}`, method: 'DELETE' };
    }
    case 'request_evidence': {
      // Ask the backend for an annotated frame of the issue's CURRENT anchor. The
      // server rebinds identity from the durable row — nothing else rides in the body,
      // so there is nothing here a compromised client could redirect.
      const issueId = id(b.issueId);
      if (!issueId) return 'A valid issueId is required.';
      return { path: `/api/v2/review/issues/${issueId}/evidence`, method: 'POST', body: {} };
    }
    case 'evidence_status': {
      // The polling read while Submit waits on validated captures. Read-only.
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      return { path: `/api/v2/review/sessions/${sessionId}/evidence`, method: 'GET' };
    }
    case 'continuation_status': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      return { path: `/api/v2/review/sessions/${sessionId}/continuation`, method: 'GET' };
    }
    case 'amend_failed_revision': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      return { path: `/api/v2/review/sessions/${sessionId}/amend-failed`, method: 'POST', body: {} };
    }
    case 'add_feedback': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      return { path: `/api/v2/review/sessions/${sessionId}/add-feedback`, method: 'POST', body: {} };
    }
    case 'resolve_issues': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      if (!Array.isArray(b.issueIds) || b.issueIds.length < 1 || b.issueIds.length > 500) {
        return 'Choose between 1 and 500 issues to resolve.';
      }
      const issueIds = b.issueIds.map(id);
      if (issueIds.some((issueId) => !issueId) || new Set(issueIds).size !== issueIds.length) {
        return 'Every issueId must be a unique valid UUID.';
      }
      return {
        path: `/api/v2/review/sessions/${sessionId}/issues/resolve`, method: 'POST',
        body: { issueIds },
      };
    }
    case 'pattern_candidate': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      if (!Array.isArray(b.sourceIssueIds) || b.sourceIssueIds.length < 2 || b.sourceIssueIds.length > 100) {
        return 'Choose between 2 and 100 repeated issues.';
      }
      const sourceIssueIds = b.sourceIssueIds.map(id);
      if (sourceIssueIds.some((issueId) => !issueId) || new Set(sourceIssueIds).size !== sourceIssueIds.length) {
        return 'Every pattern source issue must be a unique valid UUID.';
      }
      return {
        path: `/api/v2/review/sessions/${sessionId}/pattern-candidate`, method: 'POST',
        body: { sourceIssueIds },
      };
    }
    case 'submit': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      if (b.recoveredExport === true) return {
        path: `/api/v2/review/sessions/${sessionId}/submit`, method: 'POST',
        body: { recoveredExport: true },
      };
      // THE REVISION NOTE, under the backend's own field name and bounds — read from
      // implexa-backend@8c0f71d, src/lib/review-submission.js: the request body key is
      // `revisionNote`, it must be a string, it is `.trim()`ed, an empty result becomes
      // null, and REVISION_NOTE_MAX is 2000 measured AFTER the trim.
      //
      // Mirrored here rather than left to the server so an over-long note is refused
      // before a round trip — and, more importantly, so the note that travels is
      // byte-identical to the one the server will store. Sending untrimmed text would
      // make the reviewer's copy and the persisted copy differ by whitespace.
      const raw = b.revisionNote;
      if (raw !== undefined && raw !== null && typeof raw !== 'string') {
        return 'The revision note must be text.';
      }
      const note = typeof raw === 'string' ? raw.trim() : '';
      if (note.length > REVISION_NOTE_MAX) {
        return `Keep the revision note to ${REVISION_NOTE_MAX} characters or fewer.`;
      }
      const revisionMode = b.revisionMode === 'selected_files' ? 'selected_files' : 'inherit';
      if (b.revisionMode !== undefined && b.revisionMode !== 'inherit' && b.revisionMode !== 'selected_files') {
        return 'Choose a valid revision source mode.';
      }
      const patternApplication = b.patternApplication === undefined || b.patternApplication === null
        ? null
        : confirmedPattern(b.patternApplication);
      if (b.patternApplication !== undefined && b.patternApplication !== null && !patternApplication) {
        return 'Review and explicitly confirm a valid run-local pattern before submitting.';
      }
      // Idempotent upstream: a double click, a retry, or a crashed attempt all
      // converge on the SAME continuation. The client must not try to dedupe.
      return {
        path: `/api/v2/review/sessions/${sessionId}/submit`, method: 'POST',
        // Explicit null rather than an absent key: the backend reads
        // `typeof req.body.revisionNote === 'string' ? … : null`, so both are accepted,
        // and stating it makes "no note" a decision rather than an omission.
        body: {
          revisionNote: note.length ? note : null,
          revisionMode,
          ...(patternApplication ? { patternApplication } : {}),
        },
      };
    }
    case 'accept': {
      const sessionId = id(b.sessionId);
      if (!sessionId) return 'A valid sessionId is required.';
      if (b.expectedArtifactId != null && !id(b.expectedArtifactId)) return 'A valid expectedArtifactId is required.';
      return {
        path: `/api/v2/review/sessions/${sessionId}/accept`, method: 'POST',
        // STRICTLY boolean true. Forwarding a truthy string would let a UI slip
        // silently discard written feedback.
        body: {
          discardOpenIssues: b.discardOpenIssues === true,
          ...(b.expectedArtifactId === undefined ? {} : { expectedArtifactId: b.expectedArtifactId }),
        },
      };
    }
    default:
      return 'Unknown review action.';
  }
}
