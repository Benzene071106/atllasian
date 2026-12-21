import React, {useEffect, useState} from 'react';
import {invoke} from '@forge/bridge';

export default function IssueDependents() {
  const [data,setData] = useState(null);
  useEffect(()=>{invoke('issueDependents').then(r=>r?.ok&&setData(r.data)).catch(()=>{});},[]);
  if (!data) return null;
  const n = data.approved, more = data.complete ? '' : '+';
  if (!n) return <div className="notice"><p>No approved launch claims depend on this issue.</p></div>;
  return <div className="notice bad" role="status"><strong>{n}{more} approved launch claim{n===1&&!more?'':'s'} depend{n===1&&!more?'s':''} on this issue</strong><p>Moving it out of the release will hold {n===1&&!more?'it':'them'}.</p></div>;
}
