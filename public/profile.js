import { escapeHtml, option, request, formatNumbers } from './view.js';

const fileIcon = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8L14 2z M14 2v6h6 M8 13h8 M8 17h5"/></svg>`;

function fields(profile, editing) {
  const partner = String(profile.partner);
  return `<label class="field">Company name
    <input name="company" required maxlength="300" autocomplete="organization" value="${escapeHtml(profile.name)}">
  </label>
  <label class="field">Capabilities
    <textarea name="skills" rows="3" required placeholder="Add a skill, then a comma or a new line">${escapeHtml(profile.capabilities.join(', '))}</textarea>
    <small>${profile.capabilities.length ? 'Check the list and add any missing skills.' : 'No skills recognized. Enter the work your team can deliver.'} Separate skills with commas or new lines.</small>
  </label>
  <div class="form-grid">
    <label class="field">Core team size
      <input name="core" type="number" inputmode="numeric" min="2" max="50" value="${profile.core ?? ''}" required placeholder="2–50">
      <small>People on staff today.</small>
    </label>
    <label class="field">Project team limit
      <input name="max" type="number" inputmode="numeric" min="2" max="50" value="${profile.max ?? ''}" required placeholder="2–50">
      <small>Include core staff and contractors.</small>
    </label>
  </div>
  <details class="partner-fields">
    <summary>STTR research partner (optional)</summary>
    <label class="field">Can a research institution join your team?
    <select name="partner">${option('', 'Unsure', partner)}${option('true', 'Yes, confirmed', partner)}${option('false', 'No, unavailable', partner)}</select></label>
    <p>STTR projects require a research partner, such as a university. If you’re unsure, check each opportunity separately. Choose “No” to rule out work requiring a partner.</p>
  </details>
  ${
    editing
      ? `<details><summary>Notes for Codex (optional)</summary>
    <label class="field">Project interests
    <textarea name="ideas" maxlength="3000" rows="2" placeholder="What kind of work would you like to explore?">${escapeHtml(profile.ideas)}</textarea>
    <small>Included when you use Codex. These notes do not affect automatic matching.</small></label>
  </details>`
      : ''
  }
  `;
}

export function companyForm(container, profile, onSave) {
  const editing = Boolean(profile);
  container.innerHTML = `<form id="profile-form" class="company-form">
    ${
      editing
        ? ''
        : `<div class="stack">
      <h1 id="setup-title">Set up your company</h1>
      <p id="setup-hint">Find federal research opportunities that match your team.</p>
    </div>`
    }
    <input type="file" accept=".pdf,application/pdf" id="profile-pdf" class="sr-only" tabindex="-1" aria-label="Capability statement PDF">
    <div id="pick-pdf" class="upload" ${editing ? 'hidden' : ''}>
      ${fileIcon}
      <strong>Drop your capability statement here</strong>
      <button type="button" class="primary" data-choose>Choose PDF</button>
      <small>Text PDF · 10 MB · 20 pages max</small>
    </div>
    <div id="selected-pdf" class="row split" ${editing ? '' : 'hidden'}>
      <span class="filename">${fileIcon}<span>${editing ? 'Capability statement' : ''}</span></span>
      <button type="button" data-choose>${editing ? 'Replace PDF' : 'Change PDF'}</button>
    </div>
    <p class="micro-progress" role="status" hidden>Reading your PDF on this computer…</p>
    <p class="field-error" role="alert" hidden></p>
    <div id="profile-fields" class="stack" ${editing ? '' : 'hidden'}>${editing ? fields(profile, true) : ''}</div>
    <div class="profile-footer" ${editing ? '' : 'hidden'}>
      <small>${editing ? 'Profile changes update your matches.' : 'Checks SBIR/STTR and Grants.gov.'}</small>
      <button type="submit" class="primary">${editing ? 'Save profile' : 'Find opportunities'}</button>
    </div>
    ${editing ? '' : '<p class="privacy">Your PDF stays on this computer. No sign‑in required.</p>'}
  </form>`;
  const form = container.querySelector('#profile-form');
  const pick = form.querySelector('#pick-pdf'),
    selected = form.querySelector('#selected-pdf');
  const input = form.querySelector('#profile-pdf'),
    output = form.querySelector('#profile-fields');
  const error = form.querySelector('.field-error'),
    progress = form.querySelector('[role=status]');
  const submit = form.querySelector('[type=submit]');
  formatNumbers(form);

  function message(text = '') {
    error.hidden = !text;
    error.textContent = text;
    if (text) error.scrollIntoView({ block: 'nearest' });
  }
  function busy(value) {
    form.setAttribute('aria-busy', String(value));
    for (const control of form.elements) control.disabled = value;
    progress.hidden = !value;
  }
  async function read(files) {
    if (form.getAttribute('aria-busy') === 'true') return;
    const file = files[0];
    if (!file) return;
    if (files.length !== 1 || !/\.pdf$/i.test(file.name))
      return message('Choose one capability statement in PDF format.');
    if (file.size > 10 * 1024 * 1024) return message('Choose a PDF smaller than 10 MB.');
    message();
    progress.textContent = 'Reading your PDF on this computer…';
    busy(true);
    try {
      const extracted = await request('extract', file, true);
      if (!form.isConnected) return;
      const previous = form.elements;
      const draft = {
        ...extracted,
        core: previous.core?.value,
        max: previous.max?.value,
        ideas: previous.ideas?.value ?? '',
        partner: previous.partner?.value,
      };
      output.innerHTML = fields(draft, editing);
      if (!editing) {
        form.querySelector('#setup-title').textContent = 'Review your company';
        form.querySelector('#setup-hint').textContent = 'Confirm your skills and team size.';
        form.querySelector('.privacy').hidden = true;
      }
      selected.querySelector('.filename span').textContent = file.name;
      selected.hidden = output.hidden = form.querySelector('.profile-footer').hidden = false;
      pick.hidden = true;
      form.dataset.dirty = 'true';
      form.elements.company.focus({ preventScroll: true });
      formatNumbers(output);
    } catch (e) {
      message(e.message);
    } finally {
      busy(false);
    }
  }

  for (const chooser of form.querySelectorAll('[data-choose]')) chooser.onclick = () => input.click();
  input.onchange = () => {
    read(input.files);
    input.value = '';
  };
  pick.ondragover = (e) => {
    e.preventDefault();
    pick.classList.add('dragging');
  };
  pick.ondragleave = () => pick.classList.remove('dragging');
  pick.ondrop = (e) => {
    e.preventDefault();
    pick.classList.remove('dragging');
    read(e.dataTransfer.files);
  };
  form.oninput = (e) => {
    if (e.target !== input) form.dataset.dirty = 'true';
    if (form.elements.max) form.elements.max.setCustomValidity('');
    message();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (output.hidden || submit.disabled) return;
    const data = new FormData(form);
    const core = Number(data.get('core')),
      max = Number(data.get('max'));
    if (core > max) {
      form.elements.max.setCustomValidity('Include everyone on the core team in the project total.');
      form.elements.max.reportValidity();
      return;
    }
    const name = data.get('company').trim();
    const capabilities = [
      ...new Set(
        data
          .get('skills')
          .split(/[,\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    if (!name || !capabilities.length) return message('Enter your company name and at least one capability.');
    const next = {
      name,
      capabilities,
      core,
      max,
      ideas: data.get('ideas') || '',
      partner: data.get('partner') ? data.get('partner') === 'true' : null,
    };
    message();
    progress.textContent = 'Saving your company profile…';
    busy(true);
    try {
      const state = await request('profile', next);
      delete form.dataset.dirty;
      onSave(state);
    } catch (e) {
      message(e.message);
    } finally {
      busy(false);
    }
  };
}
