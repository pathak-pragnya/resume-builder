import { useState } from 'preact/hooks';
import { html } from '../html.js';
import { prompts } from '../chatgpt.js';

const labels = {
  ranking: 'Project ranking', edits: 'Experience & project wording', skills: 'Skills & groups',
  message: 'Recruiter message', letter: 'Cover letter',
};

export function ModelSettings({ status, refresh, settings, change, busy }) {
  const [field, setField] = useState('ranking');
  const { online, model, custom } = settings;
  const edit = (value) => change({ custom: { ...custom, [field]: value } });
  return html`
    <section class="card">
      <div class="tailor__bar">
        <h2>Tailoring engine</h2>
        <select class="select select--compact" aria-label="Tailoring engine" disabled=${busy}
          value=${online ? 'chatgpt' : 'offline'} onChange=${(e) => change({ online: e.currentTarget.value === 'chatgpt' })}>
          <option value="chatgpt">ChatGPT via Codex</option>
          <option value="offline">Offline rules</option>
        </select>
      </div>
      ${online ? html`
        <div class="tailor__bar">
          <p class=${status && !status.connected ? 'tailor__warning' : ''}>
            ${!status ? 'Checking ChatGPT login…' : status.connected ? 'Signed in with ChatGPT' : status.message}
          </p>
          <button class="btn btn--sm" disabled=${busy || !status} onClick=${refresh}>Refresh login</button>
        </div>
        <label class="field">OpenAI model
          <input class="text" list="rb-models" placeholder="Codex default" value=${model} disabled=${busy}
            onInput=${(e) => change({ model: e.currentTarget.value })} />
          <datalist id="rb-models">
            ${status?.models?.map((name) => html`<option value=${name}></option>`)}
          </datalist>
        </label>
        <p>Pick a suggestion or enter a model ID. Clear the field for the Codex default.</p>
        <details>
          <summary>Edit prompts</summary>
          <select class="select" aria-label="Prompt task" value=${field} onChange=${(e) => setField(e.currentTarget.value)}>
            ${Object.entries(labels).map(([id, label]) => html`<option value=${id}>${label}</option>`)}
          </select>
          <textarea class="textarea" aria-label="Prompt instructions" rows="9" maxlength="3000" disabled=${busy}
            value=${custom[field] ?? prompts[field]} onInput=${(e) => edit(e.currentTarget.value)}></textarea>
          <button class="btn btn--sm" disabled=${busy} onClick=${() => edit(undefined)}>Reset this prompt</button>
          <p>Saved in this browser for the next request. Blank prompts use the defaults. Evidence and output rules always apply.</p>
        </details>
        <p>Analysis sends the posting, instructions, experience, skills and project entries (including hidden projects in ranked sections) to OpenAI. Header contacts and raw LaTeX are excluded.</p>
      ` : html`<p>Keyword rules and draft templates run in this browser.</p>`}
    </section>`;
}
