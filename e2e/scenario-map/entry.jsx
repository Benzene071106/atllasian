import React from 'react';
import {createRoot} from 'react-dom/client';
import '../../static/frontend/style.css';
import ScenarioMap from '../../static/frontend/ScenarioMap.jsx';
const rows=[{issueKey:'CN-1',outcome:'HOLD',reason:'CN-1 carries both promises.'},{issueKey:'CN-2',outcome:'EMAIL_FALLBACK_READY',reason:'The approved CSV email survives.'},{issueKey:'CN-8',outcome:'COPY_ONLY',reason:'Approved wording only.'}];
const combined=[{issueKeys:['CN-1','CN-2'],outcome:'HOLD',reason:'Both slip.'},{issueKeys:['CN-1','CN-8'],outcome:'HOLD',reason:'Both slip.'},{issueKeys:['CN-2','CN-8'],outcome:'COPY_ONLY',reason:'Wording only.'}];
createRoot(document.getElementById('root')).render(<main><ScenarioMap rows={rows} combined={combined}/></main>);
