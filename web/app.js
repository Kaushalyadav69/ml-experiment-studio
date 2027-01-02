import { browserRequest } from './local-workspace.js';
import { bindMagnets, mountHomeAbout } from './magnet.js';

// Presentation preferences stay in this browser and never enter API requests.
const themeButton = document.querySelector('#theme-toggle');
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
let savedTheme;
try { savedTheme = localStorage.getItem('studio-color-theme'); } catch {}
let savedLampTemp = '2200k';
try { savedLampTemp = localStorage.getItem('studio-lamp-temp') || '2200k'; } catch {}
const VALID_TEMPS = new Set(['2200k', '2700k', '3400k', '4800k']);
function applyLampTemp(temp) {
  document.documentElement.dataset.lampTemp = VALID_TEMPS.has(temp) ? temp : '2200k';
}
applyLampTemp(savedLampTemp);
let themeTimer;
function applyTheme(theme, animate = false) {
  if (animate) {
    document.documentElement.classList.add('theme-transitioning');
    clearTimeout(themeTimer);
    themeTimer = setTimeout(() => document.documentElement.classList.remove('theme-transitioning'), 750);
  }
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  if (themeButton) {
    themeButton.setAttribute('aria-label', label);
    themeButton.title = label;
    themeButton.querySelectorAll('[data-theme-pick]').forEach(btn => {
      const active = btn.dataset.themePick === (dark ? 'dark' : 'light');
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
}
applyTheme(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'dark');
themeButton?.addEventListener('click', (e) => {
  const picked = e.target.closest?.('[data-theme-pick]')?.dataset.themePick;
  const next = picked || (document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  if (next === document.documentElement.dataset.theme && picked) return;
  savedTheme = next;
  try { localStorage.setItem('studio-color-theme', savedTheme); } catch {}
  applyTheme(savedTheme, true);
});
systemTheme.addEventListener('change',()=>{
  if (savedTheme !== 'dark' && savedTheme !== 'light') applyTheme(systemTheme.matches ? 'dark' : 'light', true);
});
window.addEventListener('storage',event=>{
  if (event.key === 'studio-lamp-temp') {
    applyLampTemp(event.newValue || '2200k');
    return;
  }
  if (event.key !== 'studio-color-theme') return;
  savedTheme = event.newValue;
  applyTheme(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'dark', true);
});

const shell = document.querySelector('.shell');
const sidebar = document.querySelector('#workspace-sidebar');
const sidebarToggle = document.querySelector('#sidebar-toggle');
const dockNav = document.querySelector('.dock-nav');
const dockIndicator = document.querySelector('.dock-indicator');
const menuToggle = document.querySelector('#menu-toggle');
const scrim = document.querySelector('#nav-scrim');
const workspaceMain = document.querySelector('.shell > main');
const narrowScreen = window.matchMedia('(max-width: 800px)');
const tabletScreen = window.matchMedia('(max-width: 1050px)');

let dockExpanded = false;
let dockTimer;
let dockScrollAnchorY = window.scrollY;
let dockManualOpenAt = 0;
try { dockExpanded = localStorage.getItem('studio-sidebar-expanded') === '1'; } catch {}
function applyDockState() {
  const expanded = dockExpanded && !tabletScreen.matches && !narrowScreen.matches;
  shell.classList.toggle('dock-expanded', expanded);
  if (sidebarToggle) {
    sidebarToggle.setAttribute('aria-expanded', String(expanded));
    sidebarToggle.setAttribute('aria-label', expanded ? 'Collapse sidebar' : 'Expand sidebar');
    sidebarToggle.dataset.tooltip = expanded ? 'Collapse' : 'Expand';
  }
  requestAnimationFrame(positionDockIndicator);
  clearTimeout(dockTimer);
  dockTimer = setTimeout(positionDockIndicator, 310);
}
function collapseDockOnScroll() {
  if (!dockExpanded || tabletScreen.matches || narrowScreen.matches) return;
  dockExpanded = false;
  try { localStorage.setItem('studio-sidebar-expanded', '0'); } catch {}
  applyDockState();
}
function positionDockIndicator() {
  if (!dockNav || !dockIndicator) return;
  const active = dockNav.querySelector('.nav.active');
  if (!active) { dockIndicator.style.opacity = '0'; return; }
  const navRect = dockNav.getBoundingClientRect();
  const btnRect = active.getBoundingClientRect();
  if (!btnRect.height) return;
  dockIndicator.style.opacity = '1';
  dockIndicator.style.height = btnRect.height.toFixed(1) + 'px';
  dockIndicator.style.setProperty('--dock-y', (btnRect.top - navRect.top).toFixed(1) + 'px');
}
sidebarToggle?.addEventListener('click', () => {
  dockExpanded = !dockExpanded;
  if (dockExpanded) {
    dockScrollAnchorY = window.scrollY;
    dockManualOpenAt = performance.now();
  }
  try { localStorage.setItem('studio-sidebar-expanded', dockExpanded ? '1' : '0'); } catch {}
  applyDockState();
});
window.addEventListener('scroll', () => {
  if (!dockExpanded || tabletScreen.matches || narrowScreen.matches) return;
  if (performance.now() - dockManualOpenAt < 380) {
    dockScrollAnchorY = window.scrollY;
    return;
  }
  if (window.scrollY > 32 && Math.abs(window.scrollY - dockScrollAnchorY) > 48) {
    collapseDockOnScroll();
  }
}, { passive: true });
sidebar?.addEventListener('transitionend', event => {
  if (event.target === sidebar && event.propertyName === 'width') positionDockIndicator();
});
tabletScreen.addEventListener('change', applyDockState);
window.addEventListener('resize', () => requestAnimationFrame(positionDockIndicator), { passive: true });
applyDockState();

function setNavigation(open,restoreFocus=false) {
  const isOpen = open && narrowScreen.matches;
  shell.classList.toggle('navigation-open',isOpen);
  menuToggle.setAttribute('aria-expanded',String(isOpen));
  menuToggle.setAttribute('aria-label',isOpen ? 'Close navigation' : 'Open navigation');
  scrim.hidden = !isOpen;
  workspaceMain.inert = isOpen;
  if (isOpen) {
    sidebar.querySelector('.nav.active')?.focus();
    requestAnimationFrame(positionDockIndicator);
  }
  else if (restoreFocus && narrowScreen.matches) menuToggle.focus();
}
menuToggle.addEventListener('click',()=>setNavigation(!shell.classList.contains('navigation-open'),true));
document.querySelector('#nav-close').addEventListener('click',()=>setNavigation(false,true));
scrim.addEventListener('click',()=>setNavigation(false,true));
sidebar.addEventListener('click',event=>{
  if (event.target.closest('[data-page]') && narrowScreen.matches) setNavigation(false,true);
});
narrowScreen.addEventListener('change',()=>setNavigation(false));
document.addEventListener('keydown',event=>{
  if (!shell.classList.contains('navigation-open')) return;
  if (event.key === 'Escape') { event.preventDefault(); setNavigation(false,true); }
  if (event.key === 'Tab') {
    const items = [...sidebar.querySelectorAll('button:not([disabled])')].filter(el=>el.getClientRects().length);
    const first=items[0], last=items.at(-1);
    if (event.shiftKey && document.activeElement===first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement===last) { event.preventDefault(); first.focus(); }
  }
});

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let motionObserver;
function enhanceMotion(root) {
  motionObserver?.disconnect();
  if (reduceMotion.matches || !('IntersectionObserver' in window) || !Element.prototype.animate) return;
  const animateNumber = el => {
    const value=Number(el.dataset.count);
    if (!Number.isSafeInteger(value) || value<1) return;
    const start=performance.now();
    const tick=now=>{
      if (reduceMotion.matches || !el.isConnected) { el.textContent=String(value); return; }
      const progress=Math.min(1,(now-start)/520);
      el.textContent=String(Math.round(value*(1-Math.pow(1-progress,3))));
      if (progress<1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  try {
    const observer=new IntersectionObserver(entries=>{
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el=entry.target;
        observer.unobserve(el);
        if (reduceMotion.matches) continue;
        const index=Number(el.dataset.stagger || 0);
        el.animate([{opacity:.4,transform:'translateY(14px)'},{opacity:1,transform:'translateY(0)'}],
          {duration:360,delay:Math.min(index,4)*45,easing:'cubic-bezier(.22,1,.36,1)'});
        el.querySelectorAll('[data-count]').forEach(animateNumber);
      }
    },{threshold:0.08});
    motionObserver=observer;
    root.querySelectorAll('.banner,.stat,.panel,.collection,.demo-card,.report-card,.project-overview,.project-run,.dataset-preview,.page-heading,.dashboard-project').forEach((el,i)=>{
      el.dataset.stagger=String(i%5);
      motionObserver.observe(el);
    });
  } catch { motionObserver?.disconnect(); }
}
document.addEventListener('pointermove',event=>{
  if (reduceMotion.matches) return;
  const tiltCard = event.target.closest('.dataset-library .dataset-preview');
  if (tiltCard) {
    scheduleDatasetTilt(tiltCard, event.clientX, event.clientY);
  }
  const card = event.target.closest('.stat,.demo-card,.report-card,.project-run,.dataset-preview');
  if (!card) return;
  if (!tiltCard) {
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--mx',(event.clientX-rect.left).toFixed(1)+'px');
    card.style.setProperty('--my',(event.clientY-rect.top).toFixed(1)+'px');
  }
},{passive:true});
let activeTiltCard = null, tiltClientX = 0, tiltClientY = 0, tiltFrame = 0, tiltRect = null;
function scheduleDatasetTilt(card, x, y) {
  if (activeTiltCard !== card) {
    if (activeTiltCard) resetDatasetTilt(activeTiltCard);
    activeTiltCard = card;
    tiltRect = card.getBoundingClientRect();
  }
  tiltClientX = x;
  tiltClientY = y;
  if (!tiltFrame) tiltFrame = requestAnimationFrame(applyDatasetTilt);
}
function applyDatasetTilt() {
  tiltFrame = 0;
  const card = activeTiltCard;
  if (!card || !card.isConnected) { activeTiltCard = null; tiltRect = null; return; }
  const rect = tiltRect || (tiltRect = card.getBoundingClientRect());
  const rx = tiltClientX - rect.left;
  const ry = tiltClientY - rect.top;
  const nx = Math.max(-0.5, Math.min(0.5, (rx / Math.max(1, rect.width)) - 0.5));
  const ny = Math.max(-0.5, Math.min(0.5, (ry / Math.max(1, rect.height)) - 0.5));
  card.style.setProperty('--mx', rx.toFixed(1) + 'px');
  card.style.setProperty('--my', ry.toFixed(1) + 'px');
  card.style.setProperty('--gx-pct', ((nx + 0.5) * 100).toFixed(1) + '%');
  card.style.setProperty('--gy-pct', ((ny + 0.5) * 100).toFixed(1) + '%');
  card.style.setProperty('--rx', (-ny * 14).toFixed(2) + 'deg');
  card.style.setProperty('--ry', (nx * 16).toFixed(2) + 'deg');
  card.style.setProperty('--px', (nx * 14).toFixed(1) + 'px');
  card.style.setProperty('--py', (ny * 14).toFixed(1) + 'px');
}
function resetDatasetTilt(card) {
  if (!card) return;
  card.style.setProperty('--rx', '0deg');
  card.style.setProperty('--ry', '0deg');
  card.style.setProperty('--px', '0px');
  card.style.setProperty('--py', '0px');
}
document.addEventListener('pointerout', event => {
  if (!activeTiltCard) return;
  const leftCard = event.target.closest('.dataset-library .dataset-preview');
  if (leftCard === activeTiltCard && !leftCard.contains(event.relatedTarget)) {
    cancelAnimationFrame(tiltFrame);
    tiltFrame = 0;
    resetDatasetTilt(activeTiltCard);
    activeTiltCard = null;
    tiltRect = null;
  }
}, { passive: true });
window.addEventListener('scroll', () => { tiltRect = null; }, { passive: true });
async function handleSignOut(button) {
  if (!button) return;
  button.disabled=true;
  try {
    const response=await fetch('/api/session/logout',{method:'POST'});
    if (!response.ok) throw new Error('Could not sign out.');
    try { history.replaceState(null, '', '/'); } catch {}
    location.reload();
  } catch {
    button.disabled=false;
    toast('Could not sign out. Please try again.','error');
  }
}
document.querySelector('#account-sign-out')?.addEventListener('click',()=>handleSignOut(document.querySelector('#account-sign-out')));
document.querySelector('#dock-sign-out')?.addEventListener('click',()=>handleSignOut(document.querySelector('#dock-sign-out')));
let browserMode = false;
const content = document.querySelector('#content');
const editor = document.querySelector('#editor');
const detail = document.querySelector('#detail');
const form = document.querySelector('#experiment-form');
const titles = { home:'Home', dashboard:'Dashboard', projects:'Projects', compare:'Compare runs', reports:'Documentation', demos:'Demo library' };
const initialHash = location.hash.slice(1);
let records = [], comparisons = [], projects = [], page = ['dashboard', 'projects', 'compare', 'reports', 'demos', 'home'].includes(initialHash) ? initialHash : 'home', editing = null, selected = new Set(), search = '', toastTimer;
let destroyHome = null;
let starterLoading = false;
let activeProject = null, editingProject = null, presetProject = '';
let editingVersion = null, projectVersion = null;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const date = value => new Date(value).toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' });
const friendlyModels = {
  'Linear Regression':'Straight-line model',
  'Random Forest':'Group of trees',
  'Naive Bayes':'Probability model',
  'Logistic Regression':'Yes/no model',
  'Decision Tree':'Question tree'
};
const modelHelp = {
  'Linear Regression':'Draws a simple mathematical line to predict a number.',
  'Random Forest':'Combines answers from many small decision trees.',
  'Naive Bayes':'Uses probabilities to choose a category.',
  'Logistic Regression':'Estimates the chance of a yes or no answer.',
  'Decision Tree':'Asks a series of questions to reach a prediction.'
};
const defaultModels = ['Linear Regression','Random Forest','Decision Tree','Logistic Regression','Naive Bayes'];
const exampleDatasets = [
  {id:'marks', passNo:'01', serial:'ES-247-0101-MARKS', name:'Student Study Records', inputs:['Study hours','Attendance'], target:'Exam marks', unit:'hours per day, attendance %, marks out of 100',
    goal:'Predict exam marks from study time and attendance.',
    summary:'Tracks how daily study hours and class attendance combine to drive exam scores from 42 to 84. Ideal for Linear Regression since higher study time and attendance steadily lift scores.',
    rows:[[1,65,42],[2,75,51],[3,80,60],[4,90,72],[5,95,84]]},
  {id:'houses', passNo:'02', serial:'ES-247-0204-HOUSE', name:'House Size and Prices', inputs:['Size (sq ft)','Bedrooms'], target:'Price (₹ lakh)', unit:'size in square feet, number of bedrooms, price in lakh rupees',
    goal:'Predict a house price from its size and number of bedrooms.',
    summary:'Models property prices (₹22L to ₹70L) across floor area (600–1,800 sq ft) and bedroom counts. Demonstrates multi-feature regression where both size and rooms jointly scale valuation.',
    rows:[[600,1,22],[850,2,31],[1100,2,42],[1400,3,55],[1800,3,70]]},
  {id:'delivery', passNo:'03', serial:'ES-247-0309-ETA', name:'Food Delivery Times', inputs:['Distance (km)','Traffic level'], target:'Time (minutes)', unit:'distance in km, traffic from 1 (low) to 3 (high), time in minutes',
    goal:'Predict how long a food delivery will take.',
    summary:'Captures how route distance (1–5 km) and congestion tiers (1–3) push courier arrival times from 10 to 32 minutes. Useful for testing feature weights on continuous + ordinal inputs.',
    rows:[[1,1,10],[2,1,14],[3,2,22],[4,3,32],[5,2,30]]},
  {id:'fruit', passNo:'04', serial:'ES-247-0412-CLASS', name:'Fruit Measurements', inputs:['Weight (g)','Colour'], target:'Fruit', unit:'weight in grams, colour, fruit type',
    goal:'Classify a fruit using its weight and colour.',
    summary:'Categorizes samples into Apple, Banana, or Orange from numeric weight (120g–180g) and colour rules. Built for Decision Tree classification with clear human-readable splits.',
    rows:[[150,'Red','Apple'],[120,'Yellow','Banana'],[180,'Orange','Orange'],[170,'Red','Apple'],[135,'Yellow','Banana']]},
  {id:'electricity', passNo:'05', serial:'ES-247-0518-GRID', name:'Daily Electricity Usage', inputs:['Temperature (°C)','Previous usage (kWh)'], target:'Usage (kWh)', unit:'temperature in °C, electricity usage in kWh',
    goal:'Predict tomorrow’s electricity usage from temperature and previous usage.',
    summary:'Forecasts next-day grid demand (9–18 kWh) using ambient temperature (22–36°C) paired with prior consumption load. Highlights smooth seasonal regression trends.',
    rows:[[22,8,9],[26,9,11],[30,11,13],[34,13,16],[36,15,18]]}
];
const datasetPicker = document.querySelector('#dataset-preset');
const datasetPreview = document.querySelector('#dataset-preview');
datasetPicker.innerHTML += exampleDatasets.map(d => '<option value="' + d.id + '">' + esc(d.name) + '</option>').join('');
function datasetPreviewHtml(d) {
  return '<div class="eyebrow">FICTIONAL SAMPLE DATA</div><strong>' + esc(d.goal) + '</strong><p>Inputs: ' + esc(d.inputs.join(', ')) +
    ' · Predict: ' + esc(d.target) + '</p><p>Suggested model: ' + esc(d.id === 'fruit' ? 'Decision Tree' : 'Linear Regression') +
    '</p><div class="tablewrap"><table><thead><tr>' + [...d.inputs,d.target].map(h => '<th>' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' + d.rows.map(row => '<tr>' + row.map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function datasetFlipCardHtml(d) {
  const modelName = d.id === 'fruit' ? 'Decision Tree' : 'Linear Regression';
  return '<article class="dataset-preview ds-flip-card" data-dataset="' + esc(d.id) + '" tabindex="0" aria-pressed="false" aria-label="' + esc(d.name) + ' — click to flip for description">' +
    '<div class="ds-card-backplate" aria-hidden="true"></div>' +
    '<div class="ds-card-tilt">' +
      '<div class="ds-card-flipper">' +
        '<div class="ds-card-face ds-card-front">' +
          '<div class="ds-card-glare" aria-hidden="true"></div>' +
          '<div class="ds-pass-head"><div class="eyebrow">FICTIONAL SAMPLE DATA</div><span class="ds-pass-no">No. ' + esc(d.passNo) + '</span></div>' +
          '<strong>' + esc(d.goal) + '</strong>' +
          '<p>Inputs: ' + esc(d.inputs.join(', ')) + ' · Predict: ' + esc(d.target) + '</p>' +
          '<p>Suggested model: ' + esc(modelName) + '</p>' +
          '<div class="tablewrap"><table><thead><tr>' + [...d.inputs,d.target].map(h => '<th>' + esc(h) + '</th>').join('') +
          '</tr></thead><tbody>' + d.rows.map(row => '<tr>' + row.map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' +
          '<div class="actions">' + button('Use dataset','use-dataset','plus','secondary',d.id) + '<button type="button" class="ds-flip-cue" data-action="flip-card">↻ Details</button></div>' +
        '</div>' +
        '<div class="ds-card-face ds-card-back">' +
          '<div class="ds-card-glare" aria-hidden="true"></div>' +
          '<div class="ds-pass-head"><span class="ds-pass-tag">STUDIO DATASET PASS</span><span class="ds-pass-no">DS-' + esc(d.passNo) + '</span></div>' +
          '<h3 class="ds-back-title">' + esc(d.name.toUpperCase()) + '</h3>' +
          '<p class="ds-back-desc">' + esc(d.summary) + '</p>' +
          '<div class="ds-back-specs">' +
            '<div><span>MODEL</span><strong>' + esc(modelName) + '</strong></div>' +
            '<div><span>TARGET</span><strong class="ds-accent-text">' + esc(d.target) + '</strong></div>' +
            '<div><span>INPUTS</span><strong>' + esc(d.inputs.join(' · ')) + '</strong></div>' +
            '<div><span>SAMPLES</span><strong class="ds-accent-text">' + d.rows.length + ' ROWS</strong></div>' +
          '</div>' +
          '<div class="ds-barcode" aria-hidden="true"></div>' +
          '<div class="ds-serial">' + esc(d.serial) + '</div>' +
          '<div class="actions">' + button('Use dataset','use-dataset','plus','secondary',d.id) + '<button type="button" class="ds-flip-cue" data-action="flip-card">↻ Front</button></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
  '</article>';
}
function showDatasetPreview(d) {
  datasetPreview.hidden = !d;
  datasetPreview.innerHTML = d ? datasetPreviewHtml(d) + '<small>Illustrative rows only. Selecting a dataset does not train a model or calculate metrics.</small>' : '';
}
datasetPicker.addEventListener('change',() => {
  const d = exampleDatasets.find(item => item.id === datasetPicker.value);
  showDatasetPreview(d);
  if (d) {
    form.elements.dataset.value = d.name;
    form.elements.featureText.value = d.inputs.join(', ');
    if (!modelPreset.value) {
      modelPreset.value = d.id === 'fruit' ? 'Decision Tree' : 'Linear Regression';
      updateModelPicker();
    }
    updateFeatures();
  }
});
form.elements.dataset.addEventListener('input',() => {
  datasetPicker.value = '';
  showDatasetPreview(null);
});
const modelPreset = document.querySelector('#model-preset');
const customModelLabel = document.querySelector('#custom-model-label');
const modelHint = document.querySelector('#model-help');
function setupModelPicker(current = '') {
  const saved = [...new Set(records.map(r => r.model).filter(Boolean))];
  const extra = saved.filter(name => !defaultModels.includes(name));
  if (current && !defaultModels.includes(current) && !extra.includes(current)) extra.push(current);
  modelPreset.innerHTML = '<option value="">Select a model</option><optgroup label="Common models">' +
    defaultModels.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('') + '</optgroup>' +
    (extra.length ? '<optgroup label="Previously used models">' + extra.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('') + '</optgroup>' : '') +
    '<option value="__custom__">Enter a custom model</option>';
  modelPreset.value = current || '';
  form.elements.model.value = current;
  updateModelPicker();
}
function updateModelPicker() {
  const custom = modelPreset.value === '__custom__';
  customModelLabel.hidden = !custom;
  form.elements.model.required = custom;
  if (!custom) form.elements.model.value = modelPreset.value;
  modelHint.textContent = custom ? 'Enter the model name used in your experiment.' :
    modelHelp[modelPreset.value] || (modelPreset.value ? 'Previously recorded model name.' : 'Choose the model used for this run.');
}
modelPreset.addEventListener('change',() => {
  if (modelPreset.value === '__custom__') form.elements.model.value = '';
  updateModelPicker();
  if (modelPreset.value === '__custom__') form.elements.model.focus();
});
const modelLabel = name => friendlyModels[name] || name;
function modelDisplay(name) {
  const label = modelLabel(name);
  return esc(label) + (label !== name ? '<small class="model-original">' + esc(name) + '</small>' : '');
}
const paths = {
  brand:'<path d="m3 8 9-5 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  home:'<path d="m3 11 9-8 9 8M6 10v11h12V10m-8 11v-7h4v7"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  layers:'<path d="m3 8 9-5 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  compare:'<path d="M3 7h15l-3-3m3 3-3 3M21 17H6l3-3m-3 3 3 3"/>',
  file:'<path d="M6 3h8l5 5v13H6zM14 3v6h5M9 13h7m-7 4h7"/>',
  spark:'<path d="m12 2 2.3 6.7L21 11l-6.7 2.3L12 20l-2.3-6.7L3 11l6.7-2.3L12 2Z"/><path d="m19 17 1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>',
  flask:'<path d="M9 3h6m-5 0v7l-6 9a1.3 1.3 0 0 0 1.2 2h13.6a1.3 1.3 0 0 0 1.2-2l-6-9V3M7 16h10"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9H3z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  house:'<path d="m3 11 9-8 9 8M6 10v11h12V10m-8 11v-7h4v7"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  book:'<path d="M3 5c4-1 7 0 9 3 2-3 5-4 9-3v13c-4-1-7 0-9 2-2-2-5-3-9-2zM12 8v12"/>',
  flower:'<path d="M12 8c-5-8-9 0-4 3-8 1-3 9 2 5 0 8 8 6 7 0 6 4 10-4 3-6 4-6-4-10-8-2Z"/><circle cx="13" cy="12" r="2.5"/>',
  bolt:'<path d="m13 2-9 12h7l-1 8 10-13h-8z"/>',
  chart:'<path d="M4 3v17h17M8 15l4-5 4 3 5-7"/>',
  cube:'<path d="m12 3 9 5v9l-9 5-9-5V8l9-5Zm0 10 9-5m-9 5L3 8m9 5v9"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  play:'<path d="m8 4 12 8-12 8z"/>'
};
function icon(name, size = 20) {
  return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || '') + '</svg>';
}
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon, el.dataset.icon === 'brand' ? 29 : 20));

// All demo metrics are fictional, recorded on the same example test split per scenario.
const demos = [
  { id:'houses', title:'House price prediction', type:'Regression', icon:'house', color:'violet',
    description:'Estimate a home’s price using size and location.',
    goal:'Predict a numerical selling price from house features.',
    change:'Compare a linear model with a random forest that can capture nonlinear patterns.',
    metric:'RMSE measures typical prediction error in price units. Lower is better.',
    takeaway:'The forest has a lower error on this fictional test set.',
    runs:[
      {name:'House prices · Baseline', model:'Linear Regression', parameters:{features:4}, metrics:{rmse:32000,r2:0.76}},
      {name:'House prices · Forest', model:'Random Forest', parameters:{n_estimators:100,max_depth:10}, metrics:{rmse:24500,r2:0.89}}]},
  { id:'spam', title:'Email spam detection', type:'Classification', icon:'mail', color:'blue',
    description:'Classify emails as spam or legitimate.',
    goal:'Identify unwanted email using patterns in the message text.',
    change:'Compare a simple Naive Bayes classifier with a logistic regression classifier.',
    metric:'Precision is the share of flagged emails that really are spam. Higher is better.',
    takeaway:'The second model flags fewer legitimate emails in proportion to its predictions.',
    runs:[
      {name:'Spam filter · Baseline', model:'Naive Bayes', parameters:{alpha:1}, metrics:{precision:0.86,recall:0.81}},
      {name:'Spam filter · Improved', model:'Logistic Regression', parameters:{C:1}, metrics:{precision:0.93,recall:0.87}}]},
  { id:'students', title:'Student score prediction', type:'Regression', icon:'book', color:'amber',
    description:'Estimate exam scores from study-related features.',
    goal:'Estimate a numerical exam score from study hours and attendance.',
    change:'Compare a single-feature baseline with a model using additional features.',
    metric:'MAE is the average absolute difference between predicted and actual scores. Lower is better.',
    takeaway:'The model with more features has a smaller error in this example. These are fictional scores.',
    runs:[
      {name:'Exam scores · Baseline', model:'Linear Regression', parameters:{features:['study hours']}, metrics:{mae:8.4,r2:0.61}},
      {name:'Exam scores · More features', model:'Linear Regression', parameters:{features:['study hours','attendance']}, metrics:{mae:5.9,r2:0.78}}]},
  { id:'flowers', title:'Flower species classifier', type:'Classification', icon:'flower', color:'rose',
    description:'Identify flower species from petal measurements.',
    goal:'Classify a flower into one of three species using measurements.',
    change:'Compare two settings of a decision tree using the same example test split.',
    metric:'Accuracy is the fraction of correct predictions. Higher is better.',
    takeaway:'The deeper tree scores higher here. Check validation results before assuming it generalizes.',
    runs:[
      {name:'Flower classifier · Depth 2', model:'Decision Tree', parameters:{max_depth:2}, metrics:{accuracy:0.87}},
      {name:'Flower classifier · Depth 4', model:'Decision Tree', parameters:{max_depth:4}, metrics:{accuracy:0.94}}]},
  { id:'energy', title:'Energy usage forecast', type:'Regression', icon:'bolt', color:'mint',
    description:'Predict daily electricity consumption.',
    goal:'Estimate daily electricity consumption from weather and past usage.',
    change:'Compare a weather-only model with one that also uses previous usage.',
    metric:'MAE is the average absolute prediction error in kWh. Lower is better.',
    takeaway:'Adding previous usage reduces error in the fictional evaluation period.',
    runs:[
      {name:'Energy forecast · Weather', model:'Linear Regression', parameters:{features:['temperature']}, metrics:{mae:6.8}},
      {name:'Energy forecast · History', model:'Random Forest', parameters:{features:['temperature','previous usage'],n_estimators:100}, metrics:{mae:4.2}}]}
];
function toast(message,kind='success') {
  const el = document.querySelector('#toast');
  el.textContent = message; el.dataset.kind=kind; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 4500);
}
async function remoteRequest(url, options = {}) {
  const response = await fetch(url, {...options, headers:{'Content-Type':'application/json', ...options.headers}});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
async function request(url, options = {}) {
  return browserMode ? browserRequest(url, options, remoteRequest) : remoteRequest(url, options);
}
async function refresh() {
  [records, comparisons, projects] = await Promise.all([request('/api/experiments'), request('/api/comparisons'), request('/api/projects')]);
  selected = new Set([...selected].filter(id => records.some(r => r.id === id)));
  render();
}
function navigate(next) {
  if (next === 'experiments') next = 'projects';
  page = next;
  if (next !== 'projects') activeProject = null;
  render();
  if (!reduceMotion.matches) {
    content.classList.remove('page-enter');
    void content.offsetWidth;
    content.classList.add('page-enter');
  }
  window.scrollTo({top:0, behavior:reduceMotion.matches?'auto':'smooth'});
}
const button = (label, action, symbol, style = 'primary', id = '') => '<button class="' + style + '" data-action="' + action + '"' + (id ? ' data-id="' + esc(id) + '"' : '') + '>' + (symbol ? icon(symbol,17) : '') + esc(label) + '</button>';
function heading(title, subtitle, action = '') {
  return '<div class="page-heading"><div><div class="eyebrow">ML WORKSPACE</div><h1>' + title + '</h1><p class="sub">' + subtitle + '</p></div>' + action + '</div>';
}
function mesh() {
  return '<div class="mesh-art"><canvas class="mesh-canvas" width="560" height="250" aria-hidden="true"></canvas><button type="button" class="mesh-label" data-action="cycle-fluid" title="Switch hero fluid state"><i></i><span id="mesh-state-label">Amber manifold</span></button></div>';
}
let meshFrame = null;
let meshCleanup = null;
function startLiveMesh(root) {
  if (meshFrame) { cancelAnimationFrame(meshFrame); meshFrame = null; }
  meshCleanup?.();
  meshCleanup = null;
  const banner = root.querySelector('.banner');
  const canvas = root.querySelector('.mesh-canvas');
  const stateLabel = root.querySelector('#mesh-state-label');
  if (!banner || !canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const states = [
    { name: 'Amber manifold', freq: 2.3, swirl: 1.0, hue0: 32, hue1: 44 },
    { name: 'Tungsten field', freq: 3.1, swirl: 1.65, hue0: 38, hue1: 156 },
    { name: 'Halogen wave', freq: 1.75, swirl: 2.15, hue0: 42, hue1: 26 }
  ];
  let stateIdx = 0, morphFreq = 2.3, morphSwirl = 1.0;
  let targetTiltX = 0, targetTiltY = 0, tiltX = 0, tiltY = 0;
  let cursorSpeed = 0, lastPx = 0, lastPy = 0, bannerVisible = true;
  let lastDrawNow = 0, lastRenderNow = 0;
  let bw = 0, bh = 0, cachedRect = null, moveRaf = 0, pendingClientX = 0, pendingClientY = 0;
  const lowEnd = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const ripples = [];
  const particles = Array.from({ length: 34 }, (_, i) => ({
    u: ((i * 37) % 100) / 50 - 1,
    v: ((i * 61) % 100) / 50 - 1,
    spd: 0.008 + (i % 5) * 0.0025
  }));

  // Pre-bake radial glow sprite once instead of 34 createRadialGradient() calls per frame
  const pSprite = document.createElement('canvas');
  pSprite.width = pSprite.height = 48;
  const pCtx = pSprite.getContext('2d');
  if (pCtx) {
    const g = pCtx.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, 'rgba(255, 248, 232, 0.95)');
    g.addColorStop(0.45, 'rgba(242, 178, 76, 0.68)');
    g.addColorStop(1, 'rgba(242, 178, 76, 0)');
    pCtx.fillStyle = g;
    pCtx.fillRect(0, 0, 48, 48);
  }

  const strips = 18;
  const segs = 38;
  const stripPts = new Float32Array((segs + 1) * 3);

  const sizeBannerCanvas = () => {
    const w = canvas.clientWidth || 560;
    const h = canvas.clientHeight || 224;
    const dpr = Math.min(window.devicePixelRatio || 1, lowEnd ? 1.25 : 1.5);
    const rw = Math.round(w * dpr);
    const rh = Math.round(h * dpr);
    bw = w; bh = h;
    cachedRect = null;
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw;
      canvas.height = rh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  sizeBannerCanvas();

  const onCycle = e => {
    if (!e.target.closest('[data-action="cycle-fluid"]')) return;
    stateIdx = (stateIdx + 1) % states.length;
    if (stateLabel) stateLabel.textContent = states[stateIdx].name;
    ripples.push({ x: 0, y: 0, r: 0.1, amp: 1 });
    if (reduceMotion.matches && !meshFrame) meshFrame = requestAnimationFrame(draw);
  };
  const applyBannerPointer = () => {
    moveRaf = 0;
    const rect = cachedRect || (cachedRect = banner.getBoundingClientRect());
    const rx = pendingClientX - rect.left;
    const ry = pendingClientY - rect.top;
    banner.style.setProperty('--bx', rx.toFixed(1) + 'px');
    banner.style.setProperty('--by', ry.toFixed(1) + 'px');
    const nx = ((rx / Math.max(1, rect.width)) - 0.5) * 2;
    const ny = ((ry / Math.max(1, rect.height)) - 0.5) * 2;
    cursorSpeed = Math.min(2.2, Math.hypot(rx - lastPx, ry - lastPy) * 0.04);
    lastPx = rx; lastPy = ry;
    targetTiltX = nx;
    targetTiltY = ny;
    if (ripples.length < 7 && cursorSpeed > 0.35 && Math.random() < 0.35) {
      ripples.push({ x: Math.max(-1, Math.min(1, nx * 0.8)), y: Math.max(-1, Math.min(1, ny * 0.8)), r: 0.08, amp: 0.9 });
    }
  };
  const onMove = e => {
    pendingClientX = e.clientX;
    pendingClientY = e.clientY;
    if (!moveRaf) moveRaf = requestAnimationFrame(applyBannerPointer);
  };
  const onEnter = () => { cachedRect = banner.getBoundingClientRect(); };
  const onLeave = () => { targetTiltX = 0; targetTiltY = 0; cursorSpeed = 0; };
  const invalidateRect = () => { cachedRect = null; };
  banner.addEventListener('pointerenter', onEnter, { passive: true });
  banner.addEventListener('pointermove', onMove, { passive: true });
  banner.addEventListener('pointerleave', onLeave, { passive: true });
  banner.addEventListener('click', onCycle);
  window.addEventListener('scroll', invalidateRect, { passive: true });

  const roBanner = typeof ResizeObserver === 'function' ? new ResizeObserver(sizeBannerCanvas) : null;
  roBanner?.observe(canvas);
  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(entries => {
      const vis = Boolean(entries[0]?.isIntersecting);
      if (vis !== bannerVisible) {
        bannerVisible = vis;
        if (vis && !meshFrame && !reduceMotion.matches) {
          lastDrawNow = 0;
          meshFrame = requestAnimationFrame(draw);
        }
      }
    }, { threshold: 0.02 });
    io.observe(banner);
  }
  meshCleanup = () => {
    cancelAnimationFrame(moveRaf);
    banner.removeEventListener('pointerenter', onEnter);
    banner.removeEventListener('pointermove', onMove);
    banner.removeEventListener('pointerleave', onLeave);
    banner.removeEventListener('click', onCycle);
    window.removeEventListener('scroll', invalidateRect);
    roBanner?.disconnect();
    io?.disconnect();
  };

  const draw = now => {
    meshFrame = null;
    if (!canvas.isConnected) { meshCleanup?.(); meshCleanup = null; return; }
    if (!bannerVisible || document.hidden) return;
    if (!reduceMotion.matches && lowEnd && lastRenderNow && (now - lastRenderNow) < 24) {
      meshFrame = requestAnimationFrame(draw);
      return;
    }
    const dtMs = lastDrawNow ? Math.min(48, Math.max(4, now - lastDrawNow)) : 16.667;
    const dtFactor = dtMs / 16.667;
    lastDrawNow = now;
    lastRenderNow = now;

    const w = bw || 560;
    const h = bh || 224;
    ctx.clearRect(0, 0, w, h);

    const cfg = states[stateIdx];
    const smooth = 1 - Math.pow(0.93, dtFactor);
    morphFreq += (cfg.freq - morphFreq) * smooth;
    morphSwirl += (cfg.swirl - morphSwirl) * smooth;
    cursorSpeed *= Math.pow(0.94, dtFactor);

    const t = reduceMotion.matches ? 0 : now * 0.0011;
    tiltX += (targetTiltX - tiltX) * smooth;
    tiltY += (targetTiltY - tiltY) * smooth;

    const rippleDecay = Math.pow(0.95, dtFactor);
    for (let i = ripples.length - 1; i >= 0; i--) {
      ripples[i].r += 0.045 * dtFactor;
      ripples[i].amp *= rippleDecay;
      if (ripples[i].amp < 0.04) ripples.splice(i, 1);
    }

    const cx = w * 0.53 + tiltX * 8;
    const cy = h * 0.51 + tiltY * 5;
    const sx = w * 0.165;
    const sy = h * 0.102;
    const rippleCount = ripples.length;

    const elev = (x, y) => {
      let z = Math.sin(x * morphFreq + y * 1.9 + t * 1.35) * 12
        + Math.cos(x * 2.9 * morphSwirl - y * 1.65 - t * 1.05) * 8
        + Math.sin((x * x + y * y) * 1.8 - t * 1.6) * 4;
      const dMouse = Math.hypot(x - tiltX * 0.65, y - tiltY * 0.65);
      z += Math.sin(dMouse * 4.2 - t * 2.6) * (2.5 + cursorSpeed * 3) * Math.exp(-dMouse * 0.8);
      for (let r = 0; r < rippleCount; r++) {
        const rp = ripples[r];
        const d = Math.hypot(x - rp.x, y - rp.y);
        z += Math.sin((d - rp.r) * 10) * Math.exp(-Math.abs(d - rp.r) * 4) * 10 * rp.amp;
      }
      return z;
    };

    const hueWobble = reduceMotion.matches ? 0 : Math.sin(t * 0.4) * 14;
    for (let i = 0; i < strips; i++) {
      const u = -1.15 + (i / (strips - 1)) * 2.3;
      const edgeFade = 1 - Math.abs(u) / 1.32;
      for (let j = 0; j <= segs; j++) {
        const v = -1.15 + (j / segs) * 2.3;
        const z = elev(u, v);
        const o = j * 3;
        stripPts[o] = cx + (u - v) * sx;
        stripPts[o + 1] = cy + (u + v) * sy - z;
        stripPts[o + 2] = z;
      }
      const hue = (cfg.hue0 + (cfg.hue1 - cfg.hue0) * (i / strips) + hueWobble);
      ctx.beginPath();
      ctx.moveTo(stripPts[0], stripPts[1]);
      for (let j = 1; j <= segs; j++) {
        ctx.lineTo(stripPts[j * 3], stripPts[j * 3 + 1]);
      }
      ctx.strokeStyle = `hsla(${hue.toFixed(0)}, 90%, 72%, ${(Math.max(0.14, edgeFade * 0.72)).toFixed(2)})`;
      ctx.lineWidth = i % 3 === 0 ? 1.45 : 0.95;
      ctx.stroke();

      if (i % 3 === 0) {
        const lastO = segs * 3;
        ctx.lineTo(stripPts[lastO], Math.min(h - 6, stripPts[lastO + 1] + 14));
        ctx.lineTo(stripPts[0], Math.min(h - 6, stripPts[1] + 14));
        ctx.closePath();
        ctx.fillStyle = `hsla(${hue.toFixed(0)}, 88%, 62%, 0.08)`;
        ctx.fill();
      }
    }

    // Cross-iso depth lines
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = 'rgba(242, 202, 134, 0.16)';
    for (let j = 0; j < 11; j++) {
      const v = -1.1 + (j / 10) * 2.2;
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) {
        const u = -1.15 + (i / 26) * 2.3;
        const z = elev(u, v);
        const px = cx + (u - v) * sx;
        const py = cy + (u + v) * sy - z;
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Advected fluid tracer particles gliding over the surface (pre-baked radial sprite)
    for (const p of particles) {
      if (!reduceMotion.matches) {
        const flowAngle = Math.sin(p.u * 2.2 + t) + Math.cos(p.v * 2.1 - t * 0.8);
        p.u += (Math.cos(flowAngle) * p.spd + tiltX * 0.004) * dtFactor;
        p.v += (Math.sin(flowAngle) * p.spd + tiltY * 0.004) * dtFactor;
        if (p.u > 1.15 || p.u < -1.15 || p.v > 1.15 || p.v < -1.15) {
          p.u = (Math.random() - 0.5) * 2.1;
          p.v = (Math.random() - 0.5) * 2.1;
        }
      }
      const pz = elev(p.u, p.v);
      const px = cx + (p.u - p.v) * sx;
      const py = cy + (p.u + p.v) * sy - pz;
      const rad3 = Math.max(1.5, 2.2 + pz * 0.035) * 3.2;
      ctx.drawImage(pSprite, px - rad3, py - rad3, rad3 * 2, rad3 * 2);
    }

    if (!reduceMotion.matches) meshFrame = requestAnimationFrame(draw);
  };

  meshFrame = requestAnimationFrame(draw);
}
function demoCard(d) {
  return '<article class="demo-card ' + d.color + '"><div class="demo-top"><div class="demo-icon">' + icon(d.icon,25) + '</div><span class="type-tag">' + d.type + '</span></div><h3>' + d.title + '</h3><p>' + d.description + '</p><button class="card-link" data-action="demo" data-id="' + d.id + '">Explore example ' + icon('arrow',16) + '</button></article>';
}
function topMetricChip(metrics = {}) {
  const entries = Object.entries(metrics || {});
  if (!entries.length) return '<span class="muted">—</span>';
  const [k, v] = entries[0];
  return '<span class="metric-chip-inline"><small>' + esc(k) + '</small> ' + esc(v) + '</span>';
}
function recentTable(rows) {
  return '<div class="tablewrap"><table><thead><tr><th>Experiment</th><th>Model</th><th>Dataset</th><th>Key metric</th><th>Created</th><th></th></tr></thead><tbody>' +
    rows.map(r => '<tr><td><button class="table-name" data-action="view" data-id="' + esc(r.id) + '"><span class="table-icon">' + icon('flask',17) + '</span>' + esc(r.name) + '</button></td><td>' + modelDisplay(r.model) + '</td><td>' + esc(r.dataset) + '</td><td>' + topMetricChip(r.metrics) + '</td><td class="nowrap">' + esc(date(r.createdAt)) + '</td><td><button class="row-arrow" aria-label="View ' + esc(r.name) + '" data-action="view" data-id="' + esc(r.id) + '">' + icon('arrow',16) + '</button></td></tr>').join('') + '</tbody></table></div>';
}
function folderColor(id) {
  const colors = ['violet','blue','mint','amber','rose'];
  const index = projects.findIndex(p => p.id === id);
  return index < 0 ? 'amber' : colors[index % colors.length];
}
function empty(message, description, action = '') {
  return '<div class="empty"><div class="empty-icon">' + icon('layers',24) + '</div><h3>' + message + '</h3><p>' + description + '</p>' + action + '</div>';
}
function modelMixCard() {
  const counts = new Map();
  for (const r of records) {
    const name = r.model || 'Other';
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = top[0]?.[1] || 1;
  return '<section class="panel bento-mix"><div class="panelhead"><div><div class="eyebrow">ANALYTICS</div><h2>Model distribution</h2></div><span class="count-tag blue">' + records.length + ' total</span></div>' +
    (top.length ? '<div class="mix-list">' + top.map(([name, count]) => {
      const pct = Math.max(12, Math.round((count / max) * 100));
      return '<div class="mix-row"><div class="mix-head"><strong>' + esc(name) + '</strong><span>' + count + (count === 1 ? ' run' : ' runs') + '</span></div><div class="mix-bar-track"><div class="mix-bar-fill" style="--w:' + pct + '%"></div></div></div>';
    }).join('') + '</div>' : empty('No analytics yet','Save an experiment to see your model breakdown.',button('New experiment','new','plus','secondary'))) +
    '</section>';
}
function dashboard() {
  const starter = !projects.length && !records.length;
  const stats = [
    ['Projects',projects.length,'Experiment groups','folder','blue'],
    ['Experiments',records.length,'Saved model runs','layers','violet'],
    ['Models',new Set(records.map(r => r.model.toLowerCase())).size,'Distinct model names','cube','mint'],
    ['Reports',records.filter(r => r.report).length + comparisons.length,'Generated documents','file','amber']
  ];
  return '<section class="banner"><div class="banner-copy"><div class="banner-kicker"><i></i> EXPERIMENT STUDIO</div><h1>Your ML workspace</h1><p>Track experiments, compare results and turn your work into clear AI-generated documentation.</p><div class="banner-actions">' + button('New experiment','new','plus',starter?'ghost-light':'light') + (starter ? button('Add starter demo','starter-demo','spark','light') : '') + button('Explore demos','demos','play','ghost-light') + '</div></div>' + mesh() + '</section>' +
    (starter ? '<div class="guide-strip starter-guide">' + icon('spark',22) + '<div><strong>Start with a saved example</strong><p>Add one fictional project, two runs and a comparison report to this account. Your workspace is private to your login.</p></div></div>' : '') +
    '<div class="stats">' + stats.map(([label,value,caption,symbol,color]) => '<article class="stat ' + color + '"><div class="stat-icon">' + icon(symbol,22) + '</div><div><div class="stat-label">' + label + '</div><div class="stat-value"><span aria-hidden="true" data-count="' + value + '">' + value + '</span><span class="sr-only">' + value + '</span></div><div class="stat-caption">' + caption + '</div></div></article>').join('') + '</div>' +
    '<div class="bento-grid">' +
      '<section class="panel"><div class="panelhead"><div><div class="eyebrow">WORKSPACE ACTIVITY</div><h2>Recent experiments</h2></div><div class="inline-actions">' + button('Compare runs','compare','compare','secondary') + button('View projects','projects','arrow','text-button') + '</div></div>' +
      (records.length ? recentTable(records.slice(0,5)) : empty('No experiments yet','Add a run or save the starter example.',button('Add starter demo','starter-demo','spark','secondary'))) + '</section>' +
      modelMixCard() +
    '</div>' +
    '<section class="panel"><div class="panelhead"><div><div class="eyebrow">ORGANIZATION</div><h2>Projects</h2></div>' + button('Manage projects','projects','arrow','text-button') + '</div>' +
    (projects.length ? '<div class="dashboard-projects">' + projects.slice(0,3).map(p =>
      '<button class="dashboard-project ' + folderColor(p.id) + '" data-action="project-view" data-id="' + esc(p.id) + '"><span class="folder-symbol">' + icon('folder',20) + '</span><span><strong>' + esc(p.name) + '</strong><small>' + records.filter(r=>r.projectId===p.id).length + ' runs</small></span>' + icon('arrow',16) + '</button>').join('') + '</div>' :
      empty('No projects yet','Group related experiments into a project.',button('Create project','new-project','plus','secondary'))) + '</section>' +
    '<section class="collection"><div class="panelhead"><div><div class="eyebrow">GUIDED EXAMPLES</div><h2>Explore the demo library</h2></div>' + button('All 5 examples','demos','arrow','text-button') + '</div><div class="demo-grid">' + demos.slice(0,3).map(demoCard).join('') + '</div></section>';
}
function projectObjective(project) {
  const known = {
    'student marks prediction':'Predict student marks from study habits and compare which inputs improve predictions.',
    'email spam detection':'Identify unwanted emails and compare how reliably each approach detects spam.',
    'house price prediction':'Estimate house prices from property details and compare prediction errors.'
  };
  const description = (project.description || '').trim();
  if (description && description !== 'Experiments grouped by prediction topic.') return description;
  return known[project.name.toLowerCase()] || description || 'Explore and compare experiments for this prediction task.';
}
function projectRunCard(run) {
  const metrics = Object.entries(run.metrics || {});
  return '<article class="project-run"><div class="project-run-head"><div class="folder-symbol">' + icon('flask',20) + '</div><div><h3>' + esc(run.name) + '</h3><small>' + esc(date(run.createdAt)) + '</small></div></div>' +
    '<div class="project-run-info"><div><span>Model used</span><strong>' + esc(run.model) + '</strong></div><div><span>Dataset</span><strong>' + esc(run.dataset) + '</strong></div></div>' +
    '<div class="project-inputs"><span>Input features for this experiment</span><div>' + (run.features?.length ? run.features.map(f => '<b>' + esc(f) + '</b>').join('') : '<small>Not recorded yet</small>') + '</div></div>' +
    '<div class="project-metrics">' + (metrics.length ? metrics.map(([k,v]) => '<div><span>' + esc(k.toUpperCase()) + '</span><strong>' + esc(v) + '</strong></div>').join('') : '<small>No metrics recorded</small>') + '</div>' +
    '<div class="project-run-foot">' + button('View experiment','view','arrow','text-button',run.id) + button('Edit inputs','edit',null,'text-button',run.id) + '</div></article>';
}
function projectGroups() {
  const unassigned = records.filter(r => !r.projectId || !projects.some(p => p.id === r.projectId));
  const groups = [...projects, ...(unassigned.length ? [{id:'unassigned',name:'Unassigned experiments',description:'Runs that have not been added to a project group.'}] : [])];
  if (activeProject) {
    const project = groups.find(p => p.id === activeProject);
    if (project) {
      const runs = project.id === 'unassigned' ? unassigned : records.filter(r => r.projectId === project.id);
      const modelCount = new Set(runs.map(r => r.model)).size;
      const datasetCount = new Set(runs.map(r => r.dataset)).size;
      return '<div class="inline-actions back-row">' + button('All projects','projects','arrow','text-button') + '</div>' +
        '<section class="project-overview ' + folderColor(project.id) + '"><div class="project-kicker">' + icon('folder',18) + ' PROJECT OVERVIEW</div><h1>' + esc(project.name) + '</h1><p>' + esc(projectObjective(project)) + '</p>' +
        '<div class="project-overview-stats">' + [['Experiments',runs.length],['Models',modelCount],['Datasets',datasetCount]].map(([label,value]) => '<div><strong>' + value + '</strong><span>' + label + '</span></div>').join('') + '</div>' +
        '<div class="inline-actions">' +
        (project.id !== 'unassigned' ? button('Edit project','edit-project',null,'secondary',project.id) + button('Add experiment','project-experiment','plus','primary',project.id) : '') +
        (runs.length >= 2 && project.id !== 'unassigned' ? button('Compare project runs','compare-project','compare','secondary',project.id) : '') + '</div></section>' +
        '<div class="project-section-heading"><div class="eyebrow">PROJECT CONTENTS</div><h2>Experiment summaries</h2><p>Each experiment can use different inputs and datasets. Compare results on the same test data for a fair evaluation.</p></div>' +
        (runs.length ? '<div class="project-run-grid">' + runs.map(projectRunCard).join('') + '</div>' : empty('No runs yet','Add an experiment to this project.'));
    }
    activeProject = null;
  }
  const visible = groups.filter(p => {
    const query = search.trim().toLowerCase();
    const runs = p.id === 'unassigned' ? unassigned : records.filter(r => r.projectId === p.id);
    return [p.name, p.description, ...runs.flatMap(r => [r.name,r.model,r.dataset])].join(' ').toLowerCase().includes(query);
  });
  return heading('Projects','Open a project to view, add and manage its experiments.','<div class="inline-actions">' +
    (unassigned.length ? button('Organize unassigned','organize','folder','secondary') : '') + button('New project','new-project','plus') + '</div>') +
    '<div class="folder-toolbar"><div class="searchbox">' + icon('search',19) + '<input id="project-search" placeholder="Search projects, experiments or datasets" aria-label="Search projects" value="' + esc(search) + '"></div></div>' +
    (visible.length ? '<div class="demo-grid">' + visible.map(p => {
      const count = p.id === 'unassigned' ? unassigned.length : records.filter(r => r.projectId === p.id).length;
      return '<article class="demo-card ' + folderColor(p.id) + '"><div class="demo-top"><div class="demo-icon">' + icon('folder',24) + '</div><span class="type-tag">' + count + ' runs</span></div><h3>' + esc(p.name) + '</h3><p>' + esc(projectObjective(p)) + '</p><button class="card-link" data-action="project-view" data-id="' + esc(p.id) + '">View project overview ' + icon('arrow',16) + '</button></article>';
    }).join('') + '</div>' : search ? empty('No matching projects','Try a different project, experiment or dataset name.') : empty('Create your first project','For example, group all student marks experiments together.',button('New project','new-project','plus')));
}
function render(opts = {}) {
  destroyHome?.();
  destroyHome = null;
  content.setAttribute('aria-busy','false');
  document.querySelector('#breadcrumb').textContent = titles[page];
  document.querySelectorAll('.nav').forEach(el => { el.classList.toggle('active',el.dataset.page === page); el.setAttribute('aria-current',el.dataset.page === page ? 'page' : 'false'); });
  if (page === 'home') {
    destroyHome = mountHomeAbout(content, {
      isSignedIn: true,
      onOpenWorkspace: () => navigate('dashboard'),
      onExploreDemos: () => navigate('demos')
    });
  }
  if (page === 'dashboard') content.innerHTML = dashboard();
  if (page === 'projects') {
    content.innerHTML = projectGroups();
    const input = document.querySelector('#project-search');
    if (input) input.oninput = e => {
      search = e.target.value;
      const position = e.target.selectionStart;
      render({ preserveMotion: true });
      const next = document.querySelector('#project-search');
      next?.focus();
      next?.setSelectionRange(position,position);
    };
  }
  if (page === 'demos') content.innerHTML = heading('Demo library','Explore example datasets and guided experiment comparisons.') +
    '<div class="guide-strip">' + icon('spark',22) + '<div><strong>How to run a demo</strong><p>Explore an example, add its two runs, compare metrics, and generate an AI report.</p></div></div>' +
    '<div class="project-section-heading"><div class="eyebrow">SAMPLE DATA</div><h2>Dataset examples</h2></div>' +
    '<div class="dataset-library">' + exampleDatasets.map(datasetFlipCardHtml).join('') + '</div>' +
    '<div class="project-section-heading"><div class="eyebrow">GUIDED RUNS</div><h2>Comparison examples</h2></div><div class="demo-grid library">' + demos.map(demoCard).join('') + '</div>';
  if (page === 'compare') content.innerHTML = heading('Compare runs','Select compatible runs to evaluate metrics side by side.') + compareView();
  if (page === 'reports') {
    const reports = records.filter(r => r.report);
    const cards = [...comparisons.filter(r => r.kind !== 'suggestions').map(r => ({...r, comparison:true})), ...reports];
    content.innerHTML = heading('Documentation','Open generated experiment reports and export PDF files.', button('Compare runs','compare','compare','secondary')) +
      (cards.length ? '<div class="report-grid">' + cards.map(r => '<article class="report-card"><div class="stat-icon violet">' + icon(r.comparison ? 'compare' : 'file',22) + '</div><h3>' + esc(r.name) + '</h3><p>' + esc(r.comparison ? 'Comparison report' : r.model) + ' · ' + esc(date(r.createdAt)) + '</p><div class="actions">' + button('Read report',r.comparison ? 'view-comparison' : 'view-report','file','secondary',r.id) + button('Download PDF',r.comparison ? 'pdf-comparison' : 'pdf-report','file','primary',r.id) + '</div></article>').join('') + '</div>' : empty('No reports yet','Compare runs to generate a detailed PDF report.',button('Compare runs','compare','compare','secondary')));
  }
  if (!opts.preserveMotion) {
    enhanceMotion(content);
    startLiveMesh(content);
  }
  bindMagnets(document);
  requestAnimationFrame(positionDockIndicator);
  refreshScrollProgress?.();
}
function compareView() {
  if (!records.length) return empty('No runs to compare','Add experiments or choose a guided example.',button('Explore demos','demos','spark','secondary'));
  const chosen = records.filter(r => selected.has(r.id));
  const keys = [...new Set(chosen.flatMap(r => Object.keys(r.metrics)))];
  const demo = demos.find(d => chosen.length === 2 && chosen.every(r => r.notes.includes('Demo scenario: ' + d.id)));
  let html = demo ? '<div class="guide-strip">' + icon('spark',22) + '<div><strong>Presenting · ' + demo.title + '</strong><p>' + demo.metric + ' ' + demo.takeaway + '</p></div></div>' : '';
  html += '<section class="panel"><div class="panelhead"><div><div class="eyebrow">RUN SELECTION</div><h2>Select experiments</h2></div><div class="inline-actions"><span class="count-tag">' + chosen.length + ' selected</span>' + (chosen.length ? button('Clear selection','clear-selection',null,'text-button') : '') + '</div></div><div class="select-list">' +
    records.map(r => '<label class="checkrow"><input type="checkbox" data-select="' + esc(r.id) + '"' + (selected.has(r.id) ? ' checked' : '') + '><span><strong>' + esc(r.name) + '</strong><small>' + esc(modelLabel(r.model)) + ' · ' + esc(r.dataset) + '</small></span></label>').join('') + '</div></section>';
  if (chosen.length >= 2) {
    html += '<section class="panel" id="comparison-results"><div class="panelhead"><div><div class="eyebrow">RESULTS</div><h2>Metric comparison</h2></div></div><p class="sub">These are the results entered for each selected run.</p>' + comparisonInsights(chosen,keys) + '<div class="tablewrap"><table><thead><tr><th>Run</th><th>Inputs</th><th>Dataset</th>' + keys.map(k => '<th>' + esc(k) + '</th>').join('') + '</tr></thead><tbody>' +
      chosen.map(r => '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.features?.join(', ') || 'Not recorded') + '</td><td>' + esc(r.dataset) + '</td>' + keys.map(k => '<td><strong>' + esc(r.metrics[k] ?? '—') + '</strong></td>').join('') + '</tr>').join('') + '</tbody></table></div>' +
      '<div class="chart-grid">' + keys.map(k => metricChart(k,chosen)).join('') + '</div>' +
      '<div class="comparison-footer"><div><strong>Detailed comparison report</strong><p>Includes configurations, metric results, interpretation and limitations. Available without Gemini.</p></div>' +
      (chosen.length <= 10 ? '<div class="inline-actions">' + button('Generate comparison report','generate-comparison','file') + '</div>' : '<span class="muted">Select at most 10 runs to generate a document.</span>') + '</div></section>';
  }
  return html;
}
const metricRules = {
  mae:{direction:'lower',meaning:'Average absolute prediction error'},
  rmse:{direction:'lower',meaning:'Prediction error with extra weight on large mistakes'},
  mse:{direction:'lower',meaning:'Average squared prediction error'},
  accuracy:{direction:'higher',meaning:'Share of correct predictions'},
  precision:{direction:'higher',meaning:'Share of positive predictions that are correct'},
  recall:{direction:'higher',meaning:'Share of actual positives found'},
  f1:{direction:'higher',meaning:'Balance of precision and recall'},
  r2:{direction:'higher',meaning:'How much variation the model explains relative to a mean baseline'}
};
function comparisonInsights(runs,keys) {
  const sameDataset = new Set(runs.map(r => r.dataset.trim().toLowerCase())).size === 1;
  const evaluations = new Set(runs.map(r => (r.evaluation || '').trim().toLowerCase()));
  const sameEvaluation = evaluations.size === 1 && !evaluations.has('');
  const shared = keys.filter(k => runs.every(r => typeof r.metrics[k] === 'number'));
  let html = '<div class="insight-box"><div class="insight-title">' + icon('chart',19) + '<strong>What does this mean?</strong></div>';
  if (!sameDataset) html += '<p>The dataset names differ. Check that the runs use comparable data before drawing a conclusion.</p>';
  if (!sameEvaluation) html += '<p>Evaluation setups differ or are missing. Record the same test setup before choosing a better run.</p>';
  if (!shared.length) html += '<p>No metric name is shared by every selected run. Add matching metrics to compare them directly.</p>';
  for (const key of shared) {
    const rule = metricRules[key.toLowerCase().replace(/²/g,'2').replace(/[^a-z0-9]/g,'')];
    if (!rule) { html += '<p><strong>' + esc(key) + '</strong> · Values are shown below. Check whether higher or lower is better for this metric.</p>'; continue; }
    const values = runs.map(r => r.metrics[key]);
    const best = rule.direction === 'lower' ? Math.min(...values) : Math.max(...values);
    const winners = runs.filter(r => r.metrics[key] === best);
    html += '<p><strong>' + esc(key.toUpperCase()) + '</strong> · ' + esc(rule.meaning) + '. ' + (rule.direction === 'lower' ? 'Lower is better.' : 'Higher is better.');
    if (sameDataset && sameEvaluation) {
      html += winners.length === runs.length ? ' The recorded values are tied.' : ' Best recorded value: <b>' + esc(winners.map(r => r.name).join(', ')) + '</b> (' + esc(best) + ').';
      if (runs.length === 2 && values[0] !== values[1]) {
        const gap = Number(Math.abs(values[0] - values[1]).toPrecision(6));
        const unit = key.toLowerCase() === 'mae' && runs[0].dataset.toLowerCase().includes('marks') ? ' marks' : ' units';
        html += ' The difference is ' + esc(gap) + (key.toLowerCase() === 'mae' ? unit : '') + '.';
      }
    }
    html += '</p>';
  }
  if (sameDataset) html += '<small>' + (sameEvaluation ? 'Recorded evaluation labels match. Confirm the underlying test conditions.' : 'Interpretation assumes the same test split and metric definition.') + ' Shorter bars do not always mean better results.</small>';
  return html + '</div>';
}
function metricChart(key, runs) {
  const values = runs.map(r => r.metrics[key]).filter(v => typeof v === 'number');
  if (!values.length || values.some(v => v < 0)) return '';
  const max = Math.max(...values, 0);
  const rule = metricRules[key.toLowerCase().replace(/²/g,'2').replace(/[^a-z0-9]/g,'')];
  const best = rule ? (rule.direction === 'lower' ? Math.min(...values) : Math.max(...values)) : null;
  return '<div class="metric-chart"><h3>' + esc(key) + '</h3><small>Relative to the largest value in this comparison</small>' +
    runs.map((r,i) => {
      const value = r.metrics[key];
      const width = typeof value === 'number' && max ? value / max * 100 : 0;
      const isBest = best !== null && typeof value === 'number' && value === best;
      return '<div class="bar-row"><div class="bar-label"><span>' + esc(r.name) + '</span><strong>' + esc(value ?? '—') + '</strong></div><div class="bar-track"><div class="bar-fill bar-' + (i%4) + (isBest ? ' is-best' : '') + '" style="width:' + width.toFixed(2) + '%"></div></div></div>';
    }).join('') + '</div>';
}
function showDetail(html) {
  document.querySelector('#detail-content').innerHTML = html;
  if (!detail.open) detail.showModal();
  detail.scrollTop = 0;
}
function detailHead(kicker, title) {
  return '<div class="dialoghead"><div><div class="eyebrow">' + esc(kicker) + '</div><h2>' + esc(title) + '</h2></div><button class="close" data-close="detail" aria-label="Close">×</button></div>';
}
function demoDetail(d) {
  showDetail(detailHead('GUIDED EXAMPLE · ' + d.type,d.title) +
    '<p class="sub">Fictional data for a classroom demonstration.</p>' +
    '<div class="explain"><h3>1. What are we predicting?</h3><p>' + d.goal + '</p><h3>2. What changes between runs?</h3><p>' + d.change + '</p><h3>3. How do we read the result?</h3><p>' + d.metric + '</p></div>' +
    '<div class="mini-runs">' + d.runs.map((r,i) => '<div><span class="count-tag">Run ' + (i+1) + '</span><strong>' + esc(modelLabel(r.model)) + '</strong><small>' + esc(r.model) + '</small><small>' + esc(modelHelp[r.model] || '') + '</small><small>' + esc(Object.entries(r.metrics).map(([k,v]) => k + ' ' + v).join(' · ')) + '</small></div>').join('') + '</div>' +
    '<div class="takeaway">' + icon('spark',19) + '<span><strong>Presentation takeaway</strong><br>' + d.takeaway + '</span></div>' +
    '<div class="actions">' + button('Add both & compare','load-demo','compare','primary',d.id) + '</div>');
}
function experimentDetail(r) {
  const sample = exampleDatasets.find(d => d.name === r.dataset);
  showDetail(detailHead('EXPERIMENT DETAILS',r.name) +
    '<div class="detail-meta"><div><small>Model</small><strong>' + modelDisplay(r.model) + '</strong></div><div><small>Dataset</small><strong>' + esc(r.dataset) + '</strong></div><div><small>Created</small><strong>' + esc(date(r.createdAt)) + '</strong></div></div>' +
    (modelHelp[r.model] ? '<p class="sub">' + esc(modelHelp[r.model]) + '</p>' : '') +
    (sample ? '<details class="dataset-preview"><summary>Preview example dataset</summary>' + datasetPreviewHtml(sample) + '</details>' : '') +
    '<h3>Input features</h3><div class="feature-chips">' + (r.features?.length ? r.features.map(f => '<span>' + esc(f) + '</span>').join('') : '<small>None recorded</small>') + '</div>' +
    (r.evaluation ? '<p class="sub">Evaluation setup · ' + esc(r.evaluation) + '</p>' : '') +
    (r.projectId ? '<p class="sub">Project · ' + esc(projects.find(p => p.id === r.projectId)?.name || 'Unassigned') + '</p>' : '') +
    '<h3>Recorded metrics</h3><div class="metrics">' + (Object.entries(r.metrics).map(([k,v]) => '<span class="metric"><small>' + esc(k) + '</small><strong>' + esc(v) + '</strong></span>').join('') || '<p class="sub">No metrics recorded.</p>') + '</div>' +
    '<h3>Parameters</h3><pre class="codeblock">' + esc(JSON.stringify(r.parameters,null,2)) + '</pre>' +
    (r.notes ? '<h3>Notes</h3><p class="sub">' + esc(r.notes) + '</p>' : '') +
    '<div class="actions">' + button('Compare this run','compare-one','compare','secondary',r.id) + button('Edit','edit',null,'secondary',r.id) + button('Delete','delete',null,'danger',r.id) +
    (r.report ? button('Read report','view-report','file','secondary',r.id) : '') + button(r.report ? 'Regenerate report' : 'Generate report','generate','spark','primary',r.id) + '</div>');
}
function markdown(text) {
  const inline = s => esc(s).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>');
  let inList = false, html = '';
  const lines = String(text).split('\n');
  const cells = line => line.trim().replace(/^\||\|$/g,'').split('|').map(c => c.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('|') && i + 1 < lines.length && cells(lines[i+1]).every(c => /^:?-{3,}:?$/.test(c))) {
      if (inList) { html += '</ul>'; inList = false; }
      const headers = cells(line);
      html += '<div class="tablewrap"><table><thead><tr>' + headers.map(c => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>';
      i += 2;
      while (i < lines.length && lines[i].includes('|')) {
        html += '<tr>' + cells(lines[i]).map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>';
        i++;
      }
      html += '</tbody></table></div>';
      i--;
      continue;
    }
    const bullet = line.match(/^\s*[-*] (.+)$/);
    if (bullet) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += '<li>' + inline(bullet[1]) + '</li>';
      continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    const h = line.match(/^#{1,6}\s+(.+)$/);
    if (h) html += '<h3>' + inline(h[1]) + '</h3>';
    else if (line.trim()) html += '<p>' + inline(line) + '</p>';
  }
  return html + (inList ? '</ul>' : '');
}
function reportDetail(r) {
  const isComparison = Array.isArray(r.ids);
  const analysis = r.analysis;
  const preview = analysis ? comparisonPreview(analysis) : markdown(r.report);
  showDetail(detailHead(analysis ? 'DETAILED COMPARISON REPORT' : 'DOCUMENTATION',r.name) +
    '<div class="document">' + preview + '</div><div class="actions">' +
    button('Download PDF',isComparison ? 'pdf-comparison' : 'pdf-report','file','primary',r.id) + '</div>');
}
function comparisonPreview(a) {
  const fields = [['Model','model'],['Dataset','dataset'],['Input features','features'],['Evaluation','evaluation'],['Parameters','parameters']];
  const table = '<div class="tablewrap"><table><thead><tr><th>Field</th>' + a.profiles.map(p => '<th>' + esc(p.label) + '</th>').join('') +
    '</tr></thead><tbody><tr><td>Experiment</td>' + a.profiles.map(p => '<td>' + esc(p.name) + '</td>').join('') + '</tr>' +
    fields.map(([label,key]) => '<tr><td>' + label + '</td>' + a.profiles.map(p => '<td>' + esc(p[key]) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  const list = items => '<ul>' + items.map(v => '<li>' + esc(v) + '</li>').join('') + '</ul>';
  return '<h3>Experiment configuration</h3>' + table + '<h3>Evaluation metrics</h3>' +
    (a.metrics.length ? a.metrics.map(m => '<h4>' + esc(m.name) + ' (' + esc(m.key) + ')</h4><p>' + esc(m.meaning) +
      ' Preferred direction · ' + esc(m.direction) + '</p><p>' + m.values.map((v,i) => esc(a.profiles[i].label) + ' · ' + esc(v ?? 'Not recorded')).join(' | ') +
      '</p><p>' + esc(m.observation) + '</p>').join('') : '<p>No numeric metrics recorded.</p>') +
    '<h3>Interpretation</h3>' + list(a.observations) + '<h3>Recorded notes</h3>' +
    a.profiles.map(p => '<p><strong>' + esc(p.label) + '</strong> · ' + esc(p.notes) + '</p>').join('') +
    '<h3>Limitations</h3>' + list(a.limitations) + '<h3>Next steps</h3>' + list(a.nextSteps);
}
function metricInput(name = '', value = '') {
  return '<div class="metric-input-row"><input class="metric-name" aria-label="Metric name" placeholder="e.g. accuracy" value="' + esc(name) + '" required>' +
    '<input class="metric-value" type="number" step="any" aria-label="Metric value" placeholder="e.g. 0.92" value="' + esc(value) + '" required>' +
    '<button type="button" class="close" data-action="remove-metric" aria-label="Remove metric">×</button></div>';
}
async function loadDemo(d,{starter=false}={}) {
  const marker = 'Demo scenario: ' + d.id;
  let project = projects.find(p => p.name === d.title);
  const needsRuns = d.runs.some(run => !records.some(r => r.name === run.name && r.notes.includes(marker)));
  if (!project && needsRuns) {
    project = await request('/api/projects',{method:'POST',body:JSON.stringify({name:d.title,description:d.goal})});
    projects.push(project);
  }
  const demoFeatures = {
    houses:[['Size','Location'],['Size','Location']],
    spam:[['Email text'],['Email text']],
    students:[['Study hours'],['Study hours','Attendance']],
    flowers:[['Petal length','Petal width'],['Petal length','Petal width']],
    energy:[['Temperature'],['Temperature','Previous usage']]
  };
  const ids = [];
  for (const [index,run] of d.runs.entries()) {
    let record = records.find(r => r.name === run.name && r.notes.includes(marker));
    if (!record) {
      record = await request('/api/experiments', { method:'POST', body:JSON.stringify({
        ...run, projectId:project?.id || null, features:demoFeatures[d.id]?.[index] || [], evaluation:'Fictional example test split',
        dataset:d.title + ' (fictional)', notes:marker + '\n' + d.goal + ' ' + d.change
      }) });
      records.push(record);
    }
    ids.push(record.id);
  }
  await refresh();
  selected = new Set(ids);
  if (detail.open) detail.close();
  if (starter) {
    const exists = comparisons.some(c=>c.kind==='comparison' && Array.isArray(c.ids) &&
      c.ids.length===ids.length && ids.every(id=>c.ids.includes(id)));
    if (!exists) {
      await request('/api/comparisons/document',{method:'POST',body:JSON.stringify({ids})});
      await refresh();
    }
    navigate('dashboard');
    toast('Starter project, runs and comparison report saved.');
    return;
  }
  navigate('compare');
  toast('Demo runs ready for comparison.');
}
function openEditor(id = null) {
  editing = id;
  const r = records.find(item => item.id === id);
  editingVersion = r?.version || null;
  if (detail.open) detail.close();
  form.reset();
  form.elements.projectId.innerHTML = '<option value="">Unassigned</option>' + projects.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('');
  form.elements.projectId.value = r?.projectId || presetProject || '';
  form.elements.featureText.value = (r?.features || []).join(', ');
  updateFeatures();
  presetProject = '';
  const metricRows = r ? Object.entries(r.metrics) : [];
  document.querySelector('#metric-inputs').innerHTML = (metricRows.length ? metricRows : [['','']]).map(([k,v]) => metricInput(k,v)).join('');
  form.querySelector('.advanced').open = Boolean(r && Object.keys(r.parameters).length);
  document.querySelector('#form-title').textContent = r ? 'Edit experiment' : 'New experiment';
  document.querySelector('#form-error').textContent = '';
  if (r) {
    for (const key of ['name','model','dataset','notes','evaluation']) form.elements[key].value = r[key] || '';
    form.elements.parameters.value = JSON.stringify(r.parameters,null,2);
  }
  setupModelPicker(r?.model || '');
  const sample = exampleDatasets.find(d => d.name === r?.dataset);
  datasetPicker.value = sample?.id || '';
  showDatasetPreview(sample);
  editor.showModal();
}
form.addEventListener('submit', async e => {
  e.preventDefault();
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    if (editingVersion && editing) data.version = editingVersion;
    data.projectId = data.projectId || null;
    data.features = data.featureText.split(',').map(f => f.trim()).filter(Boolean);
    delete data.featureText;
    for (const key of ['parameters']) {
      try { data[key] = JSON.parse(data[key].trim() || '{}'); }
      catch { throw new Error(key + ' must be valid JSON.'); }
      if (!data[key] || Array.isArray(data[key]) || typeof data[key] !== 'object') throw new Error(key + ' must be a JSON object.');
    }
    data.metrics = {};
    for (const row of form.querySelectorAll('.metric-input-row')) {
      const key = row.querySelector('.metric-name').value.trim();
      const raw = row.querySelector('.metric-value').value;
      const value = Number(raw);
      if (!key || raw === '' || !Number.isFinite(value)) throw new Error('Each metric needs a name and numeric value.');
      if (Object.hasOwn(data.metrics,key)) throw new Error('Metric names must be unique.');
      data.metrics[key] = value;
    }
    await request('/api/experiments' + (editing ? '/' + editing : ''), {method:editing ? 'PUT' : 'POST', body:JSON.stringify(data)});
    editor.close(); search = ''; activeProject = data.projectId || 'unassigned'; page = 'projects';
    await refresh(); toast('Experiment saved.');
  } catch (error) { document.querySelector('#form-error').textContent = error.message; }
  finally { submit.disabled = false; }
});
function updateFeatures() {
  const features = form.elements.featureText.value.split(',').map(f => f.trim()).filter(Boolean);
  document.querySelector('#feature-preview').innerHTML = features.map(f => '<span>' + esc(f) + '</span>').join('');
}
form.elements.featureText.addEventListener('input',updateFeatures);
const projectEditor = document.querySelector('#project-editor');
const projectForm = document.querySelector('#project-form');
function openProjectEditor(id = null) {
  editingProject = id;
  const project = projects.find(p => p.id === id);
  projectVersion = project?.version || null;
  projectForm.reset();
  projectForm.elements.name.value = project?.name || '';
  projectForm.elements.description.value = project?.description || '';
  document.querySelector('#project-title').textContent = project ? 'Edit project' : 'New project';
  document.querySelector('#project-error').textContent = '';
  projectEditor.showModal();
}
projectForm.addEventListener('submit',async e => {
  e.preventDefault();
  const submit = projectForm.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(projectForm));
    if (projectVersion && editingProject) data.version = projectVersion;
    const project = await request('/api/projects' + (editingProject ? '/' + editingProject : ''), {method:editingProject ? 'PUT' : 'POST',body:JSON.stringify(data)});
    projectEditor.close(); activeProject = project.id; page = 'projects';
    await refresh(); toast('Project saved.');
  } catch (error) { document.querySelector('#project-error').textContent = error.message; }
  finally { submit.disabled = false; }
});
document.addEventListener('change', e => {
  if (!e.target.dataset.select) return;
  const id = e.target.dataset.select;
  const wasSelected = e.target.checked;
  wasSelected ? selected.add(id) : selected.delete(id);
  render({ preserveMotion: true });
  const checkbox = [...document.querySelectorAll('[data-select]')].find(el => el.dataset.select === id);
  checkbox?.focus({preventScroll:true});
  if (wasSelected && selected.size === 2) document.querySelector('#comparison-results')?.scrollIntoView({behavior:reduceMotion.matches?'auto':'smooth',block:'start'});
});
document.addEventListener('click', async e => {
  const close = e.target.closest('[data-close]');
  if (close) { document.getElementById(close.dataset.close).close(); return; }
  const nav = e.target.closest('[data-page]');
  if (nav) { if (nav.dataset.page === 'projects') activeProject = null; return navigate(nav.dataset.page); }
  const el = e.target.closest('[data-action]');
  if (!el) {
    const flipCard = e.target.closest('.dataset-library .ds-flip-card');
    if (flipCard) {
      const next = flipCard.classList.toggle('is-flipped');
      flipCard.setAttribute('aria-pressed', String(next));
    }
    return;
  }
  const {action,id} = el.dataset;
  const r = records.find(item => item.id === id);
  const comparison = comparisons.find(item => item.id === id);
  const d = demos.find(item => item.id === id);
  try {
    if (action === 'new') return openEditor();
    if (action === 'flip-card') {
      const flipCard = el.closest('.dataset-library .ds-flip-card');
      if (flipCard) {
        const next = flipCard.classList.toggle('is-flipped');
        flipCard.setAttribute('aria-pressed', String(next));
      }
      return;
    }
    if (action === 'use-dataset') {
      openEditor();
      datasetPicker.value = id;
      datasetPicker.dispatchEvent(new Event('change'));
      return;
    }
    if (action === 'projects') { activeProject = null; return navigate('projects'); }

    if (action === 'organize') {
      el.disabled = true; el.textContent = 'Organizing…';
      const result = await request('/api/projects/organize-unassigned',{method:'POST'});
      await refresh();
      toast(result.moved + ' experiments organized into project folders.');
      return;
    }
    if (action === 'new-project') return openProjectEditor();
    if (action === 'edit-project') return openProjectEditor(id);
    if (action === 'project-view') { activeProject = id; return navigate('projects'); }
    if (action === 'project-experiment') { presetProject = id; return openEditor(); }
    if (action === 'compare-project') {
      selected = new Set(records.filter(run => id === 'unassigned' ? !run.projectId : run.projectId === id).map(run => run.id));
      return navigate('compare');
    }
    if (action === 'add-metric') {
      const rows = document.querySelector('#metric-inputs');
      rows.insertAdjacentHTML('beforeend',metricInput());
      rows.lastElementChild.querySelector('input').focus(); return;
    }
    if (action === 'remove-metric') {
      const rows = document.querySelector('#metric-inputs');
      if (rows.children.length > 1) el.closest('.metric-input-row').remove();
      else rows.querySelectorAll('input').forEach(input => input.value = '');
      return;
    }
    if (action === 'edit') return openEditor(id);
    if (action === 'clear-selection') {
      selected.clear();
      return render({ preserveMotion: true });
    }
    if (action === 'all') { activeProject = null; return navigate('projects'); }
    if (action === 'compare') {
      if (detail.open) detail.close();
      return navigate('compare');
    }
    if (action === 'compare-one') {
      selected = new Set([id]);
      detail.close();
      navigate('compare');
      toast('Select one more run to compare.');
      return;
    }
    if (action === 'demos') return navigate('demos');
    if (action === 'demo') return demoDetail(d);
    if (action === 'view') return experimentDetail(r);
    if (action === 'view-report') return reportDetail(r);
    if (action === 'view-comparison') return reportDetail(comparison);
    if (action === 'starter-demo') {
      if (starterLoading) return;
      starterLoading = true;
      document.querySelectorAll('[data-action="starter-demo"]').forEach(button=>{
        button.disabled=true; button.textContent='Adding starter demo…';
      });
      try { await loadDemo(demos.find(item=>item.id==='students'),{starter:true}); }
      finally { starterLoading=false; }
      return;
    }
    if (action === 'load-demo') {
      el.disabled = true; el.textContent = 'Adding runs…';
      await loadDemo(d); return;
    }
    if (action === 'delete') {
      if (!confirm('Delete this experiment and its report?')) return;
      await request('/api/experiments/' + id, {method:'DELETE'});
      detail.close(); await refresh(); toast('Experiment deleted.'); return;
    }
    if (action === 'generate') {
      el.disabled = true; el.textContent = 'Generating with Gemini…';
      await request('/api/experiments/' + id + '/document', {method:'POST'});
      detail.close(); page = 'reports'; await refresh(); toast('AI report generated.'); return;
    }
    if (action === 'generate-comparison') {
      el.disabled = true; el.textContent = 'Preparing report…';
      const result = await request('/api/comparisons/document', {method:'POST',body:JSON.stringify({ids:[...selected]})});
      page = 'reports'; await refresh(); reportDetail(result);
      toast('Detailed comparison report saved.'); return;
    }
    if (action === 'pdf-report' || action === 'pdf-comparison') {
      const a = document.createElement('a');
      if (browserMode) {
        const item = (action === 'pdf-comparison' ? comparisons : records).find(r => r.id === id);
        if (!item) throw new Error('Report not found.');
        const response = await fetch('/api/local/pdf', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(item)});
        if (!response.ok) throw new Error('PDF export failed.');
        const url = URL.createObjectURL(await response.blob());
        a.href = url; a.download = 'experiment-report.pdf'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000); return;
      }
      a.href = '/api/' + (action === 'pdf-comparison' ? 'comparisons' : 'experiments') + '/' + encodeURIComponent(id) + '/pdf';
      a.download = 'experiment-report.pdf'; a.click(); return;
    }
  } catch (error) {
    toast(error.message,'error'); el.disabled = false;
    if (action === 'generate') el.textContent = 'Generate report';
    if (action === 'generate-comparison') el.textContent = 'Generate comparison report';
    if (action === 'organize') el.textContent = 'Organize unassigned';
    if (action === 'load-demo') { el.textContent = 'Add both & compare'; await refresh().catch(() => {}); }
    if (action === 'starter-demo') {
      document.querySelectorAll('[data-action="starter-demo"]').forEach(button=>{
        button.disabled=false; button.textContent='Add starter demo';
      });
      await refresh().catch(() => {});
    }
  }
});
// Interactive Scroll Progress Indicator & Section Markers
const scrollRoot = document.querySelector('#scroll-progress');
const scrollFill = scrollRoot?.querySelector('.scroll-progress-fill');
const scrollEdge = scrollRoot?.querySelector('.scroll-progress-edge');
const scrollMarkersBox = document.querySelector('#scroll-markers');
const topbarEl = document.querySelector('.topbar');
let scrollEntries = [];
let scrollTarget = 0, scrollCurrent = 0, scrollRaf = 0, scrollIdleTimer = 0;
let markerSignature = '', trackWidth = 0;

function sectionTitle(el) {
  const headingEl = el.matches('.page-heading, .project-section-heading')
    ? el.querySelector('h1, h2')
    : el.querySelector('h1, h2, h3, .eyebrow, strong');
  const raw = (headingEl?.textContent || '').trim();
  if (raw) return raw.slice(0, 32);
  if (el.classList.contains('stats')) return 'Key metrics';
  if (el.classList.contains('bento-grid')) return 'Activity & analytics';
  return 'Section';
}

function measureScrollLayout() {
  if (!scrollRoot || !scrollFill || !scrollMarkersBox) return;
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  if (maxScroll <= 8) {
    scrollRoot.hidden = true;
    scrollRoot.classList.remove('has-progress', 'is-scrolling');
    scrollTarget = 0;
    scrollCurrent = 0;
    scrollEntries = [];
    if (markerSignature !== '') {
      markerSignature = '';
      scrollMarkersBox.innerHTML = '';
    }
    return;
  }
  scrollRoot.hidden = false;
  trackWidth = scrollRoot.clientWidth || topbarEl?.clientWidth || window.innerWidth;

  const isLongPage = maxScroll > 180;
  const candidates = isLongPage
    ? [...content.querySelectorAll('.banner, .page-heading, .project-overview, .stats, .bento-grid, .panel, .collection, .project-section-heading, .guide-strip, .report-grid, .dataset-library, .demo-grid')]
        .filter(el => !el.closest('.bento-grid') || el.classList.contains('bento-grid'))
    : [];

  const topOffset = (topbarEl?.getBoundingClientRect().height || 64) + 14;
  const rawEntries = [];
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.height < 24) continue;
    const scrollTargetY = Math.max(0, Math.min(maxScroll, rect.top + window.scrollY - topOffset));
    const ratio = Math.min(0.98, Math.max(0.02, scrollTargetY / maxScroll));
    const last = rawEntries[rawEntries.length - 1];
    if (last && (Math.abs(ratio - last.ratio) < 0.06 || Math.abs(scrollTargetY - last.y) < 90)) continue;
    rawEntries.push({ el, y: scrollTargetY, ratio, label: sectionTitle(el) });
  }

  scrollEntries = rawEntries.length >= 2 ? rawEntries : [];
  const nextSig = scrollEntries.map(e => `${e.label}:${e.ratio.toFixed(2)}`).join('|');
  if (nextSig !== markerSignature) {
    markerSignature = nextSig;
    scrollMarkersBox.innerHTML = scrollEntries.map((entry, idx) => {
      const pct = (entry.ratio * 100).toFixed(2);
      const edge = entry.ratio < 0.14 ? 'start' : entry.ratio > 0.86 ? 'end' : 'mid';
      return `<button type="button" class="scroll-marker" data-marker-idx="${idx}" data-edge="${edge}" style="left:${pct}%" aria-label="Jump to ${esc(entry.label)}"><span class="scroll-marker-tip">${esc(entry.label)}</span></button>`;
    }).join('');
  }
  updateScrollTarget();
}

function paintScrollProgress() {
  if (!scrollRoot || scrollRoot.hidden) return;
  const p = Math.min(1, Math.max(0, scrollCurrent));
  scrollFill.style.transform = `scaleX(${p.toFixed(4)})`;
  if (scrollEdge) {
    const px = (p * trackWidth).toFixed(2);
    scrollEdge.style.transform = `translate3d(calc(${px}px - 22px), -50%, 0)`;
  }
  scrollRoot.classList.toggle('has-progress', p > 0.004);

  if (scrollEntries.length) {
    const markers = scrollMarkersBox.querySelectorAll('.scroll-marker');
    let currentIdx = -1;
    for (let i = 0; i < scrollEntries.length; i++) {
      if (p + 0.015 >= scrollEntries[i].ratio) currentIdx = i;
    }
    markers.forEach((btn, idx) => {
      btn.classList.toggle('is-passed', idx < currentIdx);
      btn.classList.toggle('is-current', idx === currentIdx);
    });
  }
}

function animateScrollProgress() {
  scrollRaf = 0;
  if (reduceMotion.matches) {
    scrollCurrent = scrollTarget;
    paintScrollProgress();
    return;
  }
  const diff = scrollTarget - scrollCurrent;
  if (Math.abs(diff) < 0.0008) {
    scrollCurrent = scrollTarget;
    paintScrollProgress();
    return;
  }
  scrollCurrent += diff * 0.24;
  paintScrollProgress();
  scrollRaf = requestAnimationFrame(animateScrollProgress);
}

function updateScrollTarget() {
  if (!scrollRoot || scrollRoot.hidden) return;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  scrollTarget = Math.min(1, Math.max(0, window.scrollY / maxScroll));
  if (reduceMotion.matches) {
    scrollCurrent = scrollTarget;
    paintScrollProgress();
  } else if (!scrollRaf) {
    scrollRaf = requestAnimationFrame(animateScrollProgress);
  }
}

function refreshScrollProgress() {
  measureScrollLayout();
  paintScrollProgress();
}

scrollMarkersBox?.addEventListener('click', e => {
  const btn = e.target.closest('[data-marker-idx]');
  if (!btn) return;
  const entry = scrollEntries[Number(btn.dataset.markerIdx)];
  if (!entry) return;
  window.scrollTo({ top: entry.y, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
});

window.addEventListener('scroll', () => {
  if (!scrollRoot || scrollRoot.hidden) return;
  scrollRoot.classList.add('is-scrolling');
  clearTimeout(scrollIdleTimer);
  scrollIdleTimer = setTimeout(() => scrollRoot.classList.remove('is-scrolling'), 220);
  updateScrollTarget();
}, { passive: true });

let scrollRefreshTimer = 0, scrollRefreshRaf = 0;
function scheduleScrollRefresh() {
  if (scrollRefreshTimer || scrollRefreshRaf) return;
  scrollRefreshTimer = setTimeout(() => {
    scrollRefreshTimer = 0;
    scrollRefreshRaf = requestAnimationFrame(() => {
      scrollRefreshRaf = 0;
      refreshScrollProgress();
    });
  }, 90);
}
window.addEventListener('resize', scheduleScrollRefresh, { passive: true });
if ('ResizeObserver' in window && content) {
  new ResizeObserver(scheduleScrollRefresh).observe(content);
}
if ('MutationObserver' in window && content) {
  new MutationObserver(scheduleScrollRefresh).observe(content, { childList: true, subtree: true });
}
refreshScrollProgress();

try {
  const status = await request('/api/status');
  if (!status.databaseConnected) throw new Error('Database unavailable. Please try again later.');
  const badge = document.querySelector('#ai-status');
  badge.innerHTML = '<i></i> ' + (status.geminiConfigured ? 'Gemini configured' : 'Gemini not configured');
  badge.title = status.geminiConfigured ? 'Gemini configured' : 'Gemini not configured';
  badge.classList.toggle('off',!status.geminiConfigured);
  const accInitial = document.querySelector('#account-initial');
  const accName = document.querySelector('#account-name');
  const accEmail = document.querySelector('#account-email');
  const accBtn = document.querySelector('#account-btn');
  if (status.user?.email) {
    const mail = status.user.email;
    const displayName = status.user.name || mail.split('@')[0];
    const ch = (displayName.trim()[0] || mail[0] || 'U').toUpperCase();
    if (accInitial) accInitial.textContent = ch;
    if (accName) accName.textContent = displayName;
    if (accEmail) accEmail.textContent = mail;
    if (accBtn) {
      accBtn.setAttribute('aria-label', `Signed in as ${mail}`);
      accBtn.title = mail;
    }
  } else {
    if (accName) accName.textContent = 'Workspace session';
    if (accEmail) accEmail.textContent = 'Authenticated session';
  }
  await refresh();
} catch (error) {
  content.setAttribute('aria-busy','false');
  content.innerHTML = empty('Workspace unavailable',esc(error.message),'<button class="secondary" id="retry-workspace" type="button">Try again</button>');
  document.querySelector('#retry-workspace').addEventListener('click',()=>location.reload());
}

const cmdDialog = document.querySelector('#command-palette');
const cmdTrigger = document.querySelector('#cmd-trigger');
const cmdInput = document.querySelector('#command-input');
const cmdResults = document.querySelector('#command-results');
let cmdItems = [], cmdIndex = 0;

function buildCommands(query = '') {
  const q = query.trim().toLowerCase();
  const base = [
    { label:'New experiment', meta:'Action', run:()=>openEditor() },
    { label:'New project', meta:'Action', run:()=>openProjectEditor() },
    { label:'Toggle light / dark theme', meta:'Theme', run:()=>themeButton?.click() },
    { label:'Go to Home', meta:'Page', run:()=>navigate('home') },
    { label:'Go to Dashboard', meta:'Page', run:()=>navigate('dashboard') },
    { label:'Go to Projects', meta:'Page', run:()=>navigate('projects') },
    { label:'Go to Compare runs', meta:'Page', run:()=>navigate('compare') },
    { label:'Go to Documentation', meta:'Page', run:()=>navigate('reports') },
    { label:'Go to Demo library', meta:'Page', run:()=>navigate('demos') },
    ...projects.map(p => ({ label:p.name, meta:'Project', run:()=>{ activeProject = p.id; navigate('projects'); } })),
    ...records.map(r => ({ label:r.name, meta:`Experiment · ${r.model}`, run:()=>experimentDetail(r) })),
    ...comparisons.map(c => ({ label:c.name, meta:'Comparison report', run:()=>reportDetail(c) }))
  ];
  return q ? base.filter(item => item.label.toLowerCase().includes(q) || item.meta.toLowerCase().includes(q)) : base.slice(0, 10);
}
function renderCommands() {
  cmdItems = buildCommands(cmdInput?.value || '');
  cmdIndex = Math.min(cmdIndex, Math.max(0, cmdItems.length - 1));
  if (!cmdResults) return;
  if (!cmdItems.length) {
    cmdResults.innerHTML = '<div class="command-empty">No matching experiments, projects, or actions.</div>';
    return;
  }
  cmdResults.innerHTML = cmdItems.map((item, i) =>
    `<button type="button" class="command-item${i === cmdIndex ? ' is-active' : ''}" data-cmd-idx="${i}" role="option" aria-selected="${i === cmdIndex}">` +
    `<span>${esc(item.label)}</span><small>${esc(item.meta)}</small></button>`
  ).join('');
}
function openCommandPalette() {
  if (!cmdDialog || cmdDialog.open) return;
  cmdInput.value = '';
  cmdIndex = 0;
  renderCommands();
  cmdDialog.showModal();
  cmdInput.focus();
}
function runCommandAt(idx) {
  const item = cmdItems[idx];
  if (!item) return;
  cmdDialog.close();
  item.run();
}
const topbarMenuWrap = document.querySelector('#topbar-menu-wrap');
const topbarMenuBtn = document.querySelector('#topbar-menu-btn');
const topbarPopover = document.querySelector('#topbar-popover');
const accountBtn = document.querySelector('#account-btn');
const accountPopover = document.querySelector('#account-popover');
function setAccountMenu(open) {
  if (!accountPopover || !accountBtn) return;
  if (open) setTopbarMenu(false);
  accountPopover.hidden = !open;
  accountBtn.setAttribute('aria-expanded', String(open));
}
function setTopbarMenu(open) {
  if (!topbarPopover || !topbarMenuBtn) return;
  if (open) setAccountMenu(false);
  topbarPopover.hidden = !open;
  topbarMenuBtn.setAttribute('aria-expanded', String(open));
  topbarMenuBtn.setAttribute('aria-label', open ? 'Close workspace menu' : 'Open workspace menu');
}
topbarMenuBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  setTopbarMenu(Boolean(topbarPopover?.hidden));
});
accountBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  setAccountMenu(Boolean(accountPopover?.hidden));
});
document.addEventListener('click', (e) => {
  if (!topbarMenuWrap?.contains(e.target)) {
    if (topbarPopover && !topbarPopover.hidden) setTopbarMenu(false);
    if (accountPopover && !accountPopover.hidden) setAccountMenu(false);
  }
});
cmdTrigger?.addEventListener('click', () => { setTopbarMenu(false); openCommandPalette(); });
cmdInput?.addEventListener('input', () => { cmdIndex = 0; renderCommands(); });
cmdInput?.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (cmdItems.length) { cmdIndex = (cmdIndex + 1) % cmdItems.length; renderCommands(); } }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (cmdItems.length) { cmdIndex = (cmdIndex - 1 + cmdItems.length) % cmdItems.length; renderCommands(); } }
  else if (e.key === 'Enter') { e.preventDefault(); runCommandAt(cmdIndex); }
});
cmdResults?.addEventListener('click', e => {
  const btn = e.target.closest('[data-cmd-idx]');
  if (btn) runCommandAt(Number(btn.dataset.cmdIdx));
});
cmdDialog?.addEventListener('click', e => { if (e.target === cmdDialog) cmdDialog.close(); });
detail?.addEventListener('click', e => { if (e.target === detail) detail.close(); });
editor?.addEventListener('click', e => { if (e.target === editor) editor.close(); });
projectEditor?.addEventListener('click', e => { if (e.target === projectEditor) projectEditor.close(); });
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('ds-flip-card')) {
    e.preventDefault();
    e.target.classList.toggle('is-flipped');
    return;
  }
  if (e.key === 'Escape') {
    if (topbarPopover && !topbarPopover.hidden) { setTopbarMenu(false); topbarMenuBtn?.focus(); return; }
    if (accountPopover && !accountPopover.hidden) { setAccountMenu(false); accountBtn?.focus(); return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    setTopbarMenu(false);
    setAccountMenu(false);
    if (cmdDialog?.open) cmdDialog.close();
    else openCommandPalette();
  }
});

if (!reduceMotion.matches) {
  const auroraLayer = document.createElement('div');
  auroraLayer.className = 'cursor-aurora';
  auroraLayer.setAttribute('aria-hidden', 'true');
  document.body.prepend(auroraLayer);

  let tx = window.innerWidth * 0.5, ty = window.innerHeight * 0.35;
  let cx = tx, cy = ty, raf = 0, lastAt = 0;
  const step = now => {
    const dtFactor = lastAt ? Math.min(2.5, Math.max(0.25, (now - lastAt) / 16.667)) : 1;
    lastAt = now;
    const smooth = 1 - Math.pow(0.86, dtFactor);
    cx += (tx - cx) * smooth;
    cy += (ty - cy) * smooth;
    auroraLayer.style.setProperty('--cx', cx.toFixed(1) + 'px');
    auroraLayer.style.setProperty('--cy', cy.toFixed(1) + 'px');
    if (Math.abs(tx - cx) > 0.3 || Math.abs(ty - cy) > 0.3) {
      raf = requestAnimationFrame(step);
    } else {
      raf = 0;
      lastAt = 0;
    }
  };
  window.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    tx = e.clientX;
    ty = e.clientY;
    document.body.classList.add('cursor-active');
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    document.body.classList.remove('cursor-active');
  });

  // Atelier Screen-Wide Click Quantum Shockwave & Spark Burst Engine
  const burstCanvas = document.createElement('canvas');
  burstCanvas.className = 'cursor-burst-canvas';
  burstCanvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(burstCanvas);
  const bCtx = burstCanvas.getContext('2d');
  if (bCtx) {
    const lowEndBurst = ((navigator.hardwareConcurrency || 4) <= 4) || ((navigator.deviceMemory || 8) <= 4);
    let bw = 0, bh = 0, burstRaf = 0, burstLast = 0, pulseTimer = 0;
    const bursts = [];

    const sizeBurst = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, lowEndBurst ? 1.25 : 1.5);
      bw = window.innerWidth || 1200;
      bh = window.innerHeight || 800;
      burstCanvas.width = Math.round(bw * dpr);
      burstCanvas.height = Math.round(bh * dpr);
      bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    sizeBurst();
    window.addEventListener('resize', sizeBurst, { passive: true });

    const glowSprite = document.createElement('canvas');
    glowSprite.width = glowSprite.height = 96;
    const gsCtx = glowSprite.getContext('2d');
    if (gsCtx) {
      const g = gsCtx.createRadialGradient(48, 48, 2, 48, 48, 48);
      g.addColorStop(0, 'rgba(255, 250, 236, 0.92)');
      g.addColorStop(0.28, 'rgba(242, 215, 156, 0.56)');
      g.addColorStop(0.62, 'rgba(229, 169, 76, 0.18)');
      g.addColorStop(1, 'rgba(229, 169, 76, 0)');
      gsCtx.fillStyle = g;
      gsCtx.fillRect(0, 0, 96, 96);
    }

    const burstPalette = () => {
      const isLight = document.documentElement.dataset.theme === 'light';
      const isHalogen = document.documentElement.dataset.lampTemp === '4800k';
      if (isLight) return ['#B9791D', '#D49B42', '#0D9468', '#F2D79C', '#78480A'];
      if (isHalogen) return ['#F2F8FF', '#C9DEF5', '#7FAEE8', '#FFF1CE', '#6BC49C'];
      return ['#FFF6E0', '#F2D79C', '#E5A94C', '#C4721C', '#6BC49C'];
    };

    const spawnBurst = (x, y) => {
      const colors = burstPalette();
      const sparkCount = lowEndBurst ? 16 : 22;
      const sparks = [];
      for (let i = 0; i < sparkCount; i++) {
        const ang = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
        const speed = 2.6 + Math.random() * 5.8;
        sparks.push({
          x, y,
          px: x, py: y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          curl: (Math.random() - 0.5) * 0.08,
          size: 1.4 + Math.random() * 2.2,
          color: colors[i % colors.length],
          drag: 0.92 + Math.random() * 0.04,
          life: 0,
          maxLife: 0.65 + Math.random() * 0.35
        });
      }
      bursts.push({
        x, y,
        age: 0,
        duration: 0.95,
        rot: Math.random() * Math.PI,
        rotSpeed: (Math.random() > 0.5 ? 1 : -1) * 1.9,
        colors,
        sparks
      });
      if (bursts.length > 6) bursts.shift();

      tx = x; ty = y;
      document.body.classList.add('cursor-active');
      auroraLayer.classList.add('is-pulsing');
      clearTimeout(pulseTimer);
      pulseTimer = setTimeout(() => auroraLayer.classList.remove('is-pulsing'), 340);
      if (!raf) raf = requestAnimationFrame(step);
      if (!burstRaf) {
        burstLast = performance.now();
        burstRaf = requestAnimationFrame(drawBursts);
      }
    };

    const drawBursts = now => {
      burstRaf = 0;
      const dtSec = Math.min(0.05, Math.max(0.004, (now - burstLast) / 1000));
      const dtFactor = dtSec / 0.016667;
      burstLast = now;

      bCtx.clearRect(0, 0, bw, bh);

      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.age += dtSec;
        const p = b.age / b.duration;
        if (p >= 1) {
          bursts.splice(i, 1);
          continue;
        }
        const easeOut = 1 - Math.pow(1 - p, 3);
        const alpha = 1 - Math.pow(p, 1.45);
        b.rot += b.rotSpeed * dtSec;

        // 1. Central radiant plasma bloom
        const glowR = 34 + easeOut * 110;
        bCtx.globalAlpha = Math.max(0, (1 - p * 1.15) * 0.78);
        bCtx.drawImage(glowSprite, b.x - glowR, b.y - glowR, glowR * 2, glowR * 2);

        // 2. Primary expanding shockwave ring
        const r1 = 6 + easeOut * 145;
        bCtx.globalAlpha = alpha * 0.85;
        bCtx.strokeStyle = b.colors[1];
        bCtx.lineWidth = Math.max(0.8, 3.2 * (1 - p));
        bCtx.beginPath();
        bCtx.arc(b.x, b.y, r1, 0, Math.PI * 2);
        bCtx.stroke();

        // 3. Delayed inner harmonic echo ring
        if (p > 0.08) {
          const ep = (p - 0.08) / 0.92;
          const r2 = 4 + (1 - Math.pow(1 - ep, 3)) * 102;
          bCtx.globalAlpha = (1 - ep) * 0.65;
          bCtx.strokeStyle = b.colors[4];
          bCtx.lineWidth = Math.max(0.7, 2.2 * (1 - ep));
          bCtx.beginPath();
          bCtx.arc(b.x, b.y, r2, 0, Math.PI * 2);
          bCtx.stroke();
        }

        // 4. Spinning segmented telemetry ring
        const rRot = 10 + easeOut * 78;
        bCtx.globalAlpha = alpha * 0.72;
        bCtx.strokeStyle = b.colors[2];
        bCtx.lineWidth = 1.6;
        bCtx.setLineDash([10, 8]);
        bCtx.beginPath();
        bCtx.arc(b.x, b.y, rRot, b.rot, b.rot + Math.PI * 2);
        bCtx.stroke();
        bCtx.setLineDash([]);

        // 5. Rotating geometric hexagon lattice core
        if (p < 0.78) {
          const hp = p / 0.78;
          const hr = 8 + (1 - Math.pow(1 - hp, 2.4)) * 54;
          bCtx.globalAlpha = (1 - hp) * 0.82;
          bCtx.strokeStyle = b.colors[0];
          bCtx.lineWidth = 1.4;
          bCtx.beginPath();
          for (let s = 0; s <= 6; s++) {
            const a = -b.rot * 1.4 + (s / 6) * Math.PI * 2;
            const hx = b.x + Math.cos(a) * hr;
            const hy = b.y + Math.sin(a) * hr;
            s === 0 ? bCtx.moveTo(hx, hy) : bCtx.lineTo(hx, hy);
          }
          bCtx.stroke();
        }

        // 6. Swirling comet sparks & glowing micro-embers
        for (let j = 0; j < b.sparks.length; j++) {
          const s = b.sparks[j];
          s.life += dtSec;
          if (s.life >= s.maxLife) continue;
          const sp = s.life / s.maxLife;
          s.px = s.x; s.py = s.y;
          const ca = Math.cos(s.curl * dtFactor), sa = Math.sin(s.curl * dtFactor);
          const nvx = s.vx * ca - s.vy * sa;
          const nvy = s.vx * sa + s.vy * ca;
          const drag = Math.pow(s.drag, dtFactor);
          s.vx = nvx * drag;
          s.vy = nvy * drag + 0.045 * dtFactor;
          s.x += s.vx * dtFactor;
          s.y += s.vy * dtFactor;

          const sAlpha = Math.max(0, 1 - sp * sp);
          bCtx.globalAlpha = sAlpha * 0.88;
          bCtx.strokeStyle = s.color;
          bCtx.lineWidth = Math.max(0.8, s.size * (1 - sp * 0.5));
          bCtx.lineCap = 'round';
          bCtx.beginPath();
          bCtx.moveTo(s.px, s.py);
          bCtx.lineTo(s.x, s.y);
          bCtx.stroke();

          bCtx.globalAlpha = sAlpha;
          bCtx.fillStyle = '#FFFFFF';
          bCtx.beginPath();
          bCtx.arc(s.x, s.y, Math.max(0.7, s.size * 0.52 * (1 - sp * 0.4)), 0, Math.PI * 2);
          bCtx.fill();
        }
      }
      bCtx.globalAlpha = 1;
      if (bursts.length) burstRaf = requestAnimationFrame(drawBursts);
    };

    window.addEventListener('pointerdown', e => {
      if (reduceMotion.matches || e.button > 0) return;
      spawnBurst(e.clientX, e.clientY);
    }, { passive: true });
  }
}
