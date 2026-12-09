import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutDashboard, Inbox, Workflow as WfIcon, CheckSquare, ListChecks, Plus, Play, Trash2, ChevronUp, ChevronDown, Sparkles, Zap, GitBranch, UserCheck, Bell, Check, X, Clock, Send, Settings, LogOut, Copy, Save } from 'lucide-react';
import { Shell, Modal, useToast, fmtNum } from './ui/Shell';
import { BarChart, Donut } from './ui/charts';
import { CATEGORIES, train, predict, detectPriority, LEXICON, SEED_EXAMPLES, type Category, type Example, type Model } from './classifier';
import { describe, fill, TRIGGERS, SYSTEMS, TEAMS, type DB, type Org, type Run, type Step, type Workflow, type Ticket, type Item } from './data';
import { api, loadDb, type Membership } from './remote';
import { friendlyError } from './lib/supabase';

type Page = 'resumen' | 'bandeja' | 'flujos' | 'pendientes' | 'ejecuciones' | 'ajustes';
const NAV = [
  { key: 'resumen' as const, label: 'Resumen', icon: <LayoutDashboard size={17} /> },
  { key: 'bandeja' as const, label: 'Bandeja inteligente', icon: <Inbox size={17} /> },
  { key: 'flujos' as const, label: 'Flujos', icon: <WfIcon size={17} /> },
  { key: 'pendientes' as const, label: 'Pendientes', icon: <CheckSquare size={17} /> },
  { key: 'ejecuciones' as const, label: 'Ejecuciones', icon: <ListChecks size={17} /> },
  { key: 'ajustes' as const, label: 'Empresa y equipo', icon: <Settings size={17} /> },
];
const TITLES: Record<Page, string> = { resumen: 'Resumen', bandeja: 'Bandeja inteligente', flujos: 'Flujos', pendientes: 'Pendientes', ejecuciones: 'Ejecuciones', ajustes: 'Empresa y equipo' };
const CAT_COLORS: Record<Category, string> = { TI: 'var(--c-cobalt)', RRHH: 'var(--c-green)', Finanzas: 'var(--c-amber)', Compras: 'var(--c-ink)', Legal: 'var(--c-sky)' };
const STEP_ICON = { accion: <Zap size={15} />, condicion: <GitBranch size={15} />, aprobacion: <UserCheck size={15} />, notificar: <Bell size={15} /> };
const STEP_NAME = { accion: 'Tarea', condicion: 'Condición', aprobacion: 'Aprobación', notificar: 'Notificación' };
const ROLE_LABEL: Record<Org['role'], string> = { admin: 'Administrador', miembro: 'Miembro' };
const sid = () => Math.random().toString(36).slice(2, 9);
const timeAgo = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`; };
const statusBadge = (s: Run['status']) => <span className={`badge ${s === 'completado' ? 'b-ok' : s === 'esperando' ? 'b-warn' : s === 'ejecutando' ? 'b-info' : 'b-bad'}`}>{s}</span>;
type RunFn = (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;

export default function App({ membership, orgs, userEmail, onSwitchOrg, onOrgsChanged, onSignOut }: {
  membership: Membership; orgs: Membership[]; userEmail: string;
  onSwitchOrg: (id: string) => void; onOrgsChanged: () => Promise<void>; onSignOut: () => void;
}) {
  const [db, setDb] = useState<DB | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [page, setPage] = useState<Page>('resumen');
  const [toast, notify] = useToast();
  const [busy, setBusy] = useState(false);
  const [testWf, setTestWf] = useState<Workflow | null>(null);
  const orgId = membership.orgId, role = membership.role, admin = role === 'admin';

  const reload = useCallback(async () => {
    try { setLoadErr(''); setDb(await loadDb(orgId, role)); } catch (e) { setLoadErr(friendlyError(e)); }
  }, [orgId, role]);
  useEffect(() => { void reload(); }, [reload]);
  // Las solicitudes del formulario público y el trabajo de tus compañeros llegan solos: recarga cada 20 s y al volver a la pestaña.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, 20000);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [reload]);

  const examples = db?.examples;
  const model = useMemo(() => train([...SEED_EXAMPLES, ...LEXICON, ...(examples ?? [])]), [examples]);

  // Ejecuta una acción en el servidor, recarga y avisa.
  const run: RunFn = async (fn, ok) => {
    if (busy) return false;
    setBusy(true);
    try { await fn(); await reload(); notify(ok); return true; }
    catch (e) { notify(friendlyError(e)); return false; }
    finally { setBusy(false); }
  };

  // Clasifica las solicitudes que entraron sin área (formulario público) y arranca el flujo de solicitudes.
  const classifying = useRef(new Set<string>());
  useEffect(() => {
    const pending = (db?.tickets ?? []).filter(t => t.label === null && !classifying.current.has(t.id));
    if (!pending.length) return;
    pending.forEach(t => classifying.current.add(t.id));
    void (async () => {
      for (const t of pending) {
        const p = predict(model, t.text);
        try { await api.classifyTicket(orgId, t.id, p.label, p.confidence, detectPriority(t.text)); } catch { classifying.current.delete(t.id); }
      }
      await reload();
    })();
  }, [db?.tickets, model, orgId, reload]);

  const foot = (
    <>
      {orgs.length > 1 ? (
        <div className="field" style={{ marginBottom: 8 }}><label className="label" htmlFor="org-sw">Empresa</label>
          <select id="org-sw" className="select" value={orgId} onChange={e => onSwitchOrg(e.target.value)}>{orgs.map(o => <option key={o.orgId} value={o.orgId}>{o.orgName}</option>)}</select></div>
      ) : <div style={{ fontWeight: 500, color: 'var(--text)' }}>{membership.orgName}</div>}
      <div className="who" title={userEmail}>{userEmail} · {ROLE_LABEL[role]}</div>
      <button className="btn btn-sm" style={{ marginTop: 8, width: '100%' }} onClick={onSignOut}><LogOut size={14} />Cerrar sesión</button>
    </>
  );

  const pendingCount = (db?.items ?? []).filter(i => i.status === 'pendiente').length;
  const nav = NAV.map(n => (n.key === 'pendientes' && pendingCount ? { ...n, label: `Pendientes (${pendingCount})` } : n));

  if (!db) {
    return (
      <Shell name="FlowMind" mark="FM" nav={nav} active={page} onNav={setPage} title={TITLES[page]} foot={foot}>
        {loadErr ? <div className="card" role="alert"><p style={{ marginTop: 0 }}>{loadErr}</p><button className="btn" onClick={() => void reload()}>Reintentar</button></div>
          : <div className="card empty" role="status">Cargando datos…</div>}
        {toast}
      </Shell>
    );
  }

  const empty = db.workflows.length === 0 && db.tickets.length === 0 && db.runs.length === 0 && page !== 'ajustes' && page !== 'flujos';

  return (
    <Shell name="FlowMind" mark="FM" nav={nav} active={page} onNav={setPage} title={TITLES[page]} foot={foot}>
      {empty ? (
        <div className="card" style={{ maxWidth: 620 }}>
          <h2 style={{ marginTop: 0 }}>Empieza con tu primer flujo</h2>
          <p className="muted">Todavía no hay flujos ni solicitudes en {db.org.name}. Puedes crear un flujo desde cero o cargar cuatro flujos de ejemplo (alta de empleado, solicitudes internas, reembolsos y conciliación bancaria) y adaptarlos.</p>
          <div className="row">
            {admin && <button className="btn btn-primary" disabled={busy} onClick={() => void run(() => api.loadSampleData(orgId), 'Flujos de ejemplo cargados')}><Sparkles size={15} />Cargar flujos de ejemplo</button>}
            <button className="btn" onClick={() => setPage('flujos')}><Plus size={15} />Crear un flujo</button>
          </div>
          {!admin && <p className="muted" style={{ fontSize: 13 }}>Solo un administrador puede crear o cargar flujos.</p>}
        </div>
      ) : <>
        {page === 'resumen' && <Dashboard db={db} go={setPage} />}
        {page === 'bandeja' && <InboxPage db={db} model={model} busy={busy}
          onCreate={(text, from) => { const p = predict(model, text); const prio = detectPriority(text); return run(() => api.createTicket(orgId, text, from, p.label, p.confidence, prio), `Clasificada como ${p.label} (${Math.round(p.confidence * 100)} %)`); }}
          onCorrect={(t, label) => void run(() => api.correctTicket(orgId, t.id, label), 'Gracias: el modelo aprendió de esta corrección')}
          onStatus={(t, s) => void run(() => api.setTicketStatus(orgId, t.id, s), s === 'resuelto' ? 'Solicitud resuelta' : 'Solicitud reabierta')} />}
        {page === 'flujos' && <Flows db={db} admin={admin} busy={busy} run={run} onTest={setTestWf} />}
        {page === 'pendientes' && <Pending db={db} userEmail={userEmail} admin={admin} busy={busy}
          onResolve={(it, ok, note) => void run(() => api.resolveItem(orgId, it.id, ok, note), it.kind === 'tarea' ? 'Tarea hecha: el flujo continúa' : ok ? 'Aprobado: el flujo continúa' : 'Rechazado: el flujo se detuvo')} />}
        {page === 'ejecuciones' && <Runs db={db} busy={busy} onStop={id => void run(() => api.stopRun(orgId, id), 'Ejecución detenida')} />}
      </>}
      {page === 'ajustes' && <SettingsPage db={db} userEmail={userEmail} busy={busy} run={run} onOrgsChanged={onOrgsChanged} />}
      {testWf && <TestModal wf={testWf} busy={busy} onClose={() => setTestWf(null)} onRun={async input => {
        if (await run(() => api.startRun(orgId, testWf.id, input), 'Ejecución iniciada')) { setTestWf(null); setPage('ejecuciones'); }
      }} />}
      {toast}
    </Shell>
  );
}

function Dashboard({ db, go }: { db: DB; go: (p: Page) => void }) {
  const done = db.runs.filter(r => r.status === 'completado');
  const minutes = done.reduce((a, r) => a + r.manualMinutes, 0);
  const labeled = db.tickets.filter(t => t.label);
  const auto = labeled.filter(t => !t.corrected).length;
  const dayKey = (d: Date) => d.toDateString();
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 864e5));
  const counts = days.map(d => db.runs.filter(r => dayKey(new Date(r.startedAt)) === dayKey(d)).length);
  const byCat = CATEGORIES.map(c => ({ label: c, value: db.tickets.filter(t => t.label === c).length, color: CAT_COLORS[c] })).filter(x => x.value);
  const pending = db.items.filter(i => i.status === 'pendiente').length;
  return (
    <>
      <div className="grid g-4">
        <div className="card"><div className="kpi-label">Ejecuciones hoy</div><div className="kpi-value">{counts[13]}</div><div className="kpi-delta muted">{db.workflows.filter(w => w.active).length} flujos activos</div></div>
        <div className="card"><div className="kpi-label">Horas manuales ahorradas</div><div className="kpi-value">{fmtNum(minutes / 60, 1)} h</div><div className="kpi-delta muted">en {done.length} ejecuciones completadas</div></div>
        <div className="card"><div className="kpi-label">Solicitudes clasificadas sin corrección</div><div className="kpi-value">{labeled.length ? Math.round((auto / labeled.length) * 100) : 0} %</div><div className="kpi-delta muted">{db.tickets.length} solicitudes recibidas</div></div>
        <div className="card"><div className="kpi-label">Pendientes</div><div className="kpi-value" style={{ color: pending ? 'var(--warning)' : undefined }}>{pending}</div><button className="btn btn-ghost btn-sm" style={{ padding: 0, marginTop: 2 }} onClick={() => go('pendientes')}>Revisar</button></div>
      </div>
      <div className="grid g-21">
        <div className="card"><div className="card-h"><h2>Ejecuciones por día</h2></div><BarChart label="Ejecuciones de flujos en los últimos 14 días" data={days.map((d, i) => ({ label: d.toLocaleDateString('es-DO', { day: '2-digit', month: 'short' }), value: counts[i] }))} /></div>
        <div className="card"><div className="card-h"><h2>Solicitudes por área</h2></div>{byCat.length ? <Donut label="Solicitudes por área" data={byCat} size={140} /> : <div className="empty">Sin solicitudes.</div>}</div>
      </div>
      <div className="card">
        <div className="card-h"><h2>Actividad reciente</h2><button className="btn btn-ghost btn-sm" onClick={() => go('ejecuciones')}>Ver todo</button></div>
        <div className="table-wrap" tabIndex={0}><table><thead><tr><th>Flujo</th><th>Inicio</th><th>Pasos</th><th>Estado</th></tr></thead><tbody>
          {db.runs.slice(0, 6).map(r => <tr key={r.id}><td>{r.workflowName}</td><td>{timeAgo(r.startedAt)}</td><td>{r.log.filter(l => l.status !== 'esperando').length} / {r.steps.length}</td><td>{statusBadge(r.status)}</td></tr>)}
          {db.runs.length === 0 && <tr><td colSpan={4} className="empty">Aún no hay ejecuciones.</td></tr>}
        </tbody></table></div>
      </div>
    </>
  );
}

function crossValidate(examples: Example[]) {
  // Validación cruzada de 5 particiones: estimación honesta de la precisión.
  let hits = 0;
  for (let k = 0; k < 5; k++) {
    const test = examples.filter((_, i) => i % 5 === k), m = train([...examples.filter((_, i) => i % 5 !== k), ...LEXICON]);
    hits += test.filter(e => predict(m, e.text).label === e.label).length;
  }
  return examples.length ? hits / examples.length : 0;
}

function InboxPage({ db, model, busy, onCreate, onCorrect, onStatus }: { db: DB; model: Model; busy: boolean; onCreate: (t: string, from: string) => Promise<boolean>; onCorrect: (t: Ticket, l: Category) => void; onStatus: (t: Ticket, s: Ticket['status']) => void }) {
  const [text, setText] = useState(''); const [from, setFrom] = useState('');
  const live = text.trim().length > 3 ? predict(model, text) : null;
  const all = useMemo(() => [...SEED_EXAMPLES, ...db.examples], [db.examples]);
  const acc = useMemo(() => crossValidate(all), [all]);
  const [filter, setFilter] = useState<Category | ''>('');
  const rows = db.tickets.filter(t => !filter || t.label === filter);
  const link = `${location.origin}/s/${db.org.slug}`;
  return (
    <>
      <div className="grid g-21">
        <div className="card">
          <div className="card-h"><h2>Registrar una solicitud</h2><span className="badge b-info"><Sparkles size={12} />Precisión estimada {Math.round(acc * 100)} %</span></div>
          <label className="label" htmlFor="try">Texto de la solicitud</label>
          <textarea id="try" className="textarea" placeholder="Ej. Necesito que me den acceso a la carpeta de contratos, es urgente" value={text} onChange={e => setText(e.target.value)} />
          <div className="field" style={{ marginTop: 10 }}><label className="label" htmlFor="from">Quién la pide</label><input id="from" className="input" placeholder="Nombre de la persona" value={from} onChange={e => setFrom(e.target.value)} /></div>
          {live && (
            <div style={{ marginTop: 14 }}>
              <div className="row" style={{ marginBottom: 10 }}><strong>{TEAMS[live.label]}</strong><span className="badge">{live.label}</span><span className={`badge ${detectPriority(text) === 'alta' ? 'b-bad' : detectPriority(text) === 'media' ? 'b-warn' : ''}`}>prioridad {detectPriority(text)}</span>{live.evidence.length > 0 && <span className="muted" style={{ fontSize: 12.5 }}>por: {live.evidence.join(', ')}</span>}</div>
              {live.scores.map(s => <div key={s.label} style={{ marginBottom: 6 }}><div className="row" style={{ justifyContent: 'space-between', fontSize: 12.5 }}><span>{s.label}</span><span className="mono">{Math.round(s.p * 100)} %</span></div><div className="bar"><span style={{ width: `${s.p * 100}%`, background: CAT_COLORS[s.label] }} /></div></div>)}
              <button className="btn btn-primary" style={{ marginTop: 10 }} disabled={busy || from.trim().length < 2} onClick={async () => { if (await onCreate(text.trim(), from.trim())) { setText(''); setFrom(''); } }}><Send size={15} />Enviar a la bandeja</button>
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-h"><h2>Cómo funciona</h2></div>
          <p style={{ margin: '0 0 10px' }}>Un modelo Naive Bayes, entrenado con {all.length} solicitudes de ejemplo y las correcciones de tu equipo, decide a qué área va cada mensaje y detecta si es urgente.</p>
          <p style={{ margin: '0 0 10px' }} className="muted">Si se equivoca, corrígelo en la tabla: la corrección se guarda y el modelo mejora para todo el equipo.</p>
          <p style={{ margin: 0, fontSize: 13 }}>Tus empleados pueden enviar solicitudes sin cuenta desde <a href={link} target="_blank" rel="noreferrer">tu formulario público</a>{db.org.intakeOpen ? '' : ' (ahora está cerrado)'}.</p>
        </div>
      </div>
      <div className="card">
        <div className="card-h"><h2>Solicitudes</h2><select className="select" style={{ width: 'auto' }} value={filter} onChange={e => setFilter(e.target.value as Category | '')} aria-label="Filtrar por área"><option value="">Todas las áreas</option>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></div>
        <div className="table-wrap" tabIndex={0}><table>
          <thead><tr><th>Solicitud</th><th>Canal</th><th>Área (IA)</th><th>Confianza</th><th>Prioridad</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
          <tbody>{rows.map(t => (
            <tr key={t.id}>
              <td style={{ minWidth: 240 }}><div>{t.text}</div><div className="muted" style={{ fontSize: 12.5 }}>{t.from}{t.contact ? ` (${t.contact})` : ''} · {timeAgo(t.at)}{t.label ? ` · asignada a ${TEAMS[t.label]}` : ''}</div></td>
              <td>{t.channel}</td>
              <td>{t.label ? <select className="select" style={{ width: 'auto', minHeight: 32, padding: '4px 8px' }} value={t.label} disabled={busy} onChange={e => onCorrect(t, e.target.value as Category)} aria-label="Corregir área">{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select> : <span className="muted">clasificando…</span>}{t.corrected && <div className="muted" style={{ fontSize: 11.5 }}>corregida</div>}</td>
              <td className="mono">{t.label ? `${Math.round(t.confidence * 100)} %` : '—'}</td>
              <td>{t.priority && <span className={`badge ${t.priority === 'alta' ? 'b-bad' : t.priority === 'media' ? 'b-warn' : ''}`}>{t.priority}</span>}</td>
              <td><span className={`badge ${t.status === 'resuelto' ? 'b-ok' : 'b-info'}`}>{t.status}</span></td>
              <td>{t.status === 'abierto' ? <button className="btn btn-sm" disabled={busy} onClick={() => onStatus(t, 'resuelto')}>Resolver</button> : <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onStatus(t, 'abierto')}>Reabrir</button>}</td>
            </tr>
          ))}{rows.length === 0 && <tr><td colSpan={7} className="empty">Sin solicitudes.</td></tr>}</tbody>
        </table></div>
      </div>
    </>
  );
}

type Draft = Omit<Workflow, 'id'> & { id?: string };
const NEW_FLOW: Draft = { name: 'Nuevo flujo', description: 'Describe qué automatiza este flujo.', trigger: 'reembolso', active: false, manualMinutes: 30, steps: [] };

function Flows({ db, admin, busy, run, onTest }: { db: DB; admin: boolean; busy: boolean; run: RunFn; onTest: (w: Workflow) => void }) {
  const [sel, setSel] = useState<string | 'nuevo' | undefined>(db.workflows[0]?.id ?? (admin ? 'nuevo' : undefined));
  const saved = db.workflows.find(w => w.id === sel);
  const [draft, setDraft] = useState<Draft | null>(saved ?? (sel === 'nuevo' ? NEW_FLOW : null));
  // Al cambiar de flujo (o tras guardar) el borrador se reinicia con lo que hay en el servidor.
  useEffect(() => { setDraft(sel === 'nuevo' ? { ...NEW_FLOW } : db.workflows.find(w => w.id === sel) ?? null); }, [sel, db.workflows]);
  const dirty = !!draft && (sel === 'nuevo' || JSON.stringify(draft) !== JSON.stringify(saved));
  const edit = (patch: Partial<Draft>) => setDraft(d => (d ? { ...d, ...patch } : d));

  if (!draft) return <div className="card empty">{admin ? <button className="btn btn-primary" onClick={() => setSel('nuevo')}><Plus size={15} />Crear tu primer flujo</button> : 'Aún no hay flujos. Pide a un administrador que cree uno.'}</div>;
  const fields = TRIGGERS[draft.trigger].fields;
  const setStep = (i: number, s: Step) => edit({ steps: draft.steps.map((x, j) => (j === i ? s : x)) });
  const move = (i: number, dir: -1 | 1) => { const s = [...draft.steps]; [s[i], s[i + dir]] = [s[i + dir], s[i]]; edit({ steps: s }); };
  const add = (type: Step['type']) => {
    const id = sid();
    const s: Step = type === 'accion' ? { id, type, system: SYSTEMS[0], action: 'Describe la tarea', seconds: 1 } : type === 'condicion' ? { id, type, field: fields[0]?.key ?? 'monto', op: '>', value: '0' } : type === 'aprobacion' ? { id, type, approver: 'Dirección general', slaHours: 8 } : { id, type, channel: 'Correo', to: 'equipo@empresa.do', message: 'Mensaje' };
    edit({ steps: [...draft.steps, s] });
  };
  const save = async () => {
    if (draft.name.trim().length < 2) return;
    let newId = '';
    if (await run(async () => { newId = await api.saveWorkflow(db.org.id, draft); }, 'Flujo guardado') && sel === 'nuevo') setSel(newId);
  };

  return (
    <div className="grid flows-grid" style={{ gridTemplateColumns: 'minmax(0, 300px) minmax(0, 1fr)' }}>
      <div className="card" style={{ padding: 8, alignSelf: 'start' }}>
        {db.workflows.map(w => (
          <button key={w.id} className="nav-btn" aria-current={w.id === sel ? 'page' : undefined} onClick={() => setSel(w.id)} style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontWeight: 500 }}>{w.name}</span>
            <span className="muted" style={{ fontSize: 12 }}>{w.steps.length} pasos · {w.active ? 'activo' : 'pausado'}</span>
          </button>
        ))}
        {admin && <button className="nav-btn" aria-current={sel === 'nuevo' ? 'page' : undefined} onClick={() => setSel('nuevo')}><Plus size={15} />Nuevo flujo</button>}
      </div>
      <div className="card">
        <fieldset disabled={!admin} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className="row" style={{ marginBottom: 14 }}>
            <input className="input" style={{ flex: '1 1 240px', fontWeight: 600, fontSize: 16 }} value={draft.name} onChange={e => edit({ name: e.target.value })} aria-label="Nombre del flujo" />
            <label className="row" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={draft.active} onChange={e => edit({ active: e.target.checked })} />Activo</label>
          </div>
          <textarea className="textarea" style={{ minHeight: 56 }} value={draft.description} onChange={e => edit({ description: e.target.value })} aria-label="Descripción" />
          <div className="grid g-2" style={{ marginTop: 12 }}>
            <div className="field"><label className="label" htmlFor="trg">Disparador</label><select id="trg" className="select" value={draft.trigger} onChange={e => edit({ trigger: e.target.value as Workflow['trigger'] })}>{Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            <div className="field"><label className="label" htmlFor="mm">Minutos que tomaba a mano</label><input id="mm" type="number" min="0" className="input" value={draft.manualMinutes} onChange={e => edit({ manualMinutes: Math.max(0, +e.target.value) })} /></div>
          </div>
          {fields.length > 0 && <p className="muted" style={{ fontSize: 12.5, margin: '10px 0 0' }}>Variables disponibles: {fields.map(f => <code key={f.key} className="mono" style={{ marginRight: 6 }}>{`{${f.key}}`}</code>)}</p>}

          <ol style={{ listStyle: 'none', padding: 0, margin: '18px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <li className="row" style={{ padding: '10px 12px', background: 'var(--accent-soft)', borderRadius: 8, color: 'var(--accent)', fontWeight: 500 }}><Play size={15} />Cuando: {TRIGGERS[draft.trigger].label}</li>
            {draft.steps.map((s, i) => (
              <li key={s.id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, marginLeft: 14 }}>
                <div className="row" style={{ marginBottom: 8 }}>
                  <span className="badge">{STEP_ICON[s.type]}{i + 1}. {STEP_NAME[s.type]}</span>
                  <span className="spacer" />
                  <button className="btn btn-ghost btn-sm" aria-label="Subir paso" disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={15} /></button>
                  <button className="btn btn-ghost btn-sm" aria-label="Bajar paso" disabled={i === draft.steps.length - 1} onClick={() => move(i, 1)}><ChevronDown size={15} /></button>
                  <button className="btn btn-ghost btn-sm" aria-label="Quitar paso" onClick={() => edit({ steps: draft.steps.filter(x => x.id !== s.id) })}><Trash2 size={15} /></button>
                </div>
                <StepEditor step={s} fields={fields.map(f => f.key)} onChange={x => setStep(i, x)} />
              </li>
            ))}
          </ol>
          {admin && <div className="row" style={{ marginTop: 12, marginLeft: 14 }}>
            <span className="muted" style={{ fontSize: 12.5 }}>Agregar:</span>
            {(['accion', 'condicion', 'aprobacion', 'notificar'] as const).map(t => <button key={t} className="btn btn-sm" onClick={() => add(t)}>{STEP_ICON[t]}{STEP_NAME[t]}</button>)}
          </div>}
        </fieldset>
        <p className="muted" style={{ fontSize: 12.5, margin: '14px 0 0' }}>Las tareas y aprobaciones aparecen en Pendientes para quien corresponda; el flujo espera hasta que se resuelvan. Las notificaciones se registran en la bitácora (el envío real por correo o WhatsApp se conecta aparte).</p>
        <div className="row" style={{ marginTop: 14 }}>
          {admin && <button className="btn btn-primary" disabled={busy || !dirty || draft.name.trim().length < 2} onClick={() => void save()}><Save size={15} />{dirty ? 'Guardar cambios' : 'Guardado'}</button>}
          {saved && <button className="btn" disabled={busy || dirty || !saved.steps.length} title={dirty ? 'Guarda antes de probar' : undefined} onClick={() => onTest(saved)}><Play size={15} />Probar</button>}
          <span className="spacer" />
          {admin && saved && <button className="btn btn-ghost btn-danger" disabled={busy} onClick={async () => { if (confirm(`¿Eliminar el flujo “${saved.name}”? Las ejecuciones pasadas se conservan.`) && await run(() => api.deleteWorkflow(db.org.id, saved.id), 'Flujo eliminado')) setSel(db.workflows.find(w => w.id !== saved.id)?.id); }}><Trash2 size={15} />Eliminar</button>}
        </div>
        {!admin && <p className="muted" style={{ fontSize: 13 }}>Solo un administrador puede editar flujos. Puedes probarlos.</p>}
      </div>
    </div>
  );
}

function StepEditor({ step, fields, onChange }: { step: Step; fields: string[]; onChange: (s: Step) => void }) {
  const id = step.id;
  if (step.type === 'accion') return <div className="grid g-2"><div className="field"><label className="label" htmlFor={`${id}-s`}>Responsable</label><select id={`${id}-s`} className="select" value={step.system} onChange={e => onChange({ ...step, system: e.target.value })}>{[...new Set([step.system, ...SYSTEMS])].map(s => <option key={s}>{s}</option>)}</select></div><div className="field"><label className="label" htmlFor={`${id}-a`}>Tarea</label><input id={`${id}-a`} className="input" value={step.action} onChange={e => onChange({ ...step, action: e.target.value })} /></div></div>;
  if (step.type === 'condicion') return <div className="grid g-3"><div className="field"><label className="label" htmlFor={`${id}-f`}>Campo</label><select id={`${id}-f`} className="select" value={step.field} onChange={e => onChange({ ...step, field: e.target.value })}>{[...new Set([step.field, ...fields])].map(f => <option key={f}>{f}</option>)}</select></div><div className="field"><label className="label" htmlFor={`${id}-o`}>Operador</label><select id={`${id}-o`} className="select" value={step.op} onChange={e => onChange({ ...step, op: e.target.value as typeof step.op })}><option value=">">mayor que</option><option value="<">menor que</option><option value="=">igual a</option><option value="contiene">contiene</option></select></div><div className="field"><label className="label" htmlFor={`${id}-v`}>Valor</label><input id={`${id}-v`} className="input" value={step.value} onChange={e => onChange({ ...step, value: e.target.value })} /></div><p className="muted" style={{ gridColumn: '1 / -1', margin: 0, fontSize: 12.5 }}>Si no se cumple, el flujo termina aquí.</p></div>;
  if (step.type === 'aprobacion') return <div className="grid g-2"><div className="field"><label className="label" htmlFor={`${id}-ap`}>Quién aprueba (área o correo)</label><input id={`${id}-ap`} className="input" value={step.approver} onChange={e => onChange({ ...step, approver: e.target.value })} /></div><div className="field"><label className="label" htmlFor={`${id}-sla`}>Plazo (horas)</label><input id={`${id}-sla`} type="number" min="1" className="input" value={step.slaHours} onChange={e => onChange({ ...step, slaHours: Math.max(1, +e.target.value) })} /></div></div>;
  return <div className="grid g-3"><div className="field"><label className="label" htmlFor={`${id}-c`}>Canal</label><select id={`${id}-c`} className="select" value={step.channel} onChange={e => onChange({ ...step, channel: e.target.value as typeof step.channel })}>{['Correo', 'WhatsApp', 'Slack', 'Teams'].map(c => <option key={c}>{c}</option>)}</select></div><div className="field"><label className="label" htmlFor={`${id}-t`}>Para</label><input id={`${id}-t`} className="input" value={step.to} onChange={e => onChange({ ...step, to: e.target.value })} /></div><div className="field"><label className="label" htmlFor={`${id}-m`}>Mensaje</label><input id={`${id}-m`} className="input" value={step.message} onChange={e => onChange({ ...step, message: e.target.value })} /></div></div>;
}

function TestModal({ wf, busy, onClose, onRun }: { wf: Workflow; busy: boolean; onClose: () => void; onRun: (input: Record<string, string>) => void }) {
  const fields = TRIGGERS[wf.trigger].fields;
  const [input, setInput] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.key, f.placeholder])));
  return (
    <Modal title={`Iniciar · ${wf.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy} onClick={() => onRun(input)}><Play size={15} />Iniciar</button></>}>
      <p className="muted" style={{ margin: 0 }}>Disparador: {TRIGGERS[wf.trigger].label}. Escribe los datos de esta ejecución.</p>
      {fields.map(f => <div key={f.key} className="field"><label className="label" htmlFor={`in-${f.key}`}>{f.label}</label><input id={`in-${f.key}`} className="input" value={input[f.key] ?? ''} onChange={e => setInput(x => ({ ...x, [f.key]: e.target.value }))} /></div>)}
      {fields.length === 0 && <p style={{ margin: 0 }}>Este flujo no necesita datos de entrada.</p>}
      <div style={{ fontSize: 12.5 }} className="muted">Vista previa: {wf.steps.slice(0, 3).map(s => fill(describe(s, input), input)).join(' → ')}{wf.steps.length > 3 ? ' → …' : ''}</div>
    </Modal>
  );
}

function Pending({ db, userEmail, admin, busy, onResolve }: { db: DB; userEmail: string; admin: boolean; busy: boolean; onResolve: (it: Item, ok: boolean, note?: string) => void }) {
  const [, tick] = useState(0);
  const [notes, setNotes] = useState<Record<string, string>>({});
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(t); }, []);
  const pending = db.items.filter(i => i.status === 'pendiente');
  const past = db.items.filter(i => i.status !== 'pendiente').slice(0, 50);
  const left = (iso: string) => { const m = Math.round((new Date(iso).getTime() - Date.now()) / 60000); return m < 0 ? { text: `vencida hace ${Math.max(1, Math.round(-m / 60))} h`, late: true } : { text: m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`, late: false }; };
  const canDecide = (it: Item) => it.kind === 'tarea' || admin || !it.assignee.includes('@') || it.assignee.toLowerCase() === userEmail.toLowerCase();
  return (
    <>
      <div className="card">
        <div className="card-h"><h2>Por resolver</h2><span className="muted" style={{ fontSize: 12.5 }}>El flujo sigue en cuanto alguien lo resuelve.</span></div>
        {pending.length === 0 ? <div className="empty">No hay pendientes. Inicia el flujo de reembolsos con un monto mayor a RD$15,000 para ver una aprobación.</div> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pending.map(it => { const l = it.dueAt ? left(it.dueAt) : null; const ok = canDecide(it); return (
              <div key={it.id} className="row" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 14 }}>
                <div style={{ flex: '1 1 260px' }}>
                  <div className="row" style={{ gap: 6 }}><span className={`badge ${it.kind === 'aprobacion' ? 'b-warn' : 'b-info'}`}>{it.kind === 'aprobacion' ? 'Aprobación' : 'Tarea'}</span><span style={{ fontWeight: 500 }}>{it.title}</span></div>
                  <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{it.detail}</div>
                  <div style={{ fontSize: 12.5, marginTop: 4 }}><UserCheck size={13} style={{ verticalAlign: -2, marginRight: 4 }} />{it.assignee}{l && <> · <Clock size={13} style={{ verticalAlign: -2, margin: '0 4px' }} /><span style={{ color: l.late ? 'var(--danger)' : undefined }}>{l.text}</span></>} · {timeAgo(it.createdAt)}</div>
                  {it.kind === 'aprobacion' && ok && <input className="input" style={{ marginTop: 8 }} placeholder="Nota (opcional)" aria-label={`Nota para ${it.title}`} value={notes[it.id] ?? ''} onChange={e => setNotes(n => ({ ...n, [it.id]: e.target.value }))} />}
                  {!ok && <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>Solo {it.assignee} o un administrador puede decidir.</div>}
                </div>
                {it.kind === 'tarea'
                  ? <button className="btn btn-primary" disabled={busy} onClick={() => onResolve(it, true)}><Check size={15} />Marcar hecha</button>
                  : ok && <><button className="btn" disabled={busy} onClick={() => onResolve(it, false, notes[it.id])}><X size={15} />Rechazar</button><button className="btn btn-primary" disabled={busy} onClick={() => onResolve(it, true, notes[it.id])}><Check size={15} />Aprobar</button></>}
              </div>
            ); })}
          </div>
        )}
      </div>
      {past.length > 0 && <div className="card"><div className="card-h"><h2>Historial</h2></div><div className="table-wrap" tabIndex={0}><table><thead><tr><th>Pendiente</th><th>Responsable</th><th>Creado</th><th>Resultado</th></tr></thead><tbody>{past.map(it => <tr key={it.id}><td>{it.title}<div className="muted" style={{ fontSize: 12.5 }}>{it.detail}{it.note ? ` · “${it.note}”` : ''}</div></td><td>{it.assignee}</td><td>{timeAgo(it.createdAt)}</td><td><span className={`badge ${it.status === 'aprobada' || it.status === 'hecha' ? 'b-ok' : 'b-bad'}`}>{it.status}</span></td></tr>)}</tbody></table></div></div>}
    </>
  );
}

function Runs({ db, busy, onStop }: { db: DB; busy: boolean; onStop: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(db.runs[0]?.id ?? null);
  return (
    <div className="card" style={{ padding: 0 }}>
      {db.runs.length === 0 && <div className="empty">Aún no hay ejecuciones.</div>}
      {db.runs.map(r => {
        const total = r.steps.length;
        const doneSteps = Math.min(r.log.filter(l => l.status !== 'esperando').length, total);
        const dur = r.finishedAt ? Math.max(1, Math.round((new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000)) : null;
        const durText = dur === null ? '' : dur < 120 ? ` · ${dur} s` : dur < 7200 ? ` · ${Math.round(dur / 60)} min` : ` · ${Math.round(dur / 3600)} h`;
        return (
          <div key={r.id} style={{ borderBottom: '1px solid var(--line)' }}>
            <button className="row" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} style={{ width: '100%', padding: '14px 18px', background: 'none', border: 0, cursor: 'pointer', textAlign: 'left', flexWrap: 'nowrap', color: 'inherit' }}>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 500 }}>{r.workflowName}</div><div className="muted" style={{ fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{Object.values(r.input).filter(Boolean).join(' · ') || 'Sin datos de entrada'}</div></div>
              <div style={{ width: 120 }} className="hide-sm"><div className="bar"><span style={{ width: `${total ? (doneSteps / total) * 100 : 0}%`, background: r.status === 'rechazado' || r.status === 'detenido' ? 'var(--danger)' : undefined }} /></div></div>
              <span className="muted" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{timeAgo(r.startedAt)}{durText}</span>
              {statusBadge(r.status)}
            </button>
            {open === r.id && (
              <div style={{ padding: '0 18px 16px 18px' }}>
                <ol style={{ margin: 0, paddingLeft: 0, listStyle: 'none', borderLeft: '2px solid var(--line)' }}>
                  {r.log.map((l, i) => <li key={i} style={{ padding: '6px 0 6px 14px', position: 'relative', fontSize: 13 }}><span style={{ position: 'absolute', left: -6, top: 11, width: 10, height: 10, borderRadius: 99, background: l.status === 'ok' ? 'var(--positive)' : l.status === 'esperando' ? 'var(--warning)' : l.status === 'omitido' ? 'var(--muted)' : 'var(--danger)' }} /><span className="mono muted" style={{ fontSize: 11.5, marginRight: 8 }}>{new Date(l.at).toLocaleString('es-DO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>{l.text}</li>)}
                  {r.log.length === 0 && <li style={{ padding: '6px 0 6px 14px', fontSize: 13 }} className="muted">Sin pasos registrados.</li>}
                </ol>
                {(r.status === 'ejecutando' || r.status === 'esperando') && <button className="btn btn-sm" style={{ marginTop: 10 }} disabled={busy} onClick={() => onStop(r.id)}>Detener</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SettingsPage({ db, userEmail, busy, run, onOrgsChanged }: { db: DB; userEmail: string; busy: boolean; run: RunFn; onOrgsChanged: () => Promise<void> }) {
  const admin = db.org.role === 'admin';
  const [name, setName] = useState(db.org.name);
  const [members, setMembers] = useState<{ user_id: string; email: string; role: Org['role'] }[] | null>(null);
  const [mEmail, setMEmail] = useState(''); const [mRole, setMRole] = useState<Org['role']>('miembro');
  const [err, setErr] = useState(''); const [copied, setCopied] = useState(false);
  const loadMembers = useCallback(async () => { try { setMembers(await api.listMembers(db.org.id)); } catch (e) { setErr(friendlyError(e)); } }, [db.org.id]);
  useEffect(() => { void loadMembers(); }, [loadMembers]);
  const link = `${location.origin}/s/${db.org.slug}`;

  const saveOrg = async (intakeOpen = db.org.intakeOpen) => {
    if (name.trim().length < 2) return setErr('Escribe el nombre de la empresa.');
    setErr('');
    if (await run(() => api.updateOrganization(db.org.id, name.trim(), intakeOpen), intakeOpen !== db.org.intakeOpen ? (intakeOpen ? 'Formulario abierto' : 'Formulario cerrado') : 'Datos de la empresa guardados')) await onOrgsChanged();
  };

  return (
    <div className="grid g-2">
      <div className="card">
        <div className="card-h"><h2>Empresa</h2></div>
        <div className="field"><label className="label" htmlFor="s-n">Nombre</label><input id="s-n" className="input" disabled={!admin} value={name} onChange={e => setName(e.target.value)} /></div>
        {admin && <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={busy || name === db.org.name} onClick={() => void saveOrg()}>Guardar</button>}
        {err && <p role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{err}</p>}
      </div>

      <div className="card">
        <div className="card-h"><h2>Formulario público de solicitudes</h2><span className={`badge ${db.org.intakeOpen ? 'b-ok' : ''}`}>{db.org.intakeOpen ? 'abierto' : 'cerrado'}</span></div>
        <p className="muted" style={{ marginTop: 0 }}>Comparte este enlace con tu personal: cualquiera puede enviar una solicitud sin cuenta y llega a la bandeja ya clasificada.</p>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="input mono" readOnly value={link} aria-label="Enlace del formulario" onFocus={e => e.currentTarget.select()} />
          <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sin permiso de portapapeles */ } }}><Copy size={15} />{copied ? 'Copiado' : 'Copiar'}</button>
        </div>
        {admin && <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={() => void saveOrg(!db.org.intakeOpen)}>{db.org.intakeOpen ? 'Cerrar formulario' : 'Abrir formulario'}</button>}
      </div>

      <div className="card">
        <div className="card-h"><h2>Equipo</h2></div>
        {members === null ? <p className="muted">Cargando…</p> : <table><tbody>{members.map(m => (
          <tr key={m.user_id}><td>{m.email}{m.email === userEmail && <span className="muted"> (tú)</span>}</td><td>{ROLE_LABEL[m.role]}</td>
            <td style={{ textAlign: 'right' }}>{admin && m.email !== userEmail && <button className="btn btn-ghost btn-sm" aria-label={`Quitar a ${m.email}`} disabled={busy} onClick={async () => { if (confirm(`¿Quitar a ${m.email} de la empresa?`) && await run(() => api.removeMember(db.org.id, m.user_id), 'Miembro quitado')) await loadMembers(); }}><X size={14} /></button>}</td></tr>
        ))}</tbody></table>}
        {admin && <>
          <p className="muted" style={{ fontSize: 13 }}>Tu compañero primero crea su cuenta en esta misma página; luego lo agregas con su correo. Un miembro atiende la bandeja, resuelve pendientes e inicia flujos; un administrador además edita flujos y el equipo.</p>
          <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: 1, minWidth: 0 }}><label className="label" htmlFor="s-me">Correo</label><input id="s-me" className="input" type="email" value={mEmail} onChange={e => setMEmail(e.target.value)} /></div>
            <div className="field"><label className="label" htmlFor="s-mr">Rol</label><select id="s-mr" className="select" value={mRole} onChange={e => setMRole(e.target.value as Org['role'])}><option value="miembro">Miembro</option><option value="admin">Administrador</option></select></div>
            <button className="btn" disabled={busy || !/^\S+@\S+\.\S+$/.test(mEmail)} onClick={async () => { if (await run(() => api.addMember(db.org.id, mEmail.trim(), mRole), 'Miembro agregado')) { setMEmail(''); await loadMembers(); } }}>Agregar</button>
          </div>
        </>}
      </div>
    </div>
  );
}
