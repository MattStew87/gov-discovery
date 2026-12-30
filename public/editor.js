import { button, escapeHtml, meta, request } from './view.js';

export function emailAddress(company) {
  const address = company.contact?.email;
  return /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}$/i.test(address || '') ? address : '';
}

export function openEditor({ company, topic, profile, codex, draft, connect, close }) {
  const dialog = document.getElementById('editor');
  const email = emailAddress(company);
  const subject = 'Introduction from ' + profile.name;
  dialog.innerHTML = `<div class="dialog-header">
      <h2 id="draft-title">Draft introduction</h2>
      ${button('close-editor', 'Close', 'class="quiet"')}
    </div>
    <div class="stack draft-body">
      <div class="stack">
        <h3>${escapeHtml(company.name)}</h3>
        <p>${email ? meta([company.contact.name, email]) : 'No email selected. Verify a recipient before sending.'}</p>
        ${topic ? `<p>About · ${escapeHtml(topic.title)}</p>` : ''}
      </div>
      <label class="field">Message
        <textarea id="draft-text" rows="9" maxlength="5000" autofocus></textarea>
      </label>
      ${
        codex.signedIn
          ? `<details id="refinement">
        <summary>Refine with Codex</summary>
        <form class="stack">
          <label class="field">What should change?
            <input name="instruction" maxlength="500" placeholder="Make it shorter and ask about subcontracting" required>
          </label>
          <small>Send this draft, your instructions, profile, selected awards and linked opportunity to Codex. Account usage may apply.</small>
          <div><button type="submit">Suggest revision</button></div>
        </form>
        <div id="suggestion" class="stack" hidden>
          <h3>Suggested revision</h3>
          <p></p>
          <div class="row">${button('accept', 'Use revision', 'class="primary"')}${button('reject', 'Keep original')}</div>
        </div>
      </details>`
          : button('connect', 'Connect Codex to refine', 'class="quiet justify-self-start"')
      }
      <p id="draft-status" role="status" hidden></p>
    </div>
    <div class="profile-footer">
      <small>Unsent · Kept until you reload</small>
      <div class="row">
        ${button('copy', 'Copy draft', email ? '' : 'class="primary"')}
        ${email ? '<a id="email-draft">Open in email</a>' : ''}
      </div>
    </div>`;
  const field = dialog.querySelector('#draft-text');
  const status = dialog.querySelector('#draft-status');
  const mail = dialog.querySelector('#email-draft');
  const copy = dialog.querySelector('[data-action=copy]');
  const form = dialog.querySelector('form');
  const suggestion = dialog.querySelector('#suggestion');
  function report(text = '', error = false) {
    status.hidden = !text;
    status.className = error ? 'field-error' : 'helper';
    status.textContent = text;
  }
  function sync() {
    draft.text = field.value;
    copy.disabled = !draft.text.trim();
    if (mail) {
      mail.hidden = copy.disabled;
      mail.href =
        'mailto:' +
        email +
        '?subject=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(draft.text);
    }
    if (form) {
      field.readOnly = draft.pending;
      form.hidden = Boolean(draft.revision);
      form.querySelector('button').disabled = draft.pending || copy.disabled;
      form.querySelector('button').textContent = draft.pending ? 'Revising…' : 'Suggest revision';
      form.elements.instruction.disabled = draft.pending;
      suggestion.hidden = !draft.revision;
      suggestion.querySelector('p').textContent = draft.revision || '';
    }
  }
  draft.refresh = () => {
    sync();
    if (draft.revision) suggestion.scrollIntoView({ block: 'nearest' });
    if (draft.error) report(draft.error, true);
  };
  field.value = draft.text;
  field.oninput = () => {
    draft.revision = null;
    report();
    sync();
  };
  if (form) {
    form.elements.instruction.value = draft.instruction || '';
    form.elements.instruction.oninput = (e) => {
      draft.instruction = e.target.value;
    };
    const panel = dialog.querySelector('#refinement');
    panel.open = Boolean(draft.pending || draft.revision || draft.instruction);
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (draft.pending || !draft.text.trim()) return;
      const instruction = form.elements.instruction.value.trim();
      if (!instruction) return report('Describe how you want to change the draft.', true);
      draft.error = null;
      draft.pending = true;
      report();
      sync();
      try {
        const result = await request('draft', {
          ai: true,
          companyId: company.id,
          topicId: topic?.id,
          draft: draft.text,
          instruction,
        });
        draft.revision = result.text;
      } catch (error) {
        draft.error = error.message;
      } finally {
        draft.pending = false;
        draft.refresh?.();
      }
    };
  }
  dialog.onclick = async (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'close-editor' || action === 'connect') {
      dialog.close(action);
    } else if (action === 'accept' || action === 'reject') {
      if (action === 'accept') field.value = draft.revision;
      draft.revision = null;
      draft.instruction = form.elements.instruction.value = '';
      form.parentElement.open = false;
      sync();
      report(action === 'accept' ? 'Revision applied.' : 'Original kept.');
      field.focus();
    } else if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(draft.text);
        report('Draft copied.');
      } catch {
        field.select();
        report('Your browser blocked clipboard access. Copy the selected text manually.', true);
      }
    }
  };
  dialog.returnValue = '';
  dialog.onclose = () => {
    const goToCodex = dialog.returnValue === 'connect';
    delete draft.refresh;
    dialog.replaceChildren();
    dialog.onclick = dialog.onclose = null;
    close();
    if (goToCodex) connect();
  };
  dialog.showModal();
  draft.refresh();
}
