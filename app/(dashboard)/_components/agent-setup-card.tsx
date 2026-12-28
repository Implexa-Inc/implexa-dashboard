'use client';

/**
 * <AgentSetupCard /> — the agent's config interview, in the dashboard.
 *
 * Generated agents declare user-specific questions (config_schema): "which Drive
 * folder?", "how aggressive a cut?". The agent used to ask these interactively
 * in Claude Code, which stalls an unattended run. Answer them HERE instead;
 * apply_workflow injects the saved answers, and Run now also threads them into
 * the prefilled prompt — so the agent runs without stopping to ask.
 *
 * Self-fetches GET /api/v2/agents/:slug/setup and saves via POST. Renders
 * the standalone private notes editor on the Setup tab even without questions.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import SetupChoiceField from './setup-choice-field';
import { setAgentNoteDraft } from '@/lib/agent-note-draft';

type Field = {
  key: string; question: string; kind: 'text' | 'choice' | 'file'; options?: string[];
  /** A PREFERENCE — never blocks a run. */
  optional?: boolean;
  /** Used when the user doesn't answer. Its presence implies optional. */
  default?: string | null;
};

// The desktop app exposes a native file picker; a plain browser cannot read a
// local path, so a 'file' question degrades to a path field there.
type DesktopBridge = { pickFile?: (opts?: { accept?: string }) => Promise<{ ok: boolean; path?: string }> };
function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as { implexaDesktop?: DesktopBridge }).implexaDesktop;
  return b && typeof b.pickFile === 'function' ? b : null;
}

// Questions we can pre-fill from system context, so the user starts from a
// sensible default instead of a blank field (always editable).
function isEmailQ(f: Field): boolean {
  return /e-?mail/i.test(`${f.question} ${f.key}`);
}
function isTimezoneQ(f: Field): boolean {
  return /time\s?-?zone|\btz\b/i.test(`${f.question} ${f.key}`);
}
// The suggested default for a field from the browser context. '' = no suggestion.
function suggestedDefault(f: Field, ctx: { email: string; timezone: string }): string {
  if (isEmailQ(f)) return ctx.email;
  if (isTimezoneQ(f)) return ctx.timezone;
  return '';
}
function defaultHint(f: Field): string | null {
  if (isEmailQ(f)) return 'Defaulted to your login email — edit if it should go somewhere else.';
  if (isTimezoneQ(f)) return 'Detected from your system — edit if it should report on a different timezone.';
  return null;
}
type Setup = {
  schema: Field[];
  answers: Record<string, string>;
  /** The user's saved free-text standing note for this agent. Honored every run. */
  note?: string;
  missing: Field[];
  complete: boolean;
  needs_setup: boolean;
  /** Required-only — the run gate. Absent on an older backend. */
  ready_to_run?: boolean;
};

export default function AgentSetupCard({
  slug,
  source = 'generated',
  onSaved, chatAnswers, chatInputs, reviewVersion, editPrivateNote = false,
}: {
  slug: string;
  source?: string;
  /** Parent checklist/CTA state depends on these answers; let it refresh too. */
  onSaved?: () => void;
  chatAnswers?: Record<string,string>;
  chatInputs?: Record<string,string|string[]>;
  reviewVersion?: string;
  editPrivateNote?: boolean;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  // The agent's standing free-text note (saved; honored on every run).
  const [addition, setAddition] = useState('');
  const [noteValue, setNoteValue] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Brief highlight when Run surfaces the questions, so the eye lands here.
  const [flash, setFlash] = useState(false);
  const [inDesktop, setInDesktop] = useState(false);
  useEffect(() => { setInDesktop(!!desktopBridge()); }, []);
  useEffect(() => {
    const onFlash = () => { setFlash(true); setTimeout(() => setFlash(false), 1800); };
    window.addEventListener('implexa-flash-setup', onFlash);
    return () => window.removeEventListener('implexa-flash-setup', onFlash);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await callBackend(`/api/v2/agents/${encodeURIComponent(slug)}/setup?source=${encodeURIComponent(source)}`, { jwt: session?.access_token });
        if (cancelled) return;
        const s = res as Setup;
        setSetup(s);
        setNoteValue(s.note || '');
        setAgentNoteDraft(slug, s.note || ''); // seed the shared draft from the saved note
        const a = { ...(s.answers || {}) };
        // Pre-fill unanswered questions we can infer from the browser (login
        // email, system timezone), editable, so the user starts from a sensible
        // default instead of a blank field. Never overrides a saved answer.
        const ctx = {
          email: session?.user?.email || '',
          timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })(),
        };
        for (const f of s.schema) {
          if ((a[f.key] ?? '').toString().trim()) continue;
          const def = suggestedDefault(f, ctx);
          if (!def) continue;
          if (f.kind === 'text') a[f.key] = def;
          else if (f.kind === 'choice' && (f.options || []).includes(def)) a[f.key] = def; // pre-select if it's an option
        }
        for (const f of s.schema) {
          // Some legacy required questions share a key with the run contract.
          // Only offer a missing answer. Never replace an existing default with
          // a one-time override or turn a file selection into a saved path.
          if (f.kind === 'file') continue;
          if (chatAnswers && Object.hasOwn(chatAnswers,f.key)) a[f.key] = chatAnswers[f.key];
          const input = chatInputs?.[f.key];
          if (typeof input === 'string' && !a[f.key] && !f.optional) a[f.key] = input;
        }
        setValues(a);
        // (Other-mode is now derived inside SetupChoiceField from the value
        // itself — a saved answer that is not one of the presets IS a custom
        // value — so there is no separate otherMode state to seed here.)
      } catch {
        if (!cancelled) setError('Agent setup could not be loaded.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [slug, source]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!loading && !setup && error) return <p role="alert">{error}</p>;
  if (loading || !setup) return reviewVersion ? <p role="status">Checking your notes…</p> : null;
  if (reviewVersion) {
    const previous = setup.note || '';
    const text = addition.trim();
    const next = previous ? previous + '\n' + text : text;
    const duplicate = previous.split('\n').includes(text);
    const allowed = text && !duplicate && next.length <= 2000 && !saving;
    return <section className="card max-w-2xl mb-5 space-y-3">
      <h2 className="text-base font-semibold">Remember for my runs</h2>
      <p className="text-reading text-ink-400">This adds a private standing note for future runs of this agent, including later versions. It won’t change the delivered file or teach other users.</p>
      {previous && <details><summary>Current notes</summary><p className="whitespace-pre-wrap break-words">{previous}</p></details>}
      <label className="block">Preference to add
        <textarea rows={3} value={addition} disabled={saving}
          className="block mt-2 w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-reading"
          placeholder="Paste the suggestion from chat or write it here."
          onChange={e => {setAddition(e.target.value);setSaved(false);setError(null);}} />
      </label>
      {text && duplicate && <p role="status">That note is already here.</p>}
      {next.length > 2000 && <p role="alert">Shorten your notes to 2,000 characters in total.</p>}
      <button type="button" className="btn-primary" disabled={!allowed} onClick={() => save()}>{
        saving ? 'Saving…' : 'Save private note'
      }</button>
      {saved && <p role="status">Saved in your notes for this agent.</p>}
      {error && <p role="alert">{error}</p>}
    </section>;
  }
  const noteOnly = setup.schema.length === 0;
  if (noteOnly && !editPrivateNote) return null;
  const loadedNote = setup.note;
  if (noteOnly && typeof loadedNote !== 'string') return <p role="alert">Could not load your private notes.</p>;
  const canSaveNote = !noteOnly || (noteValue.trim() !== loadedNote && noteValue.length <= 2000);

  async function save() {
    setSaving(true); setError(null); setSaved(false);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (reviewVersion) {
        const previous = setup?.note || '';
        const text = addition.trim();
        const expected = previous ? previous + '\n' + text : text;
        const receipt = await callBackend(`/api/v2/agents/${encodeURIComponent(slug)}/setup`, {
          jwt:session?.access_token, method:'POST',
          body:{source,appendNote:{versionId:reviewVersion, previous, text}},
        }) as {ok?: boolean;note?: string};
        if (receipt?.ok !== true || receipt.note !== expected) throw Error('Save unconfirmed');
        setSetup(current => current && {...current,note:expected});
        setAgentNoteDraft(slug,expected);
        setAddition('');
        setSaved(true);
        return;
      }
      const url = `/api/v2/agents/${encodeURIComponent(slug)}/setup`;
      const jwt = session?.access_token;
      if (noteOnly) {
        if (!canSaveNote) return;
        const latest = await callBackend(`${url}?source=${encodeURIComponent(source)}`, { jwt }) as Setup;
        if (latest?.note !== loadedNote) throw Error('Your notes changed. Reload before editing them.');
      }
      const answers = { ...(noteOnly ? {} : values), __agent_note: noteValue.trim() };
      const res = await callBackend(url, {jwt, method:'POST', body:{answers, source}});
      if (noteOnly && (res as Setup)?.note !== answers.__agent_note)
        throw Error('Save unconfirmed. Reload to check your private notes.');
      setSetup(res as Setup);
      setNoteValue((res as Setup).note || '');
      setAgentNoteDraft(slug, (res as Setup).note || ''); // draft now matches the saved note
      setSaved(true);
      onSaved?.();
      // The Run/Activate CTA usually lives beside this card and reads
      // server-computed readiness (`blockingQuestions`, `readyToRun`). The card
      // can update itself to "✓ all set" from the POST response, but siblings
      // keep stale props until the route refreshes. Make the card self-refresh
      // so every placement flips "Answer N questions" → "Run now" immediately,
      // even if a future parent forgets to pass `onSaved`.
      router.refresh();
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setError(reviewVersion ? 'Save unconfirmed. Check the current version and notes before trying again.'
        : e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  // REQUIRED-ONLY SAVE GATE. This used to demand every declared field, which
  // made optional preferences effectively required: a user could answer all the
  // real questions, leave one preference blank, and be unable to save at all —
  // so Run stayed blocked on answers they HAD given. That defeated the entire
  // point of splitting the tiers.
  const isOptional = (f: Field) => !!f.optional || (f.default !== undefined && f.default !== null && f.default !== '');
  const requiredFields = setup.schema.filter((f) => !isOptional(f));
  const optionalFields = setup.schema.filter(isOptional);
  const filled = (f: Field) => (values[f.key] ?? '').toString().trim() !== '';
  const allFilled = requiredFields.every(filled);
  const inputCls = 'w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none';

  async function chooseFile(key: string) {
    const b = desktopBridge();
    if (!b?.pickFile) return;
    try {
      const r = await b.pickFile();
      if (r?.ok && r.path) setValues((v) => ({ ...v, [key]: r.path as string }));
    } catch { /* user cancelled / picker unavailable */ }
  }

  return (
    <div className={`card max-w-2xl transition-shadow ${flash ? 'ring-2 ring-amber-500/70 ring-offset-2 ring-offset-ink-950' : ''}`}>
      <div className="flex items-start justify-between gap-3 mb-1">
        <h2 className="text-base font-semibold text-ink-50">{requiredFields.length?'Questions this agent needs answered':'Your preferences'}</h2>
        {setup.needs_setup
          ? <span className="flex-none text-secondary uppercase tracking-wide px-1.5 py-0.5 rounded border border-amber-500/50 text-state-needs">{setup.missing.length} to answer</span>
          : requiredFields.length ? <span className="flex-none text-secondary text-state-ok">✓ all set</span> : <span className="text-secondary text-ink-400">Optional</span>}
      </div>
      <p className="text-secondary text-ink-400 mb-4 leading-snug">
        {requiredFields.length?'Answer once so the agent has what it needs for future runs.':'Remembered for next time.'}
      </p>

      <div className="space-y-4">
        {[...requiredFields, ...optionalFields].map((f, i) => (
          <div
            key={f.key}
            data-setup-required={isOptional(f) ? 'false' : 'true'}
            data-setup-missing={filled(f) ? 'false' : 'true'}
          >
            {/* One visible break between "must answer" and "can tune". Without it
                the tiers exist only in the data and the user still reads every
                field as mandatory. */}
            {requiredFields.length > 0 && i === requiredFields.length && optionalFields.length > 0 && (
              <div className="pt-2 mb-3 border-t border-ink-800">
                <div className="text-secondary font-semibold uppercase tracking-wide text-ink-500 mt-3">Optional preferences</div>
                <p className="text-secondary text-ink-500 mt-0.5">
                  These never block a run — leave them and the agent uses a sensible default.
                </p>
              </div>
            )}
            <label className="block text-ui text-ink-200 mb-1.5">
              {f.question}
              <span className={isOptional(f)
                ? 'ml-1.5 text-secondary text-ink-500'
                : 'ml-1.5 text-secondary text-state-needs'}
              >
                {isOptional(f) ? 'optional' : 'required'}
              </span>
            </label>
            {f.kind === 'choice' && f.options && f.options.length > 0 ? (
              // Shared with the pre-Run dialog (agent-actions) so the two can't
              // diverge — the divergence was the bug: this card had Other, that
              // one didn't, and the run overwrote the saved Other answer.
              <SetupChoiceField
                value={values[f.key] ?? ''}
                options={f.options}
                allowOther={!/^playbook_access_[a-f0-9]{16}$/.test(f.key)}
                onChange={(next) => setValues((v) => ({ ...v, [f.key]: next }))}
                ariaLabel={f.question}
                selectClassName={inputCls}
                inputClassName={inputCls}
              />
            ) : f.kind === 'file' ? (
              // File input: in the desktop app, a native picker captures the
              // absolute path (like Claude's own file picker). In a plain browser
              // we cannot read local paths, so accept a typed path and tell the
              // user it's attached when it runs in Claude.
              <div className="space-y-1.5">
                {inDesktop && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => chooseFile(f.key)}
                      className="btn-outline text-ui px-3 py-1.5"
                    >
                      Choose file…
                    </button>
                    {values[f.key] ? (
                      <span className="text-micro text-ink-300 font-mono truncate max-w-[18rem]" title={values[f.key]}>
                        {values[f.key].split('/').pop()}
                      </span>
                    ) : (
                      <span className="text-secondary text-ink-500">No file chosen</span>
                    )}
                  </div>
                )}
                <input
                  type="text"
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  placeholder={inDesktop ? 'Or paste a file path' : '/path/to/your/file (you can also attach it in Claude)'}
                  className={inputCls + ' font-mono text-ui'}
                />
                {!inDesktop && (
                  <p className="text-reading text-ink-500">
                    In your browser you can paste a path here; the file itself is attached when the agent runs in your Claude.
                  </p>
                )}
              </div>
            ) : (
              <>
                <input
                  type="text"
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  placeholder={isEmailQ(f) ? 'you@example.com' : isTimezoneQ(f) ? 'e.g. America/New_York' : 'Type your answer'}
                  className={inputCls}
                />
                {defaultHint(f) && !(setup.answers[f.key] ?? '').toString().trim() && (
                  <p className="text-reading text-ink-500 mt-1">{defaultHint(f)}</p>
                )}
              </>
            )}
            {/* The two escapes a preference needs, so a blank field is a DECISION
                the user made rather than an unfinished form staring at them.
                Neither affects whether the agent can run. */}
            {isOptional(f) && !filled(f) && (
              <div className="flex items-center gap-3 mt-1.5">
                {f.default ? (
                  <button
                    type="button"
                    onClick={() => setValues((v) => ({ ...v, [f.key]: String(f.default) }))}
                    className="text-ui text-action-accent hover:underline"
                  >
                    Use default ({f.default})
                  </button>
                ) : (
                  <span className="text-secondary text-ink-500">The agent will decide this itself.</span>
                )}
                <span className="text-secondary text-ink-500">Skipping is fine — it won’t block a run.</span>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-5">
        <label className="block text-ui font-medium text-ink-100 mb-1">
          Notes for this agent <span className="text-ink-500 font-normal">(optional)</span>
        </label>
        <p className="text-reading text-ink-400 mb-2 ">
          Standing instructions honored on <strong>every</strong> run (tone, things to avoid, what to emphasize). You can also tweak this in the Run-now pop-up.
        </p>
        <textarea
          aria-label="Notes for this agent"
          disabled={saving}
          value={noteValue}
          // Mirror the live (possibly unsaved) note into the shared draft so the
          // Run-now pop-up shows it even if the user clicks Run before Save.
          onChange={(e) => { setSaved(false); setError(null); setNoteValue(e.target.value); setAgentNoteDraft(slug, e.target.value); }}
          rows={noteOnly ? 7 : 3}
          placeholder="e.g. keep the b-roll punchy; never use stock-looking footage; aim for under 30s"
          className={inputCls + ' resize-y'}
        />
      </div>

      <div className="mt-5 flex items-center gap-3">
        {noteOnly && noteValue.length > 2000 && <span role="alert">Shorten your notes to 2,000 characters.</span>}
        <button
          type="button"
          onClick={save}
          disabled={saving || !allFilled || !canSaveNote}
          className={saving || !allFilled || !canSaveNote ? 'btn-outline text-ui px-4 py-2 opacity-50 cursor-not-allowed' : 'btn-success text-ui px-4 py-2'}
          title={noteOnly ? 'Save private notes' : allFilled ? 'Save these answers' : 'Answer the required questions first'}
        >
          {saving ? 'Saving…' : noteOnly ? 'Save private notes' : 'Save answers'}
        </button>
        {saved && <span className="text-secondary text-state-ok">✓ Saved. The agent will use these on its next run.</span>}
        {error && <span className="text-secondary text-state-fail">{error}</span>}
      </div>
    </div>
  );
}
