export const WORK_CAPTURE_INPUT = 'tukido_work_capture';

export type WorkflowInputField = {
  key: string;
  label: string;
  description: string;
  kind: 'text' | 'choice' | 'file';
  required: boolean;
  accept?: {
    mediaTypes: string[];
    extensions: string[];
    /**
     * The DECLARED capability "a local folder may satisfy this input".
     *
     * Present and true, or absent. Nothing here reads the label or the
     * description, and nothing infers it from `.zip` being an accepted
     * extension — see `acceptsDirectorySnapshot`.
     */
    directorySnapshot?: boolean;
    mutable?: true;
  };
  options?: string[];
  cardinality: 'one' | 'many';
  order: number;
  /**
   * Setup questions this run input supersedes, by key.
   *
   * The declared, versioned answer to "is the saved `source_video` question the
   * same thing as the fresh `target_video_source` input?" — which the two
   * vocabularies otherwise have no way to express, so the Run-now form asked for
   * the raw video twice and let a months-old saved path compete with the fresh
   * one. Identity only; nothing here or on the server infers it from labels.
   */
  replaces?: string[];
  unit?: "seconds";
  accessKey?: string;
  freshEachRun?: true;
};

export type WorkflowInputContract = { version: 1; fields: WorkflowInputField[]; followUp?: WorkflowInputField[]; orderedIntervals?: Array<{start:string;end:string}> };
export type LocalInputStorageMode = 'local_range_capability' | 'managed_copy';
export type ArtifactBinding = {
  artifactId: string;
  sha256: string;
  displayName: string;
  mediaType?: string;
  durationHintMs?: number;
  /** Local display metadata — never serialized to the backend. */
  origin?: 'file' | 'directory-snapshot';
  /** Desktop's canonical local storage posture. `local_range_capability`
   * means the source drive remains authoritative and must stay available. */
  storageMode?: LocalInputStorageMode;
};
export type RunInputValue = ArtifactBinding | string | ArtifactBinding[] | string[];
export type RunInputBindings = Record<string, RunInputValue>;

export function orderedInputFields(contract: WorkflowInputContract | null): WorkflowInputField[] {
  return contract ? [...contract.fields].sort((a, b) => a.order - b.order) : [];
}

/**
 * Whether to offer this field a folder, from the contract's own declaration.
 *
 * A folder can only satisfy a typed file field by becoming an immutable ZIP
 * artifact, and whether that is MEANINGFUL is a fact about the agent that only
 * the contract author knows. Both available shortcuts are wrong, and both were
 * tried:
 *
 *   - PROSE. A description reading "folder path or ZIP" is copy. Rendering a
 *     folder button from it means the button vanishes the day someone rewords
 *     the sentence, and appears on every unrelated field whose author happened
 *     to use the word.
 *   - `.zip` ACCEPTANCE. "This field takes a ZIP" is a statement about a file
 *     format. A field that ingests an exported project archive from another
 *     tool accepts `.zip` and has no use for an arbitrary folder — freezing one
 *     produces a flawlessly verified artifact the agent cannot read.
 *
 * The backend refuses to normalize the capability onto an accept block that
 * would then reject `application/zip`, so this needs no second opinion about
 * whether the resulting snapshot would pass.
 */
export function acceptsDirectorySnapshot(field: WorkflowInputField): boolean {
  return field.kind === 'file' && field.accept?.directorySnapshot === true;
}

/**
 * Which setup questions this contract has taken ownership of.
 *
 * A field's own key counts: a run input and a setup question sharing a key are
 * the same identity by definition, and rendering both is the same defect wearing
 * a simpler disguise.
 */
export function supersededSetupKeys(contract: WorkflowInputContract | null): Set<string> {
  const keys = new Set<string>();
  for (const field of orderedInputFields(contract)) {
    keys.add(field.key);
    for (const replaced of field.replaces ?? []) keys.add(replaced);
  }
  return keys;
}

/**
 * The setup questions that are still genuinely the user's to answer once.
 *
 * These are PREFERENCES — b-roll density, aspect ratio, preferred engine, a
 * standing style note — reused on every run. What is left after this filter is
 * exactly what belongs in the saved-preferences section, and nothing in it can
 * be a second way to answer a question the Run Inputs section already asks.
 *
 * The server resolves the same thing against the version each user is pinned to
 * and no longer serves a superseded question at all. This runs anyway: a client
 * deployed ahead of that backend must not spend that window rendering the
 * duplicate, and a filter that depends on deploy order is not a contract.
 */
export function reusablePreferences<T extends { key: string }>(
  fields: T[],
  contract: WorkflowInputContract | null,
): T[] {
  const superseded = supersededSetupKeys(contract);
  return fields.filter((field) => !superseded.has(field.key));
}

// A multi-route playbook uses the same keyed fields in the installed version
// and in the immutable run request. A file is needed only on its file route.
export function playbookFileSelected(key: string, contract: WorkflowInputContract | null, bindings: RunInputBindings): boolean | null {
  const declared = contract?.fields.find(field=>field.key===key)?.accessKey;
  if (!declared && !/^playbook_files_[a-f0-9]{16}$/.test(key)) return null;
  const routeKey = declared || key.replace('playbook_files_', 'playbook_access_');
  if (!contract?.fields.some(field => field.key === routeKey && field.kind === 'choice')) return null;
  return bindings[routeKey] === 'Provided file';
}

export function timeInputIssue(contract:WorkflowInputContract|null, bindings:RunInputBindings) {
  for(const field of contract?.fields||[]){
    const raw=bindings[field.key];
    if(field.unit==='seconds' && raw && (typeof raw!=='string'||!/^\d+(?:\.\d+)?$/.test(raw.trim())||!Number.isFinite(Number(raw))))return {message:field.label+' requires a nonnegative time in seconds.'};
  }
  let previousEnd=0;
  for(const pair of contract?.orderedIntervals||[]){
    const start=bindings[pair.start],end=bindings[pair.end];
    if(!start||!end)continue;
    if(Number(start)<previousEnd||Number(end)<=Number(start))return {message:'Enter nonoverlapping intervals in order, with each end later than its start.'};
    previousEnd=Number(end);
  }
  return null;
}

export function missingRequiredInputs(
  contract: WorkflowInputContract | null,
  bindings: RunInputBindings,
): WorkflowInputField[] {
  return orderedInputFields(contract).filter((field) => {
    if (!(playbookFileSelected(field.key, contract, bindings) ?? field.required)) return false;
    const value = bindings[field.key];
    return value === undefined || value === null || (typeof value === 'string' && !value.trim())
      || (Array.isArray(value) && value.length === 0);
  });
}

export type RevisionAuthorityIssue = {
  code: 'revision_capsule_contract_missing' | 'revision_capsule_required' | 'revision_source_video_required';
  message: string;
};

/**
 * Cross-field revision safety shown before Run.  The backend enforces the same
 * pair at request birth; this copy exists so the person sees the missing action
 * before large files are hashed or a doomed request is submitted.
 */
export function revisionAuthorityIssue(
  contract: WorkflowInputContract | null,
  bindings: RunInputBindings,
  deferredKeys: ReadonlySet<string> = new Set(),
): RevisionAuthorityIssue | null {
  const selected = (key: string) => Object.prototype.hasOwnProperty.call(bindings, key) || deferredKeys.has(key);
  const sourceSelected = selected('revision_source_video');
  const capsuleSelected = selected('revision_capsule');
  if (!sourceSelected && !capsuleSelected) return null;
  if (capsuleSelected && !sourceSelected) return {
    code: 'revision_source_video_required',
    message: 'Choose the existing Master that this editable revision capsule produced.',
  };
  if (!orderedInputFields(contract).some((field) => field.key === 'revision_capsule')) return {
    code: 'revision_capsule_contract_missing',
    message: 'This Agent version cannot safely revise an existing Master. Activate an update that supports an editable revision capsule.',
  };
  if (!capsuleSelected) return {
    code: 'revision_capsule_required',
    message: 'Choose the editable project capsule that produced this Master. A rendered video alone cannot preserve its composition.',
  };
  return null;
}

/**
 * Name what a file field will actually take.
 *
 * An accept block is an INTERSECTION — a field declaring both extensions and
 * media types requires both. Naming only the extension would tell a user whose
 * correctly-suffixed file was refused to go and pick the same thing again.
 */
function describeAcceptedTypes(field: WorkflowInputField): string {
  const extensions = field.accept?.extensions ?? [];
  const mediaTypes = field.accept?.mediaTypes ?? [];
  if (extensions.length && mediaTypes.length) {
    return ` It needs a ${extensions.join(' or ')} file that is also ${mediaTypes.join(' or ')} — this one matched only one of the two.`;
  }
  if (extensions.length) return ` Choose a ${extensions.join(' or ')} file.`;
  if (mediaTypes.length) return ` It accepts ${mediaTypes.join(' or ')}.`;
  return '';
}

/**
 * Turn a Desktop `pickRunInput` failure code into something the user can act on.
 *
 * Every one of these used to be swallowed: the picker closed, no filename
 * appeared, Run stayed disabled, and nothing said why. An unexplained dead
 * button is indistinguishable from a broken product, so an unrecognised code
 * still produces a message — it names the code rather than saying nothing.
 */
export function describeInputPickerError(code: string | undefined, field: WorkflowInputField): string {
  switch (code) {
    case 'incompatible_file_type':
      return `That file isn't an accepted type for “${field.label}”.${describeAcceptedTypes(field)}`;
    case 'not_linked':
      return 'Tukido Desktop is not linked to your account yet. Sign in from the desktop app, then choose the file again.';
    case 'forbidden':
      return 'Tukido Desktop would not accept this page. Open the agent from the Tukido desktop app window and try again.';
    case 'registration_unavailable':
      return 'Could not reach Tukido to verify this file. Check your connection, then choose it again.';
    case 'registration_rejected':
      return 'Tukido rejected this file when verifying it. Choose it again, or pick a different file.';
    case 'registration_identity_mismatch':
      return 'This file’s verified identity did not match what Tukido recorded. Choose it again.';
    case 'source_changed_while_hashing':
      return 'The file changed while it was being verified. Make sure nothing is still writing to it, then choose it again.';
    case 'not_a_regular_file':
      return 'That is not a regular file. Choose a file rather than a folder, alias, or symlink.';
    case 'directory_not_accepted':
      return `“${field.label}” does not accept a folder snapshot. Choose one of its accepted files instead.`;
    case 'not_a_directory':
    case 'invalid_directory_selection':
      return 'That is not a selectable folder. Choose a real folder rather than an alias or symlink.';
    case 'directory_contains_symlink':
    case 'directory_contains_special_file':
      return 'That folder contains a symlink or unsupported special file. Remove it or create a ZIP yourself, then try again.';
    case 'directory_too_many_entries':
    case 'directory_too_large':
      return 'That folder is too large to attach safely. Create a smaller project folder or ZIP, then try again.';
    case 'directory_changed_while_snapshotting':
      return 'That folder changed while Tukido was packaging it. Stop any writes to it, then choose it again.';
    case 'directory_unreadable':
    case 'directory_unavailable':
      return 'Tukido could not read that folder. Check its permissions and choose it again.';
    case 'directory_snapshot_failed':
    case 'directory_source_read_short':
    case 'directory_snapshot_write_stalled':
      return 'Tukido could not create a verified ZIP snapshot of that folder. Check free disk space, then try again.';
    case 'desktop_folder_support_missing':
      return `This version of Tukido Desktop cannot attach a folder for “${field.label}”. Update Tukido Desktop, or choose a ZIP of the folder instead.`;
    case 'invalid_input_registration':
      return `Tukido Desktop could not register a file for “${field.label}”. Update the desktop app, then try again.`;
    default:
      return code
        ? `Could not attach this file (${code}). Choose it again, or pick a different file.`
        : 'Could not attach this file. Choose it again, or pick a different file.';
  }
}

/** Exactly what Desktop's `files:pickRunInput` resolves to. */
export type PickRunInputResult = {
  ok: boolean;
  canceled?: boolean;
  error?: string;
  inputSessionId?: string;
  artifactId?: string;
  sha256?: string;
  displayName?: string;
  mediaType?: string;
  durationHintMs?: number;
  /**
   * Where this artifact came from, as Desktop reports it. Local metadata: it
   * never reaches the backend (`serializeArtifactBindings` sends identity
   * only). It exists so the UI can say "frozen from a folder" instead of
   * leaving the user to wonder why their selection now ends in `.zip` — and so
   * a Desktop too old to freeze folders fails honestly rather than silently
   * returning whatever its file dialog produced.
   */
  origin?: 'file' | 'directory-snapshot';
  /** Canonical Desktop wire value. Unknown future values are ignored below
   * instead of being treated as either storage authority. */
  storageMode?: LocalInputStorageMode;
};

export type PickerOutcome =
  | { kind: 'canceled' }
  | { kind: 'failed'; message: string }
  | { kind: 'bound'; binding: ArtifactBinding; inputSessionId: string };

/**
 * Decide what a Desktop picker result means for one contract field.
 *
 * Three outcomes, and the difference between them is the whole bug:
 *  - `canceled` — the user dismissed the dialog. Change nothing, say nothing.
 *  - `failed`   — Desktop refused. Say why, and leave the field unbound.
 *  - `bound`    — a verified artifact, to be stored under `field.key`.
 *
 * Every failure used to collapse into "return", so a refused file and a cancel
 * looked identical: the picker closed and Run stayed disabled with no reason
 * given. An older Desktop reports a cancel as a bare `{ ok:false }` with no
 * code, so "no code" is read as a cancel and never as a silent failure.
 */
export function resolvePickerResult(
  result: PickRunInputResult | null | undefined,
  field: WorkflowInputField,
  requested: 'file' | 'directory' = 'file',
): PickerOutcome {
  if (!result?.ok) {
    if (result?.canceled === true || !result?.error) return { kind: 'canceled' };
    return { kind: 'failed', message: describeInputPickerError(result.error, field) };
  }
  // A success we cannot bind is a failure. Treating it as one is what stops
  // "the picker closed and nothing happened" from ever being the outcome again.
  if (!result.artifactId || !result.sha256 || !result.displayName || !result.inputSessionId) {
    return { kind: 'failed', message: describeInputPickerError('incomplete_registration', field) };
  }
  // A Desktop that predates folder support ignores `selection` entirely: it
  // opens its FILE dialog and returns a perfectly valid file artifact. Nothing
  // about that response says "I could not do what you asked", so accepting it
  // would bind whatever the user picked out of a dialog that contradicted the
  // button they clicked. The origin marker is the only honest signal, and its
  // ABSENCE is exactly the old-Desktop case.
  if (requested === 'directory' && result.origin !== 'directory-snapshot') {
    return { kind: 'failed', message: describeInputPickerError('desktop_folder_support_missing', field) };
  }
  return {
    kind: 'bound',
    inputSessionId: result.inputSessionId,
    binding: {
      artifactId: result.artifactId,
      sha256: result.sha256,
      displayName: result.displayName,
      ...(result.mediaType ? { mediaType: result.mediaType } : {}),
      ...(typeof result.durationHintMs === 'number' ? { durationHintMs: result.durationHintMs } : {}),
      ...(result.origin ? { origin: result.origin } : {}),
      ...(result.storageMode === 'local_range_capability' || result.storageMode === 'managed_copy'
        ? { storageMode: result.storageMode }
        : {}),
    },
  };
}

/** Store a freshly bound artifact under its own contract key — never by order. */
export function bindInputValue(
  previous: RunInputBindings,
  field: WorkflowInputField,
  binding: ArtifactBinding,
): RunInputBindings {
  if (field.cardinality !== 'many') return { ...previous, [field.key]: binding };
  const current = previous[field.key];
  const list = Array.isArray(current)
    ? current.filter((value): value is ArtifactBinding => typeof value === 'object')
    : [];
  return { ...previous, [field.key]: [...list, binding] };
}

export function serializeArtifactBindings(bindings: RunInputBindings): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(bindings)) {
    if (typeof value === 'string') result[key] = value;
    else if (Array.isArray(value)) result[key] = value.map((entry) => typeof entry === 'string'
      ? entry
      : { artifactId: entry.artifactId, sha256: entry.sha256 });
    else result[key] = { artifactId: value.artifactId, sha256: value.sha256 };
  }
  return result;
}
