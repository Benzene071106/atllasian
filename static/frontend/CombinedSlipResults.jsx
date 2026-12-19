import React from 'react';

export default function CombinedSlipResults({rows,labels}) {
  if (!rows?.length) return null;
  return <details>
    <summary>Two issues slip together ({rows.length})</summary>
    <ul>{rows.map(row => <li key={row.issueKeys.join('/')}>
      <h3>{row.issueKeys.join(' + ')}</h3>
      <strong>{labels[row.outcome] ?? 'Hold'}</strong>
      <p>{row.reason}</p>
    </li>)}</ul>
  </details>;
}
