import React, { useState } from 'react';
import ForgeReconciler, { Button, Heading, Label, SectionMessage, Stack, Text, Textfield } from '@forge/react';
import { invoke } from '@forge/bridge';

function App() {
  const [reference, setReference] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function check() {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const value = await invoke('readIssue', { reference: reference.trim() });
      setResult(value);
    } catch {
      setError('Unable to read the issue. Check the issue key, Jira installation and permissions.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack space="space.200">
      <Heading size="large">Launch Proof</Heading>
      <Text>Verify before you promise.</Text>
      <SectionMessage appearance="information" title="Development connection check">
        <Text>This is the initial Jira evidence reader, not the final claim dashboard.</Text>
      </SectionMessage>
      <Label labelFor="issue-reference">Jira issue key or ID</Label>
      <Textfield id="issue-reference" name="issue-reference" value={reference}
        onChange={event => setReference(event.target.value)} isDisabled={busy} />
      <Button appearance="primary" onClick={check} isDisabled={busy || !reference.trim()}>
        {busy ? 'Checking...' : 'Read Jira evidence'}
      </Button>
      {error ? <SectionMessage appearance="error" title="Connection check failed"><Text>{error}</Text></SectionMessage> : null}
      {result?.state === 'UNKNOWN' ? <SectionMessage appearance="warning" title="Unverified"><Text>{result.reason}</Text></SectionMessage> : null}
      {result?.state === 'AVAILABLE' ? (
        <SectionMessage appearance="success" title="Jira evidence received">
          <Text>Issue: {result.evidence.key} (ID: {result.evidence.id})</Text>
          <Text>Status: {result.evidence.statusName} (ID: {result.evidence.statusId})</Text>
          <Text>Fix versions: {result.evidence.fixVersions.map(v => v.name + ' (' + v.id + ')').join(', ') || 'None'}</Text>
        </SectionMessage>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(<App />);
