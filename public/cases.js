(()=>{const $=id=>document.getElementById(id);let cases=[],register=[],editing=null,revision=0;const active=c=>c.stage!=='Closed';const today=()=>{let d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};const nextDay=(from=today())=>{let d=new Date(from+'T12:00:00');d.setDate(d.getDate()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};const fields=['affectedSpot','rego','carModel','residentName','residentApartment','residentPhone','reportedDate','noticeDate','nextCheck','lastChecked','temporarySpot','notes','stage'];const checks=['temporaryConfirmed','residentContacted','residentReturned'];
async function load(){const [r,s]=await Promise.all([fetch('/api/cases'),fetch('/api/registry')]);if(!r.ok||!s.ok)throw Error('Could not load parking cases');cases=(await r.json()).cases;register=(await s.json()).spots;$('newCase').disabled=false;render();window.dispatchEvent(new CustomEvent('parking-cases-updated',{detail:cases}));}
function nextAction(c) {
  if (!active(c)) return 'Case closed';
  if (c.stage === 'Vehicle moved') return c.residentContacted ? 'Confirm the resident has returned to their bay' : 'Notify the resident that their bay is available';
  if (c.stage === 'Reported') return 'Issue a parking notice';
  return c.nextCheck ? 'Check whether the vehicle has moved on ' + c.nextCheck : 'Arrange the next vehicle check';
}
function render() {
  const query = $('caseSearch').value.trim().toLowerCase();
  const filter = $('caseFilter').value;
  const due = c => active(c) && c.nextCheck && c.nextCheck <= today();
  const list = cases.filter(c => {
    const inGroup = filter === 'all' || (filter === 'active' && active(c)) ||
      (filter === 'closed' && !active(c)) || (filter === 'due' && due(c));
    return inGroup && [c.affectedSpot,c.rego,c.residentName,c.temporarySpot].some(v => String(v || '').toLowerCase().includes(query));
  }).sort((a,b) => Number(active(b))-Number(active(a)) || Number(Boolean(due(b)))-Number(Boolean(due(a))));
  $('caseCounts').textContent = 'Showing ' + list.length + ' of ' + cases.length + ' recorded incidents';
  const rows = $('caseRows');
  rows.replaceChildren();
  for (const c of list) {
    const card = document.createElement('article');
    card.className = 'incidentCard';
    const line = (tag, value) => {
      const el = document.createElement(tag);
      el.textContent = value;
      card.append(el);
      return el;
    };
    line('h3', 'Bay ' + c.affectedSpot + ' · ' + c.stage);
    line('p', 'Unauthorised rego: ' + (c.rego || 'Not recorded') + ' · Resident: ' + (c.residentName || 'Not recorded'));
    line('p', 'Temporary parking location: ' + (c.temporarySpot ? c.temporarySpot + (active(c) ? '' : ' (released)') : 'None allocated'));
    if (c.temporarySpot && hasAssignee(register.find(s => s.number === c.temporarySpot))) line('p','Temporary bay assigned to another resident').className = 'temporaryOwnerWarning';
    if (active(c)) line('p', 'Next step: ' + nextAction(c));
    const button = line('button','View case and history');
    button.type = 'button';
    button.setAttribute('aria-label','View case and history for bay ' + c.affectedSpot);
    button.onclick = () => open(c);
    rows.append(card);
  }
  if (!list.length) {
    rows.textContent = cases.length ? 'No incidents match these filters. ' : 'No incidents recorded yet.';
    if (cases.length) {
      const reset = document.createElement('button');
      reset.textContent = 'Show all recorded incidents';
      reset.onclick = () => { $('caseSearch').value = ''; $('caseFilter').value = 'all'; render(); $('caseSearch').focus(); };
      rows.append(reset);
    }
  }
}
const spotCode=value=>String(value||'').trim().toUpperCase().replace(/\s+/g,'');
function hasAssignee(s){return !!s&&[s,...s.sourceRecords||[]].some(r=>['resident','apartment','ownerName','ownerApartment','renterName','renterApartment'].some(k=>String(r[k]||'').trim()));}
function temporaryWarning(){const number=spotCode($('case-temporarySpot').value),s=register.find(s=>s.number===number),target=$('temporarySpotWarning');target.hidden=!s;target.textContent=!number?'':!s?'':hasAssignee(s)?'This spot belongs to / is assigned to someone else. Confirm their permission and availability before allocating it.':'No resident details recorded. Confirm physical availability before allocating.';}
function fillSpots(){const select=$('case-affectedSpot');select.replaceChildren();let blank=document.createElement('option');blank.value='';blank.textContent='Choose affected spot';select.append(blank);for(const s of register){let option=document.createElement('option');option.value=s.number;option.textContent=s.number;select.append(option);}}

function open(c){editing=c?.id||crypto.randomUUID();revision=c?.revision||0;fillSpots();for(const f of fields)$('case-'+f).value=c?.[f]||'';for(const f of checks)$('case-'+f).checked=!!c?.[f];if(!c){$('case-stage').value='Notice issued';$('case-noticeDate').value=today();$('case-reportedDate').value=today();$('case-nextCheck').value=nextDay();}for (const section of $('caseForm').querySelectorAll('details')) section.open = false;
$('caseAllocation').open = Boolean(c?.temporarySpot);
$('caseFollowUp').open = Boolean(c && active(c));
updateSaveLabel();temporaryWarning();$('caseFormTitle').textContent=c?'Parking case · '+c.affectedSpot:'Report unauthorised parking';$('caseMessage').textContent='';$('caseHistoryRows').replaceChildren();$('caseHistory').hidden=!c;$('caseDialog').showModal();}
$('newCase').onclick=()=>open(null);$('reportSpotIncident').onclick=()=>{const number=document.getElementById('spotPicker').selectedOptions[0]?.textContent;const existing=cases.find(c=>active(c)&&c.affectedSpot===number);open(existing||null);if(!existing&&register.some(s=>s.number===number)){$('case-affectedSpot').value=number;$('case-affectedSpot').dispatchEvent(new Event('change'));}};$('closeCaseDialog').onclick=()=>$('caseDialog').close();$('caseSearch').oninput=render;$('caseFilter').onchange=render;
$('case-affectedSpot').onchange=()=>{if(revision)return;const s=register.find(s=>s.number===$('case-affectedSpot').value);if(!s)return;$('case-residentName').value=s.ownerName||s.resident||'';$('case-residentApartment').value=[s.ownerBuilding||s.building,s.ownerApartment||s.apartment].filter(Boolean).join(' · ');$('case-residentPhone').value=s.ownerPhone||s.residentPhone||'';};
$('case-noticeDate').onchange=()=>{if($('case-noticeDate').value)$('case-nextCheck').value=nextDay($('case-noticeDate').value);};$('caseStillHere').onclick=()=>{$('case-stage').value='Still present';$('case-stage').dispatchEvent(new Event('change'));};$('caseHasMoved').onclick=()=>{$('case-stage').value='Vehicle moved';$('case-stage').dispatchEvent(new Event('change'));$('caseMessage').textContent='Contact the resident now to return to their original spot. Keep the temporary allocation until their return is confirmed.';};
$('case-temporarySpot').oninput=temporaryWarning;
$('case-stage').onchange=()=>{const stage=$('case-stage').value;if(stage==='Notice issued'){if(!$('case-noticeDate').value)$('case-noticeDate').value=today();$('case-nextCheck').value=nextDay($('case-noticeDate').value);}if(stage==='Still present'){$('case-lastChecked').value=today();$('case-nextCheck').value=nextDay();}if(stage==='Vehicle moved'){$('case-lastChecked').value=today();$('case-nextCheck').value=today();}};
function updateSaveLabel() {
  $('saveCase').textContent = $('case-residentReturned').checked ? 'Save and close case' : 'Save case';
}
$('case-residentReturned').onchange = updateSaveLabel;
$('caseForm').onsubmit=async e=>{e.preventDefault();const button=$('saveCase');button.disabled=true;$('caseMessage').textContent='Saving…';let data={revision};for(const f of fields)data[f]=$('case-'+f).value;data.temporarySpot=data.temporarySpot.trim();for(const f of checks)data[f]=$('case-'+f).checked;if(data.residentReturned)data.stage='Closed';try{const r=await fetch('/api/cases/'+editing,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),saved=await r.json();if(!r.ok)throw Error(saved.error||'Could not save');revision=saved.revision;$('caseSearch').value='';if(data.stage!=='Closed')$('caseFilter').value='all';await load();$('caseDialog').close();$('caseLoadStatus').textContent=data.stage==='Closed'?'Case closed. Find it under Closed cases.':'Case saved. Previous case versions remain in its history.';}catch(e){$('caseMessage').textContent=e.message;}finally{button.disabled=false;}};
$('caseHistory').onclick=async()=>{try{const r=await fetch('/api/cases/'+editing+'/history');if(!r.ok)throw Error();const data=await r.json();$('caseHistoryRows').replaceChildren();for(const event of data.history){let section=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Version '+event.revision+' · '+new Date(event.createdAt).toLocaleString()+' · '+event.record.stage;section.append(summary);for(const f of [...fields,...checks]){let p=document.createElement('p');p.textContent=f.replace(/([A-Z])/g,' $1')+': '+(typeof event.record[f]==='boolean'?(event.record[f]?'Yes':'No'):event.record[f]||'—');section.append(p);}$('caseHistoryRows').append(section);}}catch{$('caseMessage').textContent='Could not load case history.';}};
window.addEventListener('parking-data-changed',()=>{if(!$('caseDialog').open)load().catch(()=>{});});load().catch(e=>{$('caseLoadStatus').textContent=e.message;$('newCase').disabled=true;});})();
