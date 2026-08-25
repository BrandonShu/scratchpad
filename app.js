const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const stage = $('#stage'), canvas = $('#drawCanvas'), ctx = canvas.getContext('2d'), itemsLayer = $('#itemsLayer');
const APP_KEY = 'mumble-pads-v2', OLD_KEY = 'mumble-board-v1';
let tool = 'select', color = '#20201e', zoom = 1, drawing = false, selected = null;
let penType = 'pen', penSize = 3;
let drawingDirty = false, loadToken = 0, app = loadApp();
const undoHistory = new Map(), redoHistory = new Map();

function makeId() { return `pad-${Date.now()}-${Math.random().toString(36).slice(2,7)}`; }
function blankPad(title = 'Untitled brainstorm') { return { id: makeId(), title, drawing: '', hasDrawing: false, items: [], updated: Date.now() }; }
function loadApp() {
  try {
    const saved = JSON.parse(localStorage.getItem(APP_KEY) || 'null');
    if (saved?.pads?.length) return saved;
    const old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null');
    if (old) { const pad = { id: makeId(), title: old.title || 'Untitled brainstorm', drawing: old.drawing || '', hasDrawing: !!old.drawing, items: old.items || [], updated: Date.now() }; return { activeId: pad.id, pads: [pad] }; }
  } catch {}
  const pad = blankPad(); return { activeId: pad.id, pads: [pad] };
}
function activePad() { return app.pads.find(p => p.id === app.activeId) || app.pads[0]; }
function saveApp() { localStorage.setItem(APP_KEY, JSON.stringify(app)); }
function boardTitle() { return $('#boardTitle').firstChild.nodeValue.trim(); }
function setBoardTitle(title) { $('#boardTitle').firstChild.nodeValue = `${title} `; }
function snapshot() {
  return {
    title: boardTitle(), drawing: drawingDirty ? canvas.toDataURL() : '', hasDrawing: drawingDirty,
    items: $$('.board-item').map(el => {
      const type = el.classList.contains('text-item') ? 'text' : el.classList.contains('shape-item') ? 'shape' : 'image';
      return { type, x: parseFloat(el.style.left), y: parseFloat(el.style.top),
        content: type === 'text' ? el.innerHTML : type === 'image' ? $('img', el).src : '',
        shape: el.dataset.shape || '', caption: $('.caption', el)?.textContent || '',
        color: type === 'shape' ? el.style.getPropertyValue('--shape-color') : el.style.color || color };
    })
  };
}
function snapshotString(data = snapshot()) { return JSON.stringify(data); }
function saveCurrent(pushHistory = false) {
  const pad = activePad(); if (!pad) return;
  const data = snapshot(); Object.assign(pad, data, {updated: Date.now()}); saveApp();
  if (pushHistory) {
    const stack = undoHistory.get(pad.id) || [];
    const value = snapshotString(data);
    if (stack.at(-1) !== value) stack.push(value);
    if (stack.length > 40) stack.shift();
    undoHistory.set(pad.id, stack); redoHistory.set(pad.id, []);
  }
  updateHistoryButtons(); renderPads();
}

function sizeCanvas() {
  const current = canvas.width ? snapshot() : null;
  canvas.width = stage.clientWidth; canvas.height = stage.clientHeight;
  if (current) applyDrawing(current.drawing, current.hasDrawing);
}
function applyDrawing(src, hasDrawing) {
  const token = ++loadToken; ctx.clearRect(0, 0, canvas.width, canvas.height); drawingDirty = !!hasDrawing;
  if (!src || !hasDrawing) return;
  const img = new Image(); img.onload = () => { if (token === loadToken) ctx.drawImage(img, 0, 0); }; img.src = src;
}
function applySnapshot(data) {
  if (selected) selected.classList.remove('selected'); selected = null;
  itemsLayer.innerHTML = ''; setBoardTitle(data.title || 'Untitled brainstorm'); applyDrawing(data.drawing, data.hasDrawing);
  (data.items || []).forEach(item => item.type === 'text'
    ? addText(item.x, item.y, item.content, item.color, false)
    : item.type === 'shape' ? addShape(item.shape, item.x, item.y, item.color, false)
    : addImage(item.content, item.x, item.y, item.caption, false));
  $('#welcomeCard').classList.toggle('hidden', !!(data.items?.length || data.hasDrawing));
}
function loadPad(id, close = true) {
  if (app.activeId && app.activeId !== id) saveCurrent(false);
  app.activeId = id; const pad = activePad(); if (!pad) return;
  applySnapshot(pad); saveApp();
  if (!undoHistory.has(id)) undoHistory.set(id, [snapshotString(pad)]);
  if (!redoHistory.has(id)) redoHistory.set(id, []);
  renderPads(); updateHistoryButtons(); if (close) closePads();
}

function boardPoint(event) { const r = stage.getBoundingClientRect(); return {x:(event.clientX-r.left)/zoom,y:(event.clientY-r.top)/zoom}; }
function setTool(next) {
  tool = next; $$('.tool[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  stage.classList.toggle('pen-mode', tool === 'pen'); stage.classList.toggle('text-mode', tool === 'text');
  if (selected) selected.classList.remove('selected'); selected = null;
}
function addText(x, y, html = '', ink = color, focus = true) {
  const el = document.createElement('div'); el.className = 'board-item text-item';
  el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.color = ink; el.innerHTML = html || 'Type your idea…';
  itemsLayer.appendChild(el); makeInteractive(el);
  if (focus) { el.contentEditable = 'true'; el.classList.add('selected'); selected = el; el.focus(); const range = document.createRange(); range.selectNodeContents(el); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); }
  return el;
}
function addImage(src, x = 990, y = 620, caption = 'A thought worth keeping', persist = true) {
  const el = document.createElement('div'); el.className = 'board-item image-item'; el.style.left = `${x}px`; el.style.top = `${y}px`;
  const img = document.createElement('img'); img.src = src; img.alt = 'Added inspiration';
  const cap = document.createElement('div'); cap.className = 'caption'; cap.textContent = caption;
  el.append(img, cap); itemsLayer.appendChild(el); makeInteractive(el); if (persist) saveCurrent(true);
}
function addShape(shape, x = 1030, y = 650, ink = color, persist = true) {
  const el = document.createElement('div'); el.className = 'board-item shape-item'; el.dataset.shape = shape;
  el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.setProperty('--shape-color', ink || color);
  const render = document.createElement('i'); render.className = `shape-render ${shape}`;
  if (shape === 'arrow') render.textContent = '→'; if (shape === 'star') render.textContent = '★';
  el.appendChild(render); itemsLayer.appendChild(el); makeInteractive(el);
  $('#welcomeCard').classList.add('hidden'); if (persist) saveCurrent(true); return el;
}
function makeInteractive(el) {
  el.addEventListener('pointerdown', event => {
    if (tool !== 'select' || el.contentEditable === 'true') return; event.stopPropagation();
    if (selected) selected.classList.remove('selected'); selected = el; el.classList.add('selected');
    const start = boardPoint(event), left = parseFloat(el.style.left), top = parseFloat(el.style.top); el.setPointerCapture(event.pointerId);
    const move = e => { const p = boardPoint(e); el.style.left = `${left+p.x-start.x}px`; el.style.top = `${top+p.y-start.y}px`; };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', () => { el.removeEventListener('pointermove', move); saveCurrent(true); }, {once:true});
  });
  if (el.classList.contains('text-item')) {
    el.addEventListener('dblclick', e => { e.stopPropagation(); el.contentEditable = 'true'; el.focus(); });
    el.addEventListener('blur', () => { el.contentEditable = 'false'; if (!el.textContent.trim()) el.remove(); saveCurrent(true); });
  }
}

stage.addEventListener('dblclick', e => { if (![stage,canvas,itemsLayer].includes(e.target)) return; const p=boardPoint(e); addText(p.x,p.y); $('#welcomeCard').classList.add('hidden'); setTool('select'); });
const penPresets = { pen:{alpha:1,multiplier:1,dash:[]}, pencil:{alpha:.62,multiplier:.7,dash:[1,1]}, marker:{alpha:.82,multiplier:2.2,dash:[]}, highlighter:{alpha:.28,multiplier:4,dash:[]} };
stage.addEventListener('pointerdown', e => {
  if (tool === 'text' && [stage,canvas,itemsLayer].includes(e.target)) { const p=boardPoint(e); addText(p.x,p.y); $('#welcomeCard').classList.add('hidden'); setTool('select'); return; }
  if (tool !== 'pen') { if (selected) selected.classList.remove('selected'); selected=null; return; }
  drawing=true; const p=boardPoint(e), preset=penPresets[penType]; ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.strokeStyle=color; ctx.globalAlpha=preset.alpha; ctx.lineWidth=Math.max(1,penSize*preset.multiplier); ctx.setLineDash(preset.dash); ctx.lineCap=penType==='highlighter'?'butt':'round'; ctx.lineJoin='round';
});
stage.addEventListener('pointermove', e => { if (!drawing) return; const p=boardPoint(e); ctx.lineTo(p.x,p.y); ctx.stroke(); drawingDirty=true; });
window.addEventListener('pointerup', () => { if (drawing) { drawing=false; ctx.globalAlpha=1; ctx.setLineDash([]); saveCurrent(true); } });

$$('.tool[data-tool]').forEach(btn => btn.addEventListener('click', () => setTool(btn.dataset.tool)));
function closeToolPanels(except = '') { $$('.tool-panel').forEach(panel => { if (panel.id !== except) panel.classList.remove('open'); }); }
$('#penTool').addEventListener('click', e => { e.stopPropagation(); const panel=$('#penPanel'); const opening=!panel.classList.contains('open'); closeToolPanels(); panel.classList.toggle('open',opening); });
$('#shapeTool').addEventListener('click', e => { e.stopPropagation(); setTool('select'); const panel=$('#shapePanel'); const opening=!panel.classList.contains('open'); closeToolPanels(); panel.classList.toggle('open',opening); });
$$('.panel-close').forEach(btn=>btn.addEventListener('click',()=>closeToolPanels()));
$$('.tool-panel').forEach(panel=>panel.addEventListener('click',e=>e.stopPropagation()));
document.addEventListener('click',()=>closeToolPanels());
$$('.pen-choice').forEach(btn=>btn.addEventListener('click',()=>{penType=btn.dataset.pen;$$('.pen-choice').forEach(choice=>choice.classList.toggle('active',choice===btn));setTool('pen');toast(`${btn.querySelector('strong').textContent} selected`);}));
$('#penSize').addEventListener('input',e=>{penSize=Number(e.target.value);$('#penSizeLabel').textContent=`${penSize} px`;});
$$('.shape-choice').forEach(btn=>{
  btn.addEventListener('pointerdown',e=>{
    if(e.button!==0)return; const start={x:e.clientX,y:e.clientY}; let ghost=null,draggingShape=false;
    const move=event=>{if(!draggingShape&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>7){draggingShape=true;btn._justDragged=true;ghost=document.createElement('div');ghost.className='shape-drag-ghost';ghost.appendChild(btn.querySelector('.mini-shape').cloneNode(true));document.body.appendChild(ghost);stage.classList.add('shape-drag');}if(ghost){ghost.style.left=`${event.clientX}px`;ghost.style.top=`${event.clientY}px`;}};
    const up=event=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);if(ghost)ghost.remove();stage.classList.remove('shape-drag');if(draggingShape){const rect=stage.getBoundingClientRect();if(event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom){const p=boardPoint(event);addShape(btn.dataset.shape,p.x-70,p.y-55);closeToolPanels();toast('Shape added to the pad');}setTimeout(()=>btn._justDragged=false,0);}};
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);
  });
  btn.addEventListener('dragstart',e=>{e.dataTransfer.setData('application/x-mumble-shape',btn.dataset.shape);e.dataTransfer.effectAllowed='copy';stage.classList.add('shape-drag');});
  btn.addEventListener('dragend',()=>stage.classList.remove('shape-drag'));
  btn.addEventListener('click',()=>{if(btn._justDragged)return;addShape(btn.dataset.shape);closeToolPanels();toast(`${btn.querySelector('span').textContent} added`);});
});
stage.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('application/x-mumble-shape')){e.preventDefault();e.dataTransfer.dropEffect='copy';stage.classList.add('shape-drag');}});
stage.addEventListener('dragleave',e=>{if(!stage.contains(e.relatedTarget))stage.classList.remove('shape-drag');});
stage.addEventListener('drop',e=>{const shape=e.dataTransfer.getData('application/x-mumble-shape');if(!shape)return;e.preventDefault();const p=boardPoint(e);addShape(shape,p.x-70,p.y-55);stage.classList.remove('shape-drag');closeToolPanels();toast('Shape added to the pad');});
$('#imageTool').addEventListener('click', () => $('#imageInput').click());
$('#imageInput').addEventListener('change', e => { const file=e.target.files[0]; if (!file) return; const reader=new FileReader(); reader.onload=()=>{addImage(reader.result);$('#welcomeCard').classList.add('hidden');}; reader.readAsDataURL(file); e.target.value=''; });
$('#colorPicker').addEventListener('input', e => { color=e.target.value; document.documentElement.style.setProperty('--chosen',color); $('.color-tool').style.setProperty('--chosen',color); if(selected?.classList.contains('text-item')){selected.style.color=color;saveCurrent(true);}else if(selected?.classList.contains('shape-item')){selected.style.setProperty('--shape-color',color);saveCurrent(true);} });
$('.welcome-close').addEventListener('click', () => $('#welcomeCard').classList.add('hidden'));
function setZoom(value){zoom=Math.max(.6,Math.min(1.4,value));stage.style.setProperty('--zoom',zoom);$('#zoomLabel').textContent=`${Math.round(zoom*100)}%`;}
$('#zoomIn').addEventListener('click',()=>setZoom(zoom+.1)); $('#zoomOut').addEventListener('click',()=>setZoom(zoom-.1));

let pendingAction = null;
function showAction({type,title,message,value='',confirmText,onConfirm}) { const modal=$('#actionModal'),card=$('.action-card'); pendingAction=onConfirm; card.classList.toggle('danger',type==='danger'); $('#actionKicker').textContent=type==='danger'?'PLEASE CONFIRM':'EDIT PAD'; $('#actionTitle').textContent=title; $('#actionMessage').textContent=message; $('#actionInput').value=value; $('#actionConfirm').textContent=confirmText; modal.classList.add('open'); if(type!=='danger')setTimeout(()=>{$('#actionInput').focus();$('#actionInput').select();},30); }
function closeAction(){ $('#actionModal').classList.remove('open'); pendingAction=null; }
$('#actionCancel').addEventListener('click',closeAction);$('.action-close').addEventListener('click',closeAction);$('#actionModal').addEventListener('click',e=>{if(e.target===$('#actionModal'))closeAction();});
$('#actionForm').addEventListener('submit',e=>{e.preventDefault();const value=$('#actionInput').value.trim();if(!$('.action-card').classList.contains('danger')&&!value)return $('#actionInput').focus();const action=pendingAction;closeAction();action?.(value);});
function renamePad(id) {
  const pad=app.pads.find(p=>p.id===id); if(!pad)return;
  showAction({type:'rename',title:'Rename this pad',message:'Give this space a name you’ll recognize.',value:pad.title,confirmText:'Rename pad',onConfirm:next=>{pad.title=next;pad.updated=Date.now();if(id===app.activeId){setBoardTitle(pad.title);saveCurrent(true);}else saveApp();renderPads();toast('Pad renamed');}});
}
$('#boardTitle').addEventListener('click',()=>renamePad(app.activeId));
function updateHistoryButtons(){const id=app.activeId;$('#undoBtn').disabled=(undoHistory.get(id)?.length||0)<2;$('#redoBtn').disabled=!(redoHistory.get(id)?.length);}
function undo(){const stack=undoHistory.get(app.activeId)||[];if(stack.length<2)return toast('Nothing else to undo');const current=stack.pop();const redo=redoHistory.get(app.activeId)||[];redo.push(current);redoHistory.set(app.activeId,redo);const previous=JSON.parse(stack.at(-1));Object.assign(activePad(),previous,{updated:Date.now()});applySnapshot(previous);saveApp();updateHistoryButtons();renderPads();}
function redo(){const redo=redoHistory.get(app.activeId)||[];if(!redo.length)return toast('Nothing to redo');const next=redo.pop();const stack=undoHistory.get(app.activeId)||[];stack.push(next);const data=JSON.parse(next);Object.assign(activePad(),data,{updated:Date.now()});applySnapshot(data);saveApp();updateHistoryButtons();renderPads();}
$('#undoBtn').addEventListener('click',undo); $('#redoBtn').addEventListener('click',redo);
$('#clearBtn').addEventListener('click',()=>showAction({type:'danger',title:'Clear this pad?',message:'All text, drawings, and images will be removed. You can undo this action.',confirmText:'Clear everything',onConfirm:()=>{itemsLayer.innerHTML='';applyDrawing('',false);$('#welcomeCard').classList.remove('hidden');saveCurrent(true);toast('Pad cleared');}}));

function openPads(){renderPads();$('#padsDrawer').classList.add('open');$('#padsBackdrop').classList.add('open');$('#padsDrawer').setAttribute('aria-hidden','false');}
function closePads(){$('#padsDrawer').classList.remove('open');$('#padsBackdrop').classList.remove('open');$('#padsDrawer').setAttribute('aria-hidden','true');}
function renderPads(){const list=$('#padsList');if(!list)return;list.innerHTML='';app.pads.forEach(pad=>{const row=document.createElement('div');row.className=`pad-row${pad.id===app.activeId?' active':''}`;const open=document.createElement('button');open.className='pad-open';const strong=document.createElement('strong');strong.textContent=pad.title;const small=document.createElement('small');small.textContent=pad.id===app.activeId?'Currently open':`${pad.items?.length||0} item${pad.items?.length===1?'':'s'}`;open.append(strong,small);open.addEventListener('click',()=>loadPad(pad.id));const rename=document.createElement('button');rename.className='pad-action';rename.title='Rename pad';rename.setAttribute('aria-label',`Rename ${pad.title}`);rename.textContent='✎';rename.addEventListener('click',()=>renamePad(pad.id));const del=document.createElement('button');del.className='pad-action pad-delete';del.title='Delete pad';del.setAttribute('aria-label',`Delete ${pad.title}`);del.textContent='×';del.addEventListener('click',()=>deletePad(pad.id));row.append(open,rename,del);list.appendChild(row);});}
function deletePad(id){const pad=app.pads.find(p=>p.id===id);if(!pad)return;showAction({type:'danger',title:`Delete “${pad.title}”?`,message:'This pad and everything on it will be permanently removed.',confirmText:'Delete pad',onConfirm:()=>{app.pads=app.pads.filter(p=>p.id!==id);undoHistory.delete(id);redoHistory.delete(id);if(!app.pads.length)app.pads.push(blankPad());if(app.activeId===id){app.activeId=app.pads[0].id;loadPad(app.activeId,false);}saveApp();renderPads();toast('Pad deleted');}});}
$('#padsButton').addEventListener('click',openPads);$('#closePads').addEventListener('click',closePads);$('#padsBackdrop').addEventListener('click',closePads);
$('#newPadBtn').addEventListener('click',()=>{saveCurrent(false);const count=app.pads.length+1;const pad=blankPad(`New pad ${count}`);app.pads.unshift(pad);app.activeId=pad.id;saveApp();loadPad(pad.id,false);renderPads();toast('New pad created');});

document.addEventListener('keydown',e=>{
  if((e.key==='Delete'||e.key==='Backspace')&&selected&&selected.contentEditable!=='true'){selected.remove();selected=null;saveCurrent(true);}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo();}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();redo();}
  if(e.key==='Escape')closePads();
});
document.addEventListener('paste',e=>{if(document.activeElement?.contentEditable==='true'||document.activeElement?.tagName==='INPUT')return;const image=[...e.clipboardData.items].find(item=>item.type.startsWith('image/'));if(image){e.preventDefault();const reader=new FileReader();reader.onload=()=>{addImage(reader.result);$('#welcomeCard').classList.add('hidden');toast('Image pasted onto the pad');};reader.readAsDataURL(image.getAsFile());return;}const text=e.clipboardData.getData('text/plain').trim();if(text){e.preventDefault();const safe=text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');addText(980,620,safe,color,false);$('#welcomeCard').classList.add('hidden');saveCurrent(true);toast('Text pasted onto the pad');}});

const shareModal=$('#shareModal');$('#shareBtn').addEventListener('click',()=>{$('#shareLink').value=location.href;shareModal.classList.add('open');});$('.modal-close').addEventListener('click',()=>shareModal.classList.remove('open'));shareModal.addEventListener('click',e=>{if(e.target===shareModal)shareModal.classList.remove('open');});$('#copyLink').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(location.href);toast('Link copied to clipboard');}catch{$('#shareLink').select();document.execCommand('copy');toast('Link copied');}});$('#nativeShare').addEventListener('click',async()=>{if(navigator.share)await navigator.share({title:document.title,text:'Come brainstorm with me on Mumble',url:location.href});else $('#copyLink').click();});
function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),1800);}

sizeCanvas();loadPad(app.activeId,false);renderPads();
window.addEventListener('beforeunload',()=>saveCurrent(false));
window.addEventListener('resize',()=>{clearTimeout(window.resizeTimer);window.resizeTimer=setTimeout(sizeCanvas,150);});
