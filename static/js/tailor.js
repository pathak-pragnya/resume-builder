import { phraseIndex, targetedChange, validRewrite } from './chatgpt.js';
import { skillGroups } from './skill-groups.js';

// Matching is broader than writing. Expand only recognized equivalent spellings.
const aliases = [
  ['optical character recognition', 'OCR'], ['personally identifiable information', 'PII'],
  ['neural processing unit', 'NPU'], ['vision transformer', 'ViT'],
  ['machine learning', 'ML'], ['artificial intelligence', 'AI'],
  ['natural language processing', 'NLP'], ['large language model', 'LLM'],
  ['large language models', 'LLMs'], ['vision language models', 'VLMs'],
  ['retrieval-augmented generation', 'RAG'], ['low-rank adaptation', 'LoRA'],
  ['graphics processing unit', 'GPU'], ['graphics processing units', 'GPUs'],
  ['Amazon Web Services', 'AWS'], ['Google Cloud Platform', 'GCP'],
  ['Kubernetes', 'K8s'], ['PostgreSQL', 'Postgres'], ['JavaScript', 'JS'], ['Go', 'Golang'],
  ['command-line interface', 'CLI'], ['application programming interface', 'API'],
  ['application programming interfaces', 'APIs'], ['user experience', 'UX'],
  ['user interface', 'UI'], ['search engine optimization', 'SEO'],
  ['business intelligence', 'BI'], ['automatic speech recognition', 'ASR'],
  ['convolutional neural network', 'CNN'], ['recurrent neural network', 'RNN'],
  ['graph neural network', 'GNN'], ['reinforcement learning', 'RL'],
  ['vision language model', 'VLM'], ['infrastructure as code', 'IaC'],
  ['key performance indicators', 'KPIs'], ['customer relationship management', 'CRM'],
];
const vocabulary = [
  ...aliases.flat(),
  ...'Python|C++|C#|C|R|Java|Rust|SQL|NoSQL|MySQL|MongoDB|TypeScript|React|React.js|Node.js|.NET|HTML|CSS'.split('|'),
  ...'Swift|Kotlin|Scala|Bash|Linux|Git|GitHub Actions|Docker|Terraform|Azure|Kafka|Spark|Redis|CI/CD|GraphQL'.split('|'),
  ...'REST|system design|distributed systems|microservices|observability|incident response|data engineering'.split('|'),
  ...'data analysis|data science|data visualization|Tableau|Power BI|Excel|Salesforce|project management'.split('|'),
  ...'product management|Agile|Scrum|Figma|A/B testing|market research|digital marketing|technical writing'.split('|'),
  ...'financial modeling|stakeholder management|CUDA|MATLAB|PyTorch|TensorFlow|JAX|NumPy|pandas|scikit-learn'.split('|'),
  ...'Hugging Face|ONNX Runtime|ONNX|TensorRT|Vertex AI|BigQuery|Nsight Compute|Windows ML|Azure ML'.split('|'),
  ...'deep learning|computer vision|distributed training|fine-tuning|generative AI'.split('|'),
  ...'neural networks|model optimization|model quantization|inference|quantization|speculative decoding'.split('|'),
  ...'performance profiling|MLOps|transformers|GEMM|Triton|OpenCL|Vulkan|OpenMP|Numba|cuDNN|NCCL|OpenCV'.split('|'),
  ...'FastAPI|Flask|Django|Next.js|Spring Boot|Angular|Vue.js|Snowflake|dbt|Airflow|Databricks|Keras|LangChain'.split('|'),
  ...'LlamaIndex|vector databases|model deployment|data pipelines|feature engineering|prompt engineering'.split('|'),
  ...'object detection|image processing|time series|AIMET|QAIRT SDK|llama.cpp|RStudio|PowerPoint|Jira'.split('|'),
  ...'Confluence|Google Analytics|communication|leadership|mentoring'.split('|'),
];
const stop = new Set(`a an and are as at be been being by can do for from has have had in into is it of on or our that the
  their they this to using via we will with you your who how more was were all also about across other
  those up over through per where when while within which including such if so us related well like
  must should ability required requirements qualifications preferred desired plus strong good
  excellent familiar familiarity knowledge experience years year background skills skill work works
  working team teams join looking role opportunity responsibilities job position company new based
  build building built create created design designed develop developing developed lead led use used
  support help including applications apply candidates candidate seeking engineer engineers senior
  software engineering time full degree bachelor master`.split(/\s+/));

const key = (s) => s.toLowerCase().replace(/[-\s]+/g, ' ');
const known = new Map(vocabulary.map((name) => [key(name), name]));
const equivalent = new Map(aliases.flatMap(([a, b]) => [[key(a), b], [key(b), a]]));
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phrases = vocabulary.filter((v) => /[ /-]/.test(v)).sort((a, b) => b.length - a.length)
  .map((v) => escapeRegex(v).replace(/[- ]/g, '[-\\s]+'));
const tokens = new RegExp(`(?<![\\w+#])(?:${phrases.join('|')}|\\.?[a-z][\\w]*(?:\\.[a-z0-9]+)*(?:\\+\\+|#)?)(?![\\w+#])`, 'gi');
const uncertain = /\b(no|not|never|without|except|unlike|instead|rather than|planned|planning to|future|proposed|considered|evaluated alternatives|exploring|learning to|unfamiliar|lack|limited exposure|interested in|want to)\b/i;
const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '')
  .replace(/(\*{1,3}|__|`)(.+?)\1/gs, '$2').replace(/\s+/g, ' ').trim();

function terms(text) {
  const found = new Map();
  for (const [word] of plain(text).matchAll(tokens)) {
    const id = key(word);
    if (stop.has(id) || (!known.has(id) && id.length < 3)) continue;
    if (['go', 'r', 'c', 'rag', 'ml', 'bi'].includes(id) && word !== known.get(id)) continue;
    found.set(id, known.get(id) || word);
  }
  return found;
}

function jobTerms(jd) {
  const weights = new Map();
  for (const line of jd.split('\n')) {
    const priority = /\b(must|required|essential|minimum)\b/i.test(line) ? 2 : 1;
    for (const id of terms(line).keys()) {
      const alias = key(equivalent.get(id) || '');
      const term = weights.has(alias) ? alias : id;
      const importance = (known.has(term) ? 4 : 1) * priority;
      weights.set(term, Math.max(importance, weights.get(term) || 0));
    }
  }
  return weights;
}

function matches(text, job, includeVariants = false) {
  const hits = new Map();
  for (const [id, word] of terms(text)) {
    const other = key(equivalent.get(id) || '');
    if (job.has(id)) hits.set(id, word);
    if (job.has(other)) hits.set(other, known.get(other));
    if (!includeVariants || id.length < 3) continue;
    // Number variants affect ranking only. They never authorize a new skill.
    const variant = id.endsWith('s') ? id.slice(0, -1) : id + 's';
    if (job.has(variant) && !job.has(id)) hits.set(variant, known.get(variant) || variant);
    const alias = key(equivalent.get(variant) || '');
    if (job.has(alias)) hits.set(alias, known.get(alias));
  }
  return hits;
}

function weight(hits, job) {
  return [...hits.keys()].reduce((sum, id) => sum + job.get(id), 0);
}

function score(text, job) {
  return uncertain.test(text) ? 0 : weight(matches(text, job, true), job);
}

const entryLines = (entry) => [entry.title, entry.subtitle, entry.description, ...entry.bullets].filter((line) => line.trim());
const isEducation = (s) => s.type === 'education' || /\beducation\b/i.test(s.title);

export function projectSections(master) {
  return master.sections.filter((s) => !s.hidden && s.type === 'entries' && !isEducation(s));
}

export function rankProjects(master, jd, sectionIds) {
  const job = jobTerms(jd);
  const ranked = [];
  for (const section of projectSections(master)) {
    if (!sectionIds.includes(section.id)) continue;
    for (const entry of section.entries) {
      const lines = entryLines(entry);
      if (!lines.length) continue;
      const hits = matches(lines.filter((line) => !uncertain.test(line)).join(' | '), job, true);
      ranked.push({
        id: entry.id, title: plain(lines[0]), section: section.title, hidden: entry.hidden,
        score: weight(hits, job), keywords: [...hits.values()],
      });
    }
  }
  return ranked.sort((a, b) => b.score - a.score || Number(a.hidden) - Number(b.hidden));
}

// Expand at most once per concept. Leave URLs, inline code and existing
// long-form/abbreviation pairs alone.
function expand(text, job, expanded, skillRow = false) {
  if (uncertain.test(text)) return text;
  const present = terms(text);
  return text.split(/(\[[^\]]+\]\([^)]+\)|https?:\/\/\S+|`[^`]*`)/g).map((part, i) => i % 2 ? part :
    part.replace(tokens, (word) => {
      const id = key(word);
      const alias = equivalent.get(id);
      if (!alias || !present.has(id) || !job.has(key(alias)) || present.has(key(alias)) || expanded.has(id)) return word;
      if (id === 'go' && !skillRow) return word;
      if ((word.length <= 3 || id === 'lora') && word !== known.get(id)) return word;
      expanded.add(id);
      expanded.add(key(alias));
      return `${word} (${alias})`;
    })).join('');
}

// Restrict verb substitutions to a leading action on an explicit object.
// No action can be copied from the posting or borrowed from another entry.
const actions = [
  { verbs: { Built: /\bbuild(?:s|ing)?\b|\bbuilt\b/i, Developed: /\bdevelop(?:s|ed|ing|ment)?\b/i },
    object: /\b(pipelines?|tools?|systems?|services?|servers?|models?|apps?|applications?|dashboards?|frameworks?|APIs?|platforms?|websites?|assistants?)\b/i },
  { verbs: { Reduced: /\breduc(?:e|ed|ing|tion)\b/i, Cut: /\bcut(?:s|ting)?\b/i, Decreased: /\bdecreas(?:e|ed|ing)\b/i },
    object: /\b(costs?|latency|usage|time|errors?|perplexity|memory|overhead|spend|effort|size)\b/i },
  { verbs: { Improved: /\bimprov(?:e|ed|ing|ement)\b/i, Enhanced: /\benhanc(?:e|ed|ing|ement)\b/i },
    object: /\b(performance|throughput|accuracy|reliability|efficiency|quality|accessibility|usability|precision)\b/i },
  { verbs: { Collaborated: /\bcollaborat(?:e|ed|ing|ion)\b/i, Worked: /\bwork(?:ed|ing)? with\b/i },
    object: /^with (?:the )?(?:[\w-]+ ){0,3}(teams?|engineers?|designers?|stakeholders?|researchers?)\b/i },
];

// Match concrete actions to their equivalent JD phrases. Never infer a
// particular technology, level of responsibility or outcome from an action.
const activityPhrases = [
  ['latency profiling', /^Profiled latency\b/i, 'Conducted latency profiling'],
  ['performance profiling', /^Profiled performance\b/i, 'Conducted performance profiling'],
  ['image classification', /^Classified images of\b/i, 'Performed image classification of'],
  ['data analysis', /^Analyzed data\b/i, 'Conducted data analysis'],
  ['model evaluation', /^Evaluated models\b/i, 'Conducted model evaluation'],
  ['model quantization', /^Quantized models\b/i, 'Applied model quantization'],
  ['model optimization', /^Optimized models\b/i, 'Performed model optimization'],
  ['model deployment', /^Deployed models\b/i, 'Handled model deployment'],
];

function rewrite(text, jd, job, expanded) {
  if (uncertain.test(text)) return text;
  const line = expand(text, job, expanded);
  for (const [phrase, action, replacement] of activityPhrases) {
    if (phraseIndex(jd, phrase) >= 0 && action.test(line)) return line.replace(action, replacement);
  }

  if (!score(text, job)) return line;
  // Shorten a lead-in only when that brings a requested term forward.
  const concise = line.replace(/^Performed an evaluation of /, 'Evaluated ')
    .replace(/^Conducted an analysis of /, 'Analyzed ')
    .replace(/^Performed testing of /, 'Tested ');
  if (concise !== line && score(concise, job) >= score(line, job)) return concise;
  const first = line.match(/^([A-Z][a-z]+) (.+)/);
  if (!first) return line;
  const [, verb, tail] = first;
  const object = plain(tail).split(/[,;]|\.(?=\s|$)|\b(?:and|to|by|with|using|for|of|in|on)\b/i)[0];
  for (const { verbs, object: pattern } of actions) {
    if (!Object.hasOwn(verbs, verb) || verbs[verb].test(jd)) continue;
    if (!pattern.test(verb === 'Collaborated' || verb === 'Worked' ? plain(tail) : object)) continue;
    const match = Object.entries(verbs).find(([, requested]) => requested.test(jd));
    if (match) return match[0] + line.slice(verb.length);
  }
  return line;
}

function prioritizeSkills(value, job) {
  // Only rearrange simple lists. Commas can occur inside qualifiers or markup.
  if (/[()[\]*`\n:;]|__|\b(and|or|but|except|no|not|without)\b/i.test(value)) return value;
  const items = value.split(',').map((item) => item.trim());
  if (items.some((item) => !item)) return value;
  const sorted = [...items].sort((a, b) => score(b, job) - score(a, job));
  return sorted.some((item, i) => item !== items[i]) ? sorted.join(', ') : value;
}

const priorityWeight = { required: 3, responsibility: 2, preferred: 1 };

function screeningPriorities(ai, jd) {
  const seen = new Set();
  return (ai?.priorities || []).filter(({ phrase, priority }) => {
    const id = key(phrase);
    if (seen.has(id) || !priorityWeight[priority] || !terms(phrase).size || phraseIndex(jd, phrase) < 0) return false;
    seen.add(id);
    return true;
  }).slice(0, 12).map((item) => ({ ...item, found: false }));
}

// An exact match to a core requirement outweighs incidental word overlap.
// Keep independent bullets in source order on ties, and never split a narrative.
function prioritizeBullets(bullets, priorities, job) {
  if (bullets.some((line) => /^(then|this|these|it|also|as a result|subsequently|thereby)\b/i.test(plain(line)))) return bullets;
  const ranked = bullets.map((line) => {
    const level = uncertain.test(line) ? 0 : priorities.reduce((highest, { phrase, priority }) =>
      phraseIndex(line, phrase) < 0 ? highest : Math.max(highest, priorityWeight[priority]), 0);
    return { line, level, relevance: score(line, job) };
  });
  return ranked.sort((a, b) => b.level - a.level || b.relevance - a.relevance).map((item) => item.line);
}

export function tailorResume(master, { jd, sectionIds, selected, additions = [], destinations = {}, declined = [], ai = null, accepted = [] }) {
  const resume = structuredClone(master);
  const job = jobTerms(jd);
  const expanded = new Set();
  const changes = [];
  const candidates = new Map();
  const existing = new Set();
  const priorities = screeningPriorities(ai, jd);
  const proposals = new Map(ai?.edits.map((edit) => [edit.id + '#' + edit.bullet, edit]));
  let rejected = 0;
  const mentioned = new Set();
  const highlights = [];
  const skills = [];
  const order = new Map(selected.map((id, i) => [id, i]));
  const edit = (id, label, before, after) => {
    const display = (value) => Array.isArray(value) ? value.join('\n• ') : value;
    if (display(before) !== display(after)) {
      changes.push({ id, label, before: display(before), after: display(after) });
    }
    return declined.includes(id) ? before : after;
  };

  for (const section of resume.sections) {
    if (section.hidden || section.type !== 'skills') continue;
    for (const row of section.rows) {
      const label = row.label || section.title;
      const sorted = prioritizeSkills(row.value, job);
      row.value = edit(row.id, label, row.value, expand(sorted, job, expanded, true));
      const listed = terms(row.value);
      for (const id of listed.keys()) {
        existing.add(id);
        if (equivalent.has(id)) existing.add(key(equivalent.get(id)));
      }
      // A qualified skill can already cover a shorter requirement. Avoid
      // splitting product names like Windows ML or Vertex AI into skills.
      if (listed.has('model quantization')) {
        existing.add('quantization');
        mentioned.add('quantization');
      }
      for (const id of matches(row.value, job, true).keys()) mentioned.add(id);
      // Only whole list items are safe to repeat as standalone skills in letters.
      for (const item of uncertain.test(row.value) ? [] : row.value.split(',')) {
        const full = plain(item);
        const name = full.replace(/ [(][^()]+[)]$/, '');
        if (full !== name && key(full) !== key(name + ' (' + equivalent.get(key(name)) + ')')) continue;
        const id = key(name);
        const hits = matches(name, job);
        if (hits.has(id) || hits.has(key(equivalent.get(id) || ''))) skills.push(name);
      }
    }
  }

  for (const section of resume.sections) {
    if (section.hidden || isEducation(section)) continue;
    if (section.type === 'text') {
      section.text = edit(section.id, section.title, section.text, expand(section.text, job, expanded));
      if (!uncertain.test(section.text)) {
        for (const id of matches(section.text, job, true).keys()) mentioned.add(id);
      }
    }
    if (!['entries', 'work'].includes(section.type)) continue;
    const projects = sectionIds.includes(section.id);
    if (projects) {
      for (const e of section.entries) e.hidden = !order.has(e.id);
      section.entries.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
    }
    for (const entry of section.entries) {
      if (entry.hidden) continue;
      const label = plain(entry.title || section.title);
      const lines = [entry.description, ...entry.bullets].filter((line) => line.trim() && !uncertain.test(line));
      const revise = (before, index) => {
        if (!ai) return rewrite(before, jd, job, expanded);
        const id = entry.id + '#' + index;
        const proposal = proposals.get(id);
        if (!proposal) return before;
        const after = proposal.text.trim();
        const focus = targetedChange(before, proposal, jd);
        const original = terms(before);
        const unsupported = [...terms(after)].some(([term, word]) => {
          if (original.has(term) || original.has(key(equivalent.get(term) || ''))) return false;
          if (activityPhrases.some(([phrase, action]) => phrase === term && action.test(plain(before)))) return false;
          return known.has(term) || /[a-z][A-Z]|^[A-Z]{3,}$/.test(word);
        });
        if (!focus || !terms(proposal.target).size || unsupported || uncertain.test(before) || !validRewrite(before, after)) {
          rejected++;
          return before;
        }
        const { target, evidence, reason } = proposal;
        changes.push({ id, label, before, after, ai: true, target, evidence, reason, focus, section: section.title });
        return accepted.includes(id) ? after : before;
      };
      for (const line of [entry.title, ...(projects ? [entry.subtitle] : []), ...lines]) {
        if (uncertain.test(line)) continue;
        for (const id of matches(line, job, true).keys()) mentioned.add(id);
        for (const suggestion of ai?.skills || []) {
          if (suggestion.id !== entry.id) continue;
          const word = suggestion.skill.trim();
          const id = key(word);
          if (!word || word.length > 65 || /[\\`*{}<>[\],;\n]/.test(word) || existing.has(id)) continue;
          const exact = new RegExp('(?<![\\w+#])' + escapeRegex(word) + '(?![\\w+#])', 'i');
          if (!exact.test(plain(line)) || !exact.test(jd)) continue;
          if (known.has(id) && !terms(line).has(id)) continue;
          candidates.set(id, { id, word, label, source: plain(line), suggested: suggestion.group });
        }
        if (ai) continue;
        for (const [id, word] of matches(line, job)) {
          const technicalName = /[a-z][A-Z]|^[A-Z]{3,}$/.test(word);
          if ((!known.has(id) && !technicalName) || existing.has(id) || candidates.has(id)) continue;
          candidates.set(id, { id, word, label, source: plain(line) });
        }
      }
      const description = revise(entry.description, -1);
      entry.description = ai ? description : edit(entry.id + '.description', label, entry.description, description);
      const bullets = entry.bullets.map(revise);
      const ordered = prioritizeBullets(bullets, priorities, job);
      entry.bullets = edit(entry.id + '.bullets', ai ? label + ' · Bullet order' : label,
        ai ? bullets : entry.bullets, ordered);
      if (priorities.length) {
        const visible = entryLines(entry).filter((line) => !uncertain.test(line)).map(plain);
        for (const priority of priorities) {
          if (visible.some((line) => phraseIndex(line, priority.phrase) >= 0)) priority.found = true;
        }
      }
      const best = [entry.description, ...entry.bullets].filter((line) => plain(line) && !uncertain.test(line))
        .sort((a, b) => score(b, job) - score(a, job))[0];
      if (best) highlights.push({ label, line: plain(best), weight: score(best, job) + score(entry.title, job) });
    }
  }
  // Resolve all destinations before inserting anything so earlier choices
  // cannot change the suggested group for a later skill.
  const { groups, destination } = skillGroups(resume, terms, equivalent);
  const pending = new Map();
  for (const candidate of candidates.values()) {
    const { id, word } = candidate;
    const index = destinations[id] ?? groups.findIndex((g) => g.label === candidate.suggested);
    const target = groups[index] ? { index, label: groups[index].label } : destination(id);
    candidate.group = target;
    if (!target || !additions.includes(id)) continue;
    const group = target.index ?? target.label;
    if (!pending.has(group)) pending.set(group, []);
    pending.get(group).push(word);
    skills.push(word);
  }
  for (const [group, words] of pending) {
    let row = groups[group]?.row;
    if (!row) {
      // The master has no visible skill rows. Create a named category.
      let section = resume.sections.find((s) => !s.hidden && s.type === 'skills');
      if (!section) {
        section = { id: crypto.randomUUID(), type: 'skills', title: 'Skills', showHeading: true, hidden: false, style: {}, rows: [] };
        resume.sections.push(section);
      }
      row = { id: crypto.randomUUID(), label: group, value: '' };
      section.rows.push(row);
    }
    const before = row.value;
    const separator = before.includes('\n') ? '\n' : before.match(/\s+[|·•]\s+|;\s*/)?.[0] || ', ';
    row.value = [...words, before].filter(Boolean).join(separator);
    changes.push({ label: row.label, before, after: row.value });
  }
  highlights.sort((a, b) => b.weight - a.weight);
  if (!highlights.length) {
    const summary = resume.sections.find((s) => !s.hidden && s.type === 'text' &&
      /summary|profile|about/i.test(s.title) && plain(s.text) && !uncertain.test(s.text));
    if (summary) highlights.push({ label: summary.title, line: plain(summary.text), weight: score(summary.text, job) });
  }
  const evidence = [...new Set(skills)];
  return {
    resume, changes, rejected, priorities, candidates: [...candidates.values()], highlights, skills: evidence,
    groups: groups.map((g) => g.label),
    unmatched: [...job.keys()].filter((id) => known.has(id) && !mentioned.has(id)).map((id) => known.get(id)),
  };
}

function sentence(line) {
  const end = /[.!?]$/.test(line) ? '' : '.';
  if (/^(built|led|created|designed|delivered|deployed|implemented|developed|optimized|enabled|accelerated|improved|enhanced|reduced|cut|decreased|used|tuned|trained|achieved|investigated|evaluated|managed|launched|increased|automated|maintained|mentored|shipped|collaborated|analyzed|wrote|integrated|fine-tuned|worked|contributed|coordinated|conducted|supported|engineered|migrated|scaled|tested|authored|partnered|performed)\b/i.test(line)) {
    return 'I ' + line[0].toLowerCase() + line.slice(1) + end;
  }
  return line + end;
}

export function writeDrafts(result, { jd, role = '', company = '' }) {
  const first = jd.trim().split('\n')[0].trim();
  const heading = /^[\w &+,./()-]{1,70} (engineer|scientist|specialist|manager|developer|analyst|designer|intern|architect|researcher|consultant|director|lead)$/i;
  const title = role.trim() || jd.match(/^(?:job title|position|role)[ \t]*:[ \t]*([^\n]{1,90})$/im)?.[1]?.trim()
    || (heading.test(first) ? first : '');
  const employer = company.trim() || jd.match(/^company[ \t]*:[ \t]*([^\n]{1,80})$/im)?.[1]?.trim();
  const target = (title ? `the ${title} position` : 'the open position') + (employer ? ` at ${employer}` : '');
  const sign = plain(result.resume.header.name);
  const relevant = result.highlights.filter((h) => h.weight > 0);
  const examples = (relevant.length || result.skills.length ? relevant : result.highlights).slice(0, 2);
  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(result.skills.slice(0, 4));
  const focus = list ? `I’d bring my experience with ${list} to the team.` : '';
  const example = examples[0];
  const hook = example && example.line.length < 260 ? sentence(example.line) :
    list ? `My skills include ${list}.` : example?.label ? `I'd be glad to share more about my work on “${example.label}”.` : '';
  const join = (...lines) => lines.filter(Boolean).join('\n\n');
  return {
    message: join('Hi,', `I’m interested in ${target}.`, hook,
      'Would you be open to a short conversation about what the team needs?', sign),
    letter: join('Dear Hiring Team,', `I’m applying for ${target}.` + (focus ? ' ' + focus : ''),
      ...examples.map((h) => sentence(h.line)),
      'I’d welcome the chance to discuss how my background fits your priorities for this role. Thank you for your consideration.',
      sign ? `Best regards,\n${sign}` : ''),
  };
}
