const vocabulary = {
  'Flight software': ['spacecraft software', 'onboard software', 'avionics software', 'core flight system', 'flight code'],
  'Relative navigation': ['rendezvous', 'proximity operations', 'relative pose estimation', 'relative positioning'],
  'Spacecraft guidance and control': ['spacecraft guidance', 'spacecraft control', 'attitude control', 'spacecraft gnc'],
  'Software verification': ['software validation', 'test automation', 'automated software testing', 'regression testing'],
  'Simulation': ['simulations', 'digital twin', 'digital twins', 'software in the loop', 'numerical simulation'],
  'Hardware-in-the-loop testing': ['hardware in the loop', 'hardware-in-the-loop', 'HIL testing', 'HITL'],
  'Telemetry processing': ['telemetry', 'telemetry ingestion', 'telemetry analytics'],
  'Command and telemetry interfaces': ['ground software interfaces', 'flight and ground interfaces'],
  'Processor optimization': ['processor benchmarking', 'RISC-V optimization', 'performance tuning', 'performance optimization', 'high performance onboard computing'],
  'Flight computer hardware': ['flight computer', 'avionics hardware', 'onboard computing hardware'],
  'Sensor integration': ['sensor interfaces', 'instrument integration'],
  'Sensor fusion': ['multi-sensor fusion', 'multisensor fusion', 'sensor data fusion'],
  'Sensor hardware': ['physical sensor', 'sensor fabrication', 'sensor design', 'thermospheric sensor'],
  'Spaceflight instrument development': ['spaceflight instrument', 'space-qualified instrument', 'spaceflight sensor', 'space-qualified sensor'],
  'Software development': ['software engineering', 'application development', 'software prototype'],
  'Hardware prototyping': ['hardware prototype', 'electronic prototyping', 'hardware development', 'hardware design'],
  'Embedded systems': ['embedded software', 'firmware', 'microcontroller programming'],
  'Printed circuit board design': ['PCB design', 'circuit board design'],
  'Mechanical design': ['mechanical engineering', 'CAD design', 'computer-aided design'],
  'Manufacturing': ['fabrication', 'additive manufacturing', '3D printing'],
  'Data engineering': ['data pipelines', 'ETL', 'data integration', 'data ingestion'],
  'Data analysis': ['data analytics', 'statistical analysis', 'statistics'],
  'Machine learning': ['ML', 'deep learning', 'reinforcement learning', 'neural networks'],
  'Computer vision': ['image processing', 'image analysis'],
  'Geospatial analysis': ['GIS', 'geospatial analytics', 'remote sensing'],
  'Cloud infrastructure': ['cloud engineering', 'cloud deployment'],
  'Environmental monitoring': ['environmental sensing', 'air quality monitoring', 'water quality monitoring'],
  'Field testing': ['field trials', 'field validation', 'field test'],
  'Propulsion engineering': ['propulsion', 'thruster', 'thrusters', 'rocket motor', 'rocket motors'],
  'Water quality sensing': ['water quality sensors','water testing','water quality testing'],
  'Optical modeling': ['optical signatures','infrared signatures','uv vis near ir observables'],
  'Human performance modeling': ['human digital twin','human digital twins','human performance models'],
  'Autonomous navigation': ['autonomous navigation','vehicle coordination','cooperative navigation'],
  'Cloud systems modeling': ['hybrid infrastructure','cloud simulation'],
  'Electronic warfare': ['electronic countermeasures','threat emitters'],
  'Python': [],
  'C++': [],
  'C#': [],
};

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}

const aliases = Object.entries(vocabulary).map(([label, terms]) => [label, [label, ...terms].map(normalize)]);
const exactAliases = new Map(aliases.flatMap(([label, terms]) => terms.map(term => [term, normalize(label)])));

function containsPhrase(text, phrase) {
  return (' ' + text + ' ').includes(' ' + phrase + ' ');
}

function knownLabels(text) {
  const normalized = normalize(text);
  return aliases
    .filter(([, terms]) => terms.some(term => containsPhrase(normalized, term)))
    .map(([label]) => label);
}

function capabilityKeys(labels = []) {
  return new Set(labels.flatMap(label => {
    const key = normalize(label);
    return key ? [exactAliases.get(key) ?? key, ...knownLabels(label).map(normalize)] : [];
  }));
}

function uniqueLabels(labels) {
  const seen = new Set();
  return labels.filter(label => {
    const key = exactAliases.get(normalize(label)) ?? normalize(label);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function matches(requirement, available) {
  const key = normalize(requirement);
  return available.has(exactAliases.get(key) ?? key);
}

function qualifyApproach(profile, topic, approach, available) {
  const needs = uniqueLabels(approach.needs ?? []);
  const matched = needs.filter(need => matches(need, available));
  const unknown = needs.filter(need => !matches(need, available));
  const result = (status, reason, question) => ({name: approach.name, status, matched, unknown, reason, question});
  const evidence = approach.evidence ? ' Source evidence: ' + approach.evidence : '';
  const minimum = Number.isInteger(approach.minStaff) && approach.minStaff > 0 ? approach.minStaff : null;
  const max = Number.isInteger(profile?.max) && profile.max > 0 ? profile.max : null;

  if (approach.excluded) {
    return result('blocked', approach.excluded + evidence, 'Can the proposal use an allowed approach?');
  }
  if (topic.partnerRequired && profile?.partner === false) {
    return result('blocked', 'A qualifying research institution is required and the profile reports no partner.' + evidence,
      'Can a qualifying research institution join the project?');
  }
  if (minimum && max && max < minimum) {
    return result('blocked', `This approach requires at least ${minimum} people. The profile lists up to ${max} total.` + evidence,
      'Can the company assemble enough people to meet the minimum?');
  }
  if (topic.partnerRequired && profile?.partner !== true) {
    return result('clarify', 'A qualifying research institution is required. Partner status is unconfirmed.' + evidence,
      'Is a qualifying research institution available for this project?');
  }
  if (minimum && !max) {
    return result('clarify', `This approach requires at least ${minimum} people. Maximum project staffing is unconfirmed.` + evidence,
      'How many people can the company assemble for this project?');
  }
  if (!needs.length) {
    return result('clarify', 'Technical requirements for this approach need review.',
      approach.question || 'What capabilities does the source require for this approach?');
  }
  if (!available.size) {
    return result('clarify', 'No company capabilities have been documented for comparison.',
      'What experience can the company document for this approach?');
  }
  if (unknown.length) {
    return result(matched.length ? 'clarify' : 'lower',
      (matched.length ? 'Some capabilities match. ' : '') + 'Unconfirmed capabilities: ' + unknown.join(', ') + '.',
      approach.question || `What evidence can the company provide for ${unknown.join(', ')}?`);
  }
  return result('review', 'The profile documents the listed technical capabilities. Check the solicitation and confirm availability.',
    approach.question || 'What evidence and available staff would support a proposal?');
}

export function qualify(profile, topic, todayISO) {
  if (topic.heading) {
    return {status: 'heading', reason: 'This heading groups topics.', question: 'Which individual topic has a submission route?', approaches: []};
  }
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  if (isoDate.test(topic.deadline) && isoDate.test(todayISO) && topic.deadline < todayISO) {
    return {status: 'expired', reason: `The listed deadline passed on ${topic.deadline}.`,
      question: 'Is there a later deadline or a new solicitation revision?', approaches: []};
  }
  const available = capabilityKeys(profile?.capabilities);
  const approaches = (topic.approaches ?? []).map(approach => qualifyApproach(profile, topic, approach, available));
  const best = ['review', 'clarify', 'lower', 'blocked']
    .map(status => approaches.find(approach => approach.status === status)).find(Boolean);
  if (!best) {
    return {status: 'clarify', reason: 'No solution approaches have been assessed for this topic.',
      question: 'What requirements and solution approaches does the source list?', approaches};
  }
  // A term in background text is weaker than a match to a named work product.
  if (topic.source === 'sbir' && best.status !== 'blocked') {
    const title = knownLabels(topic.title);
    const supported = best.matched.filter(skill=>matches(skill,capabilityKeys(title)));
    const phaseGate = /\b(?:D2P2|direct[- ]to[- ]phase[- ](?:ii|2))\b/i.test(topic.title+' '+topic.summary);
    if (!topic.summary) return {status:'clarify',reason:'The public listing has no description. The title alone cannot establish fit.',
      question:'Does the source link to an actionable topic with a technical scope?',approaches:[]};
    if (!best.matched.length && !approaches.some(a=>a.status!=='blocked' && a.matched.length)) {
      return {status:'lower',reason:'No documented capability overlap found for the proposed work.'+
        (best.unknown.length?' Check '+best.unknown.slice(0,3).join(', ')+'.':' The vocabulary may miss specialist terms.'),
        question:'Does the source describe a deliverable your team has built before?',approaches};
    }
    if (best.name==='Reported scope' && title.length && !supported.length && best.matched.length===1 && !phaseGate)
      return {status:'lower',reason:'The title points to '+title.join(', ')+'. Only '+best.matched[0]+' overlaps with the profile in the description.',
        question:'Could the team contribute the matching work as a subcontractor?',approaches};
    if (phaseGate) return {status:'clarify',reason:'Direct-to-Phase-II language detected. Confirm prior feasibility work before investing time.',
      question:'Can the team document the equivalent of Phase I results for this specific scope?',approaches};
    if (best.status==='review' && topic.title && !supported.length && best.matched.length===1 && best.name==='Reported scope')
      return {status:'clarify',reason:'Only one capability appears in the description ('+best.matched[0]+'). The main deliverable is unconfirmed.',
        question:'Is the matching skill central to the work or mentioned only as background?',approaches};
  }
  if (best.status === 'review' && ['sbir','sam','grants'].includes(topic.source)) {
    const missing = !topic.summary ? 'the full scope' : !topic.deadline ? 'the submission deadline' :
      /\bphase\s+(?:ii|iii|2|3)\b/i.test(topic.phase + ' ' + topic.title) ? 'prior work and phase eligibility' :
      topic.source === 'grants' ? 'small business applicant eligibility' : null;
    if (missing) return {status:'clarify', reason:'Technical overlap found. Confirm ' + missing + '.',
      question:'What does the official notice say about ' + missing + '?', approaches};
  }
  const prefix = approaches.length > 1 ? best.name + '. ' : '';
  return {
    status: best.status,
    reason: prefix + best.reason,
    question: best.question,
    approaches,
  };
}

// Model output can flag a gap or surface a candidate. Only the notice and
// profile determine exclusions, and an answer belongs to this revision only.
export function groundedNeeds(summary, analysis) {
  const evidence = analysis?.evidence?.trim();
  if (!evidence || !summary?.includes(evidence) || !Array.isArray(analysis.needs)) return [];
  const text = normalize(evidence);
  return uniqueLabels(analysis.needs.filter(need => typeof need === 'string' &&
    normalize(need).length >= 2 && containsPhrase(text, normalize(need))));
}

function advisory(profile, topic, analysis) {
  const needs = groundedNeeds(topic.summary,analysis);
  if (!needs.length) return;
  const available = capabilityKeys(profile.capabilities);
  return {
    evidence: analysis.evidence, needs,
    matched: needs.filter(n=>matches(n,available)),
    unknown: needs.filter(n=>!matches(n,available)),
  };
}

export function resolveQualification(profile, topic, today, answer = null, analysis = null) {
  if (/^STTR$/i.test(topic.program)) topic = {...topic, partnerRequired:true};
  const result = {...qualify(profile,topic,today), canAnswer:false, answer:null};
  if (['expired','heading'].includes(result.status)) return result;
  if (/^forecast$/i.test(topic.program)) {
    return {...result,status:'watch', reason:'This is a procurement forecast. It indicates planned work only.',
      question:'Has the agency published an open solicitation?'};
  }
  if (result.status==='blocked') return result;
  if (!topic.summary?.trim() || !topic.deadline) {
    return {...result,status:'incomplete',reason: !topic.summary?.trim() ?
      'The listing lacks a description. Check the original scope before assessing fit.' :
      'The listing lacks a closing date. Verify whether submissions are open.',
      question:'Does the official notice provide the missing details?'};
  }

  const advice = advisory(profile,topic,analysis);
  if (advice) result.advice = advice;
  const path = ['review','clarify','lower'].map(s=>result.approaches.find(a=>a.status===s)).find(Boolean);
  if (['grants','sam'].includes(topic.source) && !advice?.matched.length &&
      !result.approaches.some(a=>a.status!=='blocked' && a.matched.length)) {
    return {...result,status:'lower',reason:'No documented overlap with the company profile. Specialist terminology may be missing.',
      question:'Does the official scope describe work your team can deliver?'};
  }
  if (!path) return result;
  const extraNeeds = (advice?.unknown ?? []).filter(n=>!matches(n,capabilityKeys(path.unknown)));
  if (result.status==='review' && extraNeeds.length) {
    result.status='clarify';
    result.reason='Codex advisory · Check whether these additional skills apply to this approach: '+extraNeeds.join(', ')+'.';
  } else if (result.status==='lower' && advice?.matched.length && !path.matched.length) {
    result.status='clarify';
    result.reason='Codex advisory · A source excerpt suggests a possible match: '+advice.matched.join(', ')+'. Confirm its relevance to the deliverable.';
  }
  if (result.status!=='clarify') return result;
  if (!path.matched.length && !path.unknown.length && !advice?.matched.length) return result;

  const scope = uniqueLabels([...path.unknown,...extraNeeds]);
  const checks = [];
  if (topic.partnerRequired && profile.partner!==true) checks.push('a qualifying research institution is available');
  if (/\b(?:D2P2|phase[- ](?:ii(?:i|b)?|2|3))\b/i.test([topic.title,topic.phase].join(' ')) ||
      /\b(?:D2P2|direct[- ]to[- ]phase[- ](?:ii|2))\b/i.test(topic.summary))
    checks.push('you can document the required prior work and phase eligibility');
  if (topic.source==='grants') checks.push('the notice allows your organization to apply');
  const name = path.name==='Reported scope' ? 'this work' : path.name;
  checks.push('your team can deliver '+name+(scope.length?' including '+scope.join(', '):''));
  result.canAnswer=true;
  result.question='Can you confirm that '+checks.join(' and ')+'?';
  const resolutions = {
    yes:['review','You confirmed this route for this opportunity. Verify evidence and staffing before applying.'],
    no:['lower','You reported that this route is not feasible for this opportunity.'],
    partner:['teaming','You need a partner for this work. Confirm all partnership and eligibility requirements before proceeding.'],
  };
  if (!Object.hasOwn(resolutions,answer)) return result;
  const [status,reason]=resolutions[answer];
  // Keep the original requirements and skill evidence visible after adjudication.
  return {...result,status,reason,answer,approaches:result.approaches.map(a=>
    a===path ? {...a,status,reason,question:result.question} : a)};
}

// Within the same verdict put an explicit solution route ahead of incidental mentions.
export function reviewPriority({qualification,summary,title}) {
  if (!summary) return -1;
  const named=capabilityKeys(knownLabels(title));
  return Math.max(0,...qualification.approaches.filter(a=>a.status!=='blocked'&&a.matched.length).map(a=>
    (a.name!=='Reported scope'?4:0) + (a.matched.some(m=>matches(m,named))?2:0) + Math.min(2,a.matched.length)));
}

// The same award objects are compared against every topic during a view.
const labelsByAward = new WeakMap();
function awardLabels(award) {
  if (!labelsByAward.has(award)) labelsByAward.set(award,
    uniqueLabels([...(award.capabilities ?? []), ...knownLabels(`${award.title} ${award.summary}`)]));
  return labelsByAward.get(award);
}

function companyEvidence(company, available) {
  const companyMatch = (company.capabilities ?? []).filter(label => matches(label, available));
  const awards = (company.awards ?? []).map(award => ({
    award,
    matched: awardLabels(award).filter(label => matches(label, available)),
  })).filter(({matched}) => matched.length)
    .sort((a, b) => b.matched.length - a.matched.length || b.award.year - a.award.year);
  return {awards, companyMatch};
}

export function peers(profile, companies) {
  const available = capabilityKeys(profile?.capabilities);
  const employeesKnown = count => Number.isInteger(count) && count > 0;
  const hasRange = employeesKnown(profile?.core) && employeesKnown(profile?.max) && profile.core <= profile.max;

  return companies.map(company => {
    const {awards, companyMatch} = companyEvidence(company, available);
    const count = company.employees;
    const known = employeesKnown(count);
    const inRange = hasRange && known && count >= profile.core && count <= profile.max;
    const sizeScore = inRange ? 2 : known && hasRange ? 0 : 1;
    const distance = known && hasRange ? Math.max(profile.core - count, count - profile.max, 0) : 0;
    const bestAward = awards[0];
    const overlap = bestAward?.matched ?? companyMatch;
    const size = known
      ? `${count} reported employees${hasRange ? (inRange ? ', within your staffing range' : ', outside your staffing range') : ''}. Award staffing is unknown.`
      : 'Reported headcount unavailable.';
    const evidence = bestAward
      ? `Related award: ${bestAward.award.title} (${bestAward.award.year}), covering ${overlap.join(', ')}.`
      : overlap.length ? `Documented overlap: ${overlap.join(', ')}.` : 'No documented capability overlap yet.';
    return {company, reason: evidence + ' ' + size, relevance: Boolean(overlap.length), sizeScore, distance, awards, overlap};
  }).sort((a, b) => Number(b.relevance) - Number(a.relevance)
    || b.sizeScore - a.sizeScore || b.awards.length - a.awards.length || b.overlap.length - a.overlap.length
    || a.distance - b.distance || a.company.name.localeCompare(b.company.name))
    .map(({company, reason}) => ({...company, reason}));
}

export function awardLinks(topic, companies) {
  if (topic.heading || !topic.approaches?.length) return [];
  const viable = topic.approaches.filter(approach => !approach.excluded);
  if (!viable.length) return [];
  const needed = capabilityKeys(viable.flatMap(approach => approach.needs ?? []));
  const context = capabilityKeys(knownLabels(topic.title));
  return companies.map(company => {
    const evidence = companyEvidence(company, needed);
    const secondary = context.size ? companyEvidence(company, context) : {awards:[]};
    return {
      id: company.id,
      awardId: (evidence.awards[0] ?? secondary.awards[0])?.award.id,
      overlap: (evidence.awards[0] ?? secondary.awards[0])?.matched,
      score: (evidence.awards[0]?.matched.length ?? 0) * 4 + (secondary.awards[0]?.matched.length ?? 0),
    };
  }).filter(({score}) => score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .map(({id,awardId,overlap}) => ({id,awardId,overlap}));
}

export function related(topic,companies){
  return awardLinks(topic,companies).map(link=>link.id);
}

const negativeEvidence = /\b(?:no experience|lack(?:s|ing)?|without experience|not (?:experienced|qualified)|does not (?:have|provide|offer|support)|do not (?:have|provide|offer|support))\b/i;

export function extractProfile(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const explicitName = lines.find(line => /^(?:company(?: name)?|organization(?: name)?|business(?: name)?)\s*:/i.test(line));
  const name = explicitName
    ? explicitName.slice(explicitName.indexOf(':') + 1).trim()
    : lines.find(line => /\b(?:LLC|Inc\.?|Corp\.?|Ltd\.?|LLP)\s*$/i.test(line) && line.length <= 100) ?? '';
  const capabilities = [];
  let capabilitySection = false;
  for (const line of lines) {
    if (line === explicitName || line === name || /(?:@|https?:\/\/)/i.test(line)) continue;
    const heading = /^(?:core (?:capabilities|competencies)|capabilities|competencies|technical skills|skills)\s*(?::\s*(.*))?$/i.exec(line);
    if (heading) capabilitySection = true;
    else if (/^[\p{L}][\p{L}\s&/]{2,50}:\s*/u.test(line)) capabilitySection = false;
    const content = heading ? heading[1] ?? '' : line;
    for (const clause of content.split(/(?<=[.!?;])\s+/)) {
      if (negativeEvidence.test(clause)) continue;
      const known = knownLabels(clause.replace(/\bautomated testing\b(?! of )/gi,'automated software testing'));
      capabilities.push(...known);
      if (capabilitySection && !known.length && (heading || /^\s*[-*•]/.test(clause))) {
        capabilities.push(...clause.replace(/^\s*[-*•]+\s*/, '').split(/[,;|]/)
          .map(item => item.trim()).filter(item => item.length >= 3 && item.length <= 75 && !/\d{3}|[.!?]$/.test(item)));
      }
    }
  }
  return {name, capabilities: uniqueLabels(capabilities).slice(0, 50)};
}

const software = /\bsoftware\b/i;
const hardware = /\b(?:hardware|physical (?:instrument|device|sensor)|spaceflight (?:instrument|sensor))\b/i;
const exclusion = /\b(?:exclud\w*|prohibit\w*|ineligible|not (?:be )?(?:allowed|accepted|responsive|eligible|considered)|will not (?:accept|consider))\b/i;
const negatedExclusion = /\b(?:no exclusion|not (?:be )?(?:excluded|prohibited|ineligible))\b/i;
const alternative = /\b(?:software(?: library)? or (?:an? )?hardware|hardware(?: prototype)? or (?:an? )?software)\b/i;
const explicitMinimum = /\b(?:at least|a minimum of|minimum(?: staffing)?(?: of| is)?|requires)\s+(\d{1,3})\s+(?:(?:full[ -]time|qualified)\s+)?(?:people|staff(?: members)?|personnel|FTEs?|team members)\b/i;

export function inferApproaches(text, title='') {
  const source = String(text ?? '').trim();
  if (!source) return [];
  const passages = source.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map(part => part.trim()).filter(Boolean);
  const exclusionPassage = passages.find(part => /\bsoftware[ -]only\b/i.test(part)
    && exclusion.test(part) && !negatedExclusion.test(part));
  const distinctOptions = passages.some(part => alternative.test(part))
    || (passages.some(part => /^(?:[-*•]\s*)?software (?:approach|option)\s*:/i.test(part))
      && passages.some(part => /^(?:[-*•]\s*)?hardware (?:approach|option)\s*:/i.test(part)));

  const makeApproach = (name, relevant, defaults, excluded) => {
    const needs = uniqueLabels(relevant.flatMap(knownLabels));
    const required = relevant.find(part => explicitMinimum.test(part) && !/\b(?:estimat\w*|recommend\w*|typical|expect\w*)\b/i.test(part));
    const minStaff = required ? Number(explicitMinimum.exec(required)[1]) : undefined;
    const evidence = (excluded || required || relevant.find(part => knownLabels(part).length) || relevant[0] || source)
      .replace(/\s+/g, ' ').slice(0, 450);
    return {
      name,
      needs: needs.length ? needs : defaults,
      question: '',
      evidence,
      ...(excluded ? {excluded: 'The source excludes software-only proposals.'} : {}),
      ...(minStaff ? {minStaff} : {}),
    };
  };

  // Enumerated technology options can occur in one sentence with example use cases later.
  const tools=passages.find(part=>/\btechnologies of interest include\b/i.test(part)
    && /\bsoftware (?:tools|libraries)\b/i.test(part) && /\b(?:cards|accelerator devices)\b/i.test(part));
  if (tools && !exclusionPassage && /\b(?:avionics|spaceflight|spacecraft)\b/i.test(source)) {
    const constraints=passages.filter(p=>/\b(?:all proposals|both approaches)\b/i.test(p));
    const library=makeApproach('Onboard software tools and libraries',[tools,...constraints],[]);
    const boards=makeApproach('Hardware expansion',[tools,...constraints],[]);
    library.needs=['Flight software',...(/\b(?:improve|optimize)\b[^.]{0,80}\bperformance\b/i.test(tools)?['Processor optimization']:[])];
    library.question='Can the team benchmark a software library on the target processor and demonstrate a measurable improvement?';
    boards.needs=['Flight computer hardware','Hardware prototyping'];
    return [library, boards];
  }

  if (exclusionPassage || distinctOptions) {
    const common = passages.filter(part => !software.test(part) && !hardware.test(part)
      && /\b(?:both approaches|all approaches|all proposals)\b/i.test(part));
    const softwareEvidence = passages.filter(part => software.test(part) && !hardware.test(part) && part !== exclusionPassage);
    const hardwareEvidence = passages.filter(part => hardware.test(part) && !software.test(part));
    return [
      makeApproach('Software only', [...softwareEvidence, ...common], ['Software development'], exclusionPassage),
      makeApproach('Hardware approach', [...hardwareEvidence, ...common], ['Hardware prototyping']),
    ];
  }
  const scope=makeApproach('Reported scope', passages, []);
  scope.needs=uniqueLabels([...knownLabels(title),...scope.needs]);
  if (!scope.minStaff && knownLabels(title).length) scope.evidence=title+' — '+scope.evidence;
  return [scope];
}
