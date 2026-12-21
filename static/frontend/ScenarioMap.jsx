import React, {useState} from 'react';
import {OUTCOMES, scenarioGrid} from './scenario-map.mjs';

// Grid of every rehearsed slip. Each cell has a text label, not just a colour, and is a button.
export default function ScenarioMap({rows, combined}) {
  const {keys, cells} = scenarioGrid(rows, combined);
  const [picked, setPicked] = useState(null);
  if (!keys.length) return null;
  return <div className="scenario-map">
    <h3>Scenario Map</h3>
    <p className="help">Each cell is a hypothetical slip: one issue (diagonal) or two together. Jira is unchanged.</p>
    <div className="map-scroll"><table>
      <thead><tr><th scope="col"><span className="sr-only">Issue</span></th>{keys.map(k => <th key={k} scope="col">{k}</th>)}</tr></thead>
      <tbody>{cells.map((row, i) => <tr key={keys[i]}><th scope="row">{keys[i]}</th>{row.map((cell, j) => <td key={j}>{cell &&
        <button type="button" className={'map-cell '+OUTCOMES[cell.outcome].tone} aria-pressed={picked?.id===cell.id}
          aria-label={`${cell.issues.join(' and ')} slip${cell.issues.length>1?'':'s'}: ${OUTCOMES[cell.outcome].label}`}
          onClick={() => setPicked(cell)}>{OUTCOMES[cell.outcome].short}</button>}</td>)}</tr>)}</tbody>
    </table></div>
    <p className="map-legend">{Object.values(OUTCOMES).map(o => <span key={o.short} className={'pill '+o.tone}>{o.short}: {o.label}</span>)}</p>
    {picked && <div className="notice" role="status"><strong>{picked.issues.join(' + ')} slip{picked.issues.length>1?'':'s'}: {OUTCOMES[picked.outcome].label}</strong><p>{picked.reason}</p></div>}
  </div>;
}
