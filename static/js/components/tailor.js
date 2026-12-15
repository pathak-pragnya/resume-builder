import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api.js';
import { html } from '../html.js';
import { hydrateResume } from '../model.js';
import { projectSections, rankProjects, tailorResume, writeDrafts } from '../tailor.js';
import { ModelSettings } from './model-settings.js';
import { instructions, modelRanking, sourceData } from '../chatgpt.js';
import { downloadBlob, usePersistentState } from '../util.js';

const toggle = (ids, id) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];

export function TailorPanel({ active, doc, defaults, replace, manual }) {
  const [settings, setSettings] = usePersistentState('rb.chatgpt', { online: true, model: '', custom: {} });
  const [connection, setConnection] = useState(null);
  const [accepted, setAccepted] = useState([]);
  const [master, setMaster] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sectionIds, setSectionIds] = useState([]);
  const [jd, setJd] = useState('');
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [selected, setSelected] = useState([]);
  const [additions, setAdditions] = useState([]);
  const [destinations, setDestinations] = useState({});
  const [declined, setDeclined] = useState([]);
  const [notice, setNotice] = useState('');

  const source = master || doc;
  const sections = projectSections(source);
  const defaultSections = (resume) => projectSections(resume)
    .filter((s) => /project|portfolio|research/i.test(s.title)).map((s) => s.id);
  const refresh = async () => {
    setConnection(null);
    try {
      setConnection(await api.chatgptStatus());
    } catch (err) {
      setConnection({ connected: false, message: err.message });
    }
  };
  useEffect(() => {
    if (active && settings.online && !connection) refresh();
  }, [active, settings.online]);

  const load = async () => {
    setError('');
    try {
      const { resume } = await api.loadMaster();
      const saved = resume && hydrateResume(resume, defaults);
      setMaster(saved);
      if (saved) setSectionIds(defaultSections(saved));
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    if (active && master === undefined && !error) load();
  }, [active]);
  useEffect(() => {
    if (master === null) setSectionIds(defaultSections(doc));
  }, [master, doc]);

  const clear = () => {
    setAnalysis(null);
    setNotice('');
  };
  const save = async () => {
    if (master && !window.confirm('Replace the saved master with the current editor content and design? This cannot be undone.')) return false;
    setBusy(true);
    setError('');
    try {
      await api.saveMaster(doc, !!master);
      if (master) setSectionIds(defaultSections(doc));
      setMaster(doc);
      clear();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const analyze = async () => {
    if (!master && !(await save())) return;
    setBusy(true);
    setError('');
    try {
      const local = rankProjects(source, jd, sectionIds);
      const model = settings.model.trim();
      const prompt = instructions('analysis', settings.custom);
      const ai = settings.online ? await api.chatgpt({
        task: 'analysis', model, instructions: prompt,
        data: sourceData(source, jd, sectionIds),
      }) : null;
      const ranking = ai ? modelRanking(local, ai.ranking) : local;
      const count = ranking.filter((r) => !r.hidden).length;
      setSelected(ranking.slice(0, count).map((r) => r.id));
      setAdditions([]);
      setDeclined([]);
      setAccepted([]);
      setDestinations({});
      setAnalysis({ ranking, jd, sectionIds, ai, model, prompt });
      setNotice('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const result = useMemo(() => {
    if (!analysis) return null;
    const included = analysis.ranking.filter((r) => selected.includes(r.id)).map((r) => r.id);
    return tailorResume(source, { ...analysis, selected: included, additions, destinations, declined, accepted });
  }, [analysis, selected, additions, destinations, declined, accepted, source]);

  const rewrites = result?.changes.filter((c) => c.ai) || [];
  const otherEdits = result?.changes.filter((c) => !c.ai) || [];
  const outdated = analysis?.ai && (settings.model.trim() !== analysis.model ||
    instructions('analysis', settings.custom) !== analysis.prompt);
  const apply = (restore) => {
    const message = restore ? 'Restore all content and design from the saved master?' :
      'Replace editor content with the tailored copy of the master? Your current global design will be kept.';
    if (!window.confirm(message + ' You can undo this.')) return;
    replace(restore ? master : { ...result.resume, layout: doc.layout });
    setNotice(restore ? 'Master restored in the editor.' : 'Tailored copy applied. The saved master is unchanged.');
  };

  return html`
    <div class=${`tab-panel panel-scroll tailor ${active ? '' : 'is-hidden'}`}>
      <section class="card">
        <div class="tailor__bar">
          <h2>Master resume</h2>
          ${master ? html`<button class="btn btn--sm" disabled=${busy} onClick=${() => apply(true)}>Restore to editor</button>` : null}
        </div>
        ${master === undefined ? error ? html`<button class="btn" onClick=${load}>Retry loading master</button>` : 'Loading…' :
          master ? html`
            <p><strong>${master.header.name || 'Untitled'}</strong> · ${master.sections.length} sections · Saved locally</p>
            <details>
              <summary>Manage master</summary>
              <p>To change the source, edit or import a resume in Content, then replace the master.</p>
              <button class="btn btn--sm" disabled=${busy} onClick=${save}>Replace master from editor</button>
              <button class="btn btn--sm" onClick=${() => downloadBlob(JSON.stringify(master, null, 2), 'master.json', 'application/json')}>Export JSON</button>
            </details>` : html`
            <p>Start with your full resume in Content. Your first analysis saves it separately as the master, including hidden projects.</p>`}
        ${manual ? html`<p class="tailor__warning">Tailoring uses Content. Switch LaTeX to Generated to preview changes. Manual edits stay separate.</p>` : null}
      </section>

      <${ModelSettings} settings=${settings} status=${connection} refresh=${refresh} busy=${busy}
        change=${(patch) => {
          if ('online' in patch) { clear(); setError(''); }
          setSettings({ ...settings, ...patch });
        }} />
      <section class="card">
        <label class="field">
          <h2>Job description</h2>
          <textarea class="textarea" rows="7" placeholder="Paste the posting, including responsibilities and qualifications…" value=${jd}
            disabled=${busy} onInput=${(e) => { setJd(e.currentTarget.value); setRole(''); setCompany(''); clear(); }}></textarea>
        </label>
        ${sections.length ? html`
          <details open=${!sectionIds.length}>
            <summary>Project sections (${sectionIds.length})</summary>
            <p>Choose which sections to rank. Other sections keep their entry order.</p>
            ${sections.map((s) => html`<label class="tailor__choice" key=${s.id}>
              <input type="checkbox" checked=${sectionIds.includes(s.id)} disabled=${busy}
                onChange=${() => { setSectionIds(toggle(sectionIds, s.id)); clear(); }} />
              ${s.title || 'Untitled'} · ${s.entries.length} entries
            </label>`)}
          </details>` : html`<p>Add a visible Entries section in Content to rank projects.</p>`}
        <button class="btn btn--primary" disabled=${busy || !jd.trim() || (settings.online && !connection?.connected) || master === undefined} onClick=${analyze}>
          ${busy ? 'Working…' : (master ? 'Analyze job' : 'Save master & analyze') + (settings.online ? ' with ChatGPT' : '')}
        </button>
        ${outdated ? html`<p class="tailor__warning">Analyze again to use your new model or instructions. The previous results remain below.</p>` : null}
        ${error ? html`<p class="tailor__error" role="alert">${error}</p>` : null}
        <p role="status">${busy && settings.online ? 'Waiting for Codex. This can take up to three minutes.' :
          analysis?.ai ? 'Last analysis via ChatGPT · ' + (analysis.model || 'Codex default') : 'Changing the posting clears your drafts.'}</p>
      </section>

      ${result ? html`
        ${result.priorities.length ? html`
          <section class="card">
            <h2>Recruiter priorities</h2>
            <p>Exact wording in the proposed work and project entries. These are the model’s estimates from the posting.</p>
            ${['required', 'responsibility', 'preferred'].map((level) => {
              const items = result.priorities.filter((item) => item.priority === level);
              if (!items.length) return null;
              return html`<div class="tailor__priorities">
                <strong>${{ required: 'Required', responsibility: 'Core work', preferred: 'Preferred' }[level]}</strong>
                ${items.map((item) => html`<span class=${item.found ? 'is-present' : ''}>
                  ${item.found ? '✓ ' : ''}${item.phrase}
                </span>`)}
              </div>`;
            })}
            <p>✓ Found in the current selection. An unchecked phrase may be expressed differently or lack evidence.</p>
          </section>` : null}
        ${analysis.ranking.length ? html`
          <section class="card">
            <div class="tailor__bar">
              <h2>Ranked projects</h2><strong>${selected.length} of ${analysis.ranking.length} selected</strong>
            </div>
            <p>Checked projects appear in the copy. The initial selection keeps the visible project count. Subsections keep their order.</p>
            <div class="tailor__list">
              ${analysis.ranking.map((item, i) => html`
                <label class="tailor__choice" key=${item.id}>
                  <input type="checkbox" checked=${selected.includes(item.id)}
                    onChange=${() => { setSelected(toggle(selected, item.id)); setAdditions([]); setNotice(''); }} />
                  <span>
                    <strong>${i + 1}. ${item.title}</strong>
                    ${item.reason ? html`<p>${item.reason}</p>` : null}
                    ${item.hidden ? html`<small>Hidden in master</small>` : null}
                    <p>${sectionIds.length > 1 ? item.section + ' · ' : ''}${item.keywords.join(' · ') || 'No matching terms'}</p>
                  </span>
                </label>`)}
            </div>
          </section>` : null}
        ${analysis.ai ? html`
          <section class="card">
            <div class="tailor__bar">
              <h2>Work & project rewrites</h2>
              <strong>${rewrites.filter((c) => accepted.includes(c.id)).length} of ${rewrites.length} selected</strong>
            </div>
            ${rewrites.length ? html`<p>Check the rewrites that accurately describe your work. The priority list updates as you select them.</p>` :
              html`<p>No supported wording changes for this selection. Review the suggested bullet order below.</p>`}
            ${rewrites.map((c) => html`<div class="tailor__edit" key=${c.id}>
              <label>
                <input type="checkbox" checked=${accepted.includes(c.id)}
                  onChange=${() => { setAccepted(toggle(accepted, c.id)); setNotice(''); }} />
                <strong>${c.section} · ${c.label}</strong>
              </label>
              <strong class="tailor__target">${c.focus} · ${c.target}</strong>
              <p>${c.reason}</p>
              <p>Evidence · “${c.evidence}”</p>
              <p>Before · ${c.before}</p>
              <p>After · ${c.after}</p>
            </div>`)}
            ${result.rejected ? html`<p class="tailor__warning">Filtered ${result.rejected} suggestions that failed the evidence or relevance checks.</p>` : null}
          </section>` : null}
        <section class="card">
          <h2>${analysis.ai ? 'Skills & bullet order' : 'Skills & wording'}</h2>
          ${result.skills.length ? html`<p><strong>Matching skills</strong> · ${result.skills.join(', ')}</p>` : null}
          ${result.candidates.length ? html`
            <p>Check skills you used yourself. Review the suggested group or choose one from your resume.</p>
            <div class="tailor__list">
              ${result.candidates.map((c) => html`<div class="tailor__skill" key=${c.id}>
                <div class="tailor__bar">
                  <label class="tailor__choice">
                    <input type="checkbox" checked=${additions.includes(c.id)} disabled=${!c.group}
                      onChange=${() => { setAdditions(toggle(additions, c.id)); setNotice(''); }} />
                    <strong>${c.word}</strong>
                  </label>
                  ${result.groups.length ? html`
                    <select class="select select--compact" aria-label=${'Skill group for ' + c.word}
                      value=${c.group?.index ?? ''}
                      onChange=${(e) => {
                        setDestinations({ ...destinations, [c.id]: Number(e.currentTarget.value) });
                        setNotice('');
                      }}>
                      ${!c.group ? html`<option value="" disabled>Choose group</option>` : null}
                      ${result.groups.map((label, index) => html`<option value=${index}>${label}</option>`)}
                    </select>` : html`<span>${c.group.label}</span>`}
                </div>
                <p>${c.label} · ${c.source}</p>
              </div>`)}
            </div>` : null}
          ${result.unmatched.length ? html`<p><strong>No matching skill evidence found</strong> · ${result.unmatched.join(', ')}</p>` : null}
          ${otherEdits.length ? html`
            <details>
              <summary>Review ${otherEdits.length} ${otherEdits.length === 1 ? 'edit' : 'edits'}</summary>
              <p>Uncheck an edit to keep the original wording or order.</p>
              ${otherEdits.map((c) => html`<div class="tailor__edit">
                ${c.id ? html`<label>
                  <input type="checkbox" checked=${!declined.includes(c.id)}
                    onChange=${() => {
                      setDeclined(toggle(declined, c.id));
                      setNotice('');
                    }} />
                  <strong>${c.label}</strong>
                </label>` : html`<strong>${c.label}</strong>`}
                ${c.before ? html`<p>Before · ${c.before}</p>` : null}
                <p>After · ${c.after}</p>
              </div>`)}
            </details>` : html`<p>No other edits suggested.</p>`}
          <button class="btn btn--primary" onClick=${() => apply(false)}>Apply to editor</button>
          ${notice ? html`<p role="status">${notice}</p>` : null}
        </section>
        <section class="card">
          <h2>Outreach</h2>
          <div class="grid">
            <label class="field">Role<input class="text" placeholder="Optional" value=${role} onInput=${(e) => setRole(e.currentTarget.value)} /></label>
            <label class="field">Company<input class="text" placeholder="Optional" value=${company} onInput=${(e) => setCompany(e.currentTarget.value)} /></label>
          </div>
          <p>Review before sending. Drafts use the proposed copy.</p>
          ${analysis.ai ? html`<${ChatGPTDrafts} result=${result} settings=${settings} analysis=${analysis}
            role=${role} company=${company} disabled=${busy} />` :
            html`<${Drafts} drafts=${writeDrafts(result, { jd, role, company })} />`}
        </section>
      ` : null}
    </div>
  `;
}

function ChatGPTDrafts({ result, analysis, settings, role, company, disabled }) {
  const [generated, setGenerated] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const generate = async () => {
    if (generated && !window.confirm('Replace both drafts, including any manual edits?')) return;
    setPending(true);
    setError('');
    try {
      const data = { ...sourceData(result.resume, analysis.jd, analysis.sectionIds, true), role, company };
      const drafts = await api.chatgpt({ task: 'outreach', model: settings.model.trim(),
        instructions: instructions('outreach', settings.custom), data });
      const sign = result.resume.header.name.trim();
      if (sign) for (const key of ['message', 'letter']) drafts[key] = drafts[key].trim() + '\n\n' + sign;
      setGenerated({ drafts, result, role, company, settings, revision: (generated?.revision || 0) + 1 });
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  };
  const stale = generated && (generated.result !== result || generated.role !== role ||
    generated.company !== company || generated.settings !== settings);
  return html`
    <p>Send the posting, role, company, outreach prompts and visible experience, projects and skills to ChatGPT. Your name is added locally.</p>
    <button class="btn" disabled=${pending || disabled} onClick=${generate}>
      ${pending ? 'Writing drafts…' : generated ? 'Regenerate both with ChatGPT' : 'Generate both with ChatGPT'}
    </button>
    ${error ? html`<p role="alert" class="tailor__error">${error}</p>` : null}
    ${stale ? html`<p class="tailor__warning">Inputs changed. Regenerate to update the drafts.</p>` : null}
    ${generated ? html`<${Drafts} key=${generated.revision} drafts=${generated.drafts} />` : null}
  `;
}

function Drafts({ drafts }) {
  const [kind, setKind] = useState('message');
  const [edits, setEdits] = useState({});
  const [status, setStatus] = useState('');
  const text = edits[kind] ?? drafts[kind];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Copied');
    } catch {
      setStatus('Select the draft and copy it manually.');
    }
  };
  return html`
    <div class="segmented">
      ${['message', 'letter'].map((id) => html`<button class=${`segmented__btn ${id === kind ? 'is-active' : ''}`}
        aria-pressed=${kind === id} onClick=${() => { setKind(id); setStatus(''); }}>
        ${id === 'message' ? 'Recruiter message' : 'Cover letter'}
      </button>`)}
    </div>
    <textarea class="textarea" rows="12" aria-label="Outreach draft" value=${text}
      onInput=${(e) => { setEdits({ ...edits, [kind]: e.currentTarget.value }); setStatus(''); }}></textarea>
    ${edits[kind] != null ? html`<p>Edited drafts stay as written until you regenerate them.</p>` : null}
    <div class="tailor__bar">
      <button class="btn" onClick=${copy}>Copy draft</button>
      ${edits[kind] != null ? html`<button class="btn btn--sm" onClick=${() => { setEdits({ ...edits, [kind]: null }); setStatus(''); }}>Reset draft</button>` : null}
      <span role="status">${status}</span>
    </div>
  `;
}
