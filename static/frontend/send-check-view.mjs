import { recordLaunchDraft, checkQueuedDraft } from '../../src/launch-send-check.mjs';

export function mountSendCheck(root, loadCopy, sample = '') {
  root.innerHTML = `
    <div class="send-grid">
      <section>
        <label for="send-original">Original launch email</label>
        <textarea id="send-original" rows="5" maxlength="16000"></textarea>
        <button type="button" id="send-record">Record approved draft</button>
      </section>
      <section>
        <label for="send-queued">Text currently queued to send</label>
        <textarea id="send-queued" rows="5" maxlength="16000"></textarea>
        <button type="button" id="send-check">Check queued copy</button>
      </section>
    </div>
    <p class="send-result" data-state="waiting" role="status">Record the approved draft to start.</p>
    <div id="send-correction" hidden>
      <label for="send-expected">Checked wording for this draft</label>
      <textarea id="send-expected" rows="5" readonly></textarea>
      <button type="button" id="send-select">Select checked wording</button>
    </div>`;
  const pick = selector => root.querySelector(selector);
  const original = pick('#send-original');
  const queued = pick('#send-queued');
  const recordButton = pick('#send-record');
  const checkButton = pick('#send-check');
  const result = pick('[role=status]');
  const correction = pick('#send-correction');
  const expected = pick('#send-expected');
  original.value = queued.value = sample;
  let record;
  let busy = false;
  let generation = 0;

  function status(state, text) {
    result.dataset.state = state;
    result.textContent = text;
    correction.hidden = true;
    expected.value = '';
  }
  function updateControls() {
    recordButton.disabled = busy || !original.value.trim();
    checkButton.disabled = busy || !record || !queued.value.trim();
    original.disabled = queued.disabled = busy;
  }
  function invalidate() {
    generation++;
    status('waiting', record ? 'Recheck the queued copy before sending.' : 'Record the approved draft to start.');
    updateControls();
  }
  async function run(recording) {
    if (busy) return;
    if (recording) record = undefined;
    busy = true;
    const sequence = ++generation;
    status('waiting', 'Reading current release evidence...');
    updateControls();
    try {
      const copy = await loadCopy(recording);
      if (sequence !== generation) return;
      if (recording) {
        record = recordLaunchDraft(original.value, copy);
        status('waiting', 'Draft recorded. Paste the exact queued text and check it before sending.');
      } else {
        const check = checkQueuedDraft(record, queued.value, copy);
        const issues = [...new Set(check.corrections.flatMap(item => item.failures.map(failure => failure.issueKey)))];
        const evidence = issues.length ? ' Changed Jira evidence: ' + issues.join(', ') + '.' : '';
        const checked = check.ready && check.checkedAt ? ' Checked ' + new Date(check.checkedAt).toLocaleTimeString() + '.' : '';
        status(check.ready ? 'ready' : 'hold', (check.ready ? 'Ready for handoff. ' : 'Hold. ') + check.reason + evidence + checked);
        if (check.expected !== undefined && check.corrections.length) {
          expected.value = check.expected;
          correction.hidden = false;
        }
      }
    } catch (error) {
      if (sequence === generation) status('hold', 'Hold. ' + error.message);
    } finally {
      busy = false;
      updateControls();
    }
  }

  original.addEventListener('input', () => { record = undefined; invalidate(); });
  queued.addEventListener('input', invalidate);
  recordButton.addEventListener('click', () => void run(true));
  checkButton.addEventListener('click', () => void run(false));
  pick('#send-select').addEventListener('click', () => { expected.focus(); expected.select(); });
  updateControls();
  return invalidate;
}
