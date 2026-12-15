export const prompts = {
  ranking: `Act as a hiring manager screening for this exact posting. Separate must-haves from preferences. Rank all entries marked project, including hidden ones. Prioritize direct evidence of solving the same problems, then technical depth, measurable impact and relevant tools. Reward demonstrated use over keyword frequency. Give a specific one-sentence rationale per project tied to the posting. Acknowledge weak matches.`,
  edits: `Screen this applicant for this exact role. Identify the problems the hire must solve, specific deliverables, technical methods, constraints and outcomes. Prioritize required qualifications and repeated responsibilities over preferred tools. Ignore benefits and generic traits.

Review every job and project. Find strong evidence hidden behind generic language or buried at the end of a line. Rewrite where a recruiter would otherwise miss the connection. Lead with the relevant contribution, then show how it was done and its measured impact. Use the posting's exact technical phrases naturally when the source proves them. Cover as many distinct supported priorities as possible across the resume, avoiding repetition and keyword lists. Seek concrete improvements in BOTH work history and projects.

Vary sentence openings and use concrete verbs. When possible, tie a method to its result. For example, "Reduced memory use by up to 15% on a prototype" supports "Cut prototype memory use by up to 15%" and the keyword "memory optimization". A line about profiling latency supports "latency profiling" but does not prove a reduction in latency. Avoid padding bullets with "performed" or "responsible for". Do not infer deployment from training, production use from a prototype, or leadership from collaboration.

Keep lines compact. Preserve **emphasis**, ownership, scope, all technologies, metrics, units and qualifiers. Skip changes that only polish grammar. If the term is unsupported, leave it out.`,
  skills: `Identify high-value job skills demonstrated by the applicant, including niche tools and multi-word techniques. Require direct evidence in one entry. Skip mere comparisons, future plans, negations and technologies used only by others. Suggest each missing skill once, citing the strongest entry. Choose the most specific existing group based on both its label and neighboring skills. Never invent a group or repeat an alias of an existing skill.`,
  message: `Draft a warm, direct recruiter message under 75 words. Mention the target role and company if known. Connect one concrete accomplishment to the most important responsibility, then ask one easy-to-answer question about fit. Avoid superlatives, generic praise and keyword lists.`,
  letter: `Draft a focused 180–250 word cover letter in first person. Open with the specific problem the employer needs solved. Connect it to two examples from the visible resume, explaining the applicant's contribution and impact with the original metrics when available. Use fewer words if evidence is limited. Close with a brief invitation to talk. Avoid cliches, invented company facts and repetition of the recruiter message.`,
};

export function instructions(task, custom) {
  const fields = task === 'analysis' ? ['ranking', 'edits', 'skills'] : ['message', 'letter'];
  return fields.map((field) => field.toUpperCase() + '\n' + (custom[field]?.trim() || prompts[field])).join('\n\n');
}

// Only send structured, relevant source fields. In particular, don't serialize
// the full document, which contains contacts, raw TeX and inactive variants.
export function sourceData(resume, jd, sectionIds, outreach = false) {
  const entries = [];
  const groups = [];
  for (const s of resume.sections) {
    if (s.hidden) continue;
    if (s.type === 'skills') groups.push(...s.rows.map(({ label, value }) => ({ label, value })));
    if (!['entries', 'work'].includes(s.type) || /\beducation\b/i.test(s.title)) continue;
    const project = sectionIds.includes(s.id);
    for (const e of s.entries) {
      if (e.hidden && (outreach || !project)) continue;
      const { id, title, subtitle, description, bullets } = e;
      if (![title, subtitle, description, ...bullets].some((s) => s.trim())) continue;
      entries.push({ id, project, section: s.title, title, subtitle, description, bullets });
    }
  }
  return { jd, entries, groups };
}

export function modelRanking(projects, ranking) {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const ranked = [];
  for (const { id, reason } of ranking) {
    if (!byId.has(id)) continue;
    ranked.push({ ...byId.get(id), reason });
    byId.delete(id);
  }
  if (byId.size) throw new Error('ChatGPT omitted projects from the ranking. Retry or adjust the ranking prompt.');
  return ranked;
}

// A lexical guard catches common mistakes. The user still reviews meaning.
export function validRewrite(before, after) {
  if (!before?.trim() || !after.trim() || after.length > Math.max(400, before.length * 2)) return false;
  if (/https?:|\\|\]\(|[<>]/i.test(after)) return false;
  const numbers = (s) => (normalized(s).match(/[$€£]?[+-]?\d+(?:[.,]\d+)*(?:[%×+]|[a-z]+|\s+(?:ms|s|sec|seconds?|minutes?|hours?|days?|years?|[kmgt]b|[kmgt]flops|fps|[kmg]?hz)\b)?/gi) || [])
    .map((n) => n.replace(/\s/g, '')).sort().join('|');
  if (numbers(before) !== numbers(after)) return false;
  // Block common changes in ownership, maturity, or degree of certainty.
  const preserve = /\b(up to|at least|more than|less than|approximately|estimated|assisted|supported|contributed|helped|collaborated|prototype|pilot|proof of concept|experimental)\b/gi;
  if ((before.match(preserve) || []).some((q) => phraseIndex(after, q) < 0)) return false;
  const claims = /\b(led|owned|managed|directed|spearheaded|architected|production|deployed|launched|shipped|patented|certified|independently|enterprise|end-to-end)\b/gi;
  if ((after.match(claims) || []).some((q) => phraseIndex(before, q) < 0)) return false;
  return true;
}

// Only accept literal JD wording, allowing changes in case, spacing and emphasis.
// Boundaries distinguish Java from JavaScript and C from C++.
function normalized(s) {
  return s.replace(/\*+|__|`/g, '').replace(/\s+/g, ' ').trim();
}

export function phraseIndex(text, phrase) {
  const needle = normalized(phrase);
  if (!needle || needle.length > 180) return -1;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return normalized(text).search(new RegExp(`(?<![\\w+#])${escaped}(?![\\w+#])`, 'i'));
}

export function targetedChange(before, proposal, jd) {
  const { text, target, evidence } = proposal;
  if (!target || !evidence || phraseIndex(jd, target) < 0 || phraseIndex(before, evidence) < 0) return null;
  const newIndex = phraseIndex(text, target);
  if (newIndex < 0) return null;
  const oldIndex = phraseIndex(before, target);
  if (oldIndex < 0) return 'Added JD wording';
  const wordsBefore = (line, index) => normalized(line).slice(0, index).split(/\s+/).filter(Boolean).length;
  if (wordsBefore(before, oldIndex) - wordsBefore(text, newIndex) >= 3) return 'Moved earlier';
  return null;
}
