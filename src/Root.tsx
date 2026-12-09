// Entrada: sesión, registro, recuperación de contraseña y alta de la empresa.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseConfigured, friendlyError } from './lib/supabase';
import { api, myMemberships, type Membership } from './remote';
import App from './App';
import IntakePage from './Intake';

const LAST_ORG = 'flowmind-org';

export default function Root() {
  // Formulario público de solicitudes: /s/<empresa>
  const intake = window.location.pathname.match(/^\/s\/([a-z0-9-]{3,60})\/?$/);
  if (intake) return <IntakePage slug={intake[1]} />;
  return <AppRoot />;
}

function AppRoot() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(false);
  const [orgs, setOrgs] = useState<Membership[] | null>(null);
  const [orgId, setOrgId] = useState<string | null>(() => localStorage.getItem(LAST_ORG));
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    if (!supabaseConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const refreshOrgs = useCallback(async () => {
    if (!session) return;
    try { setLoadErr(''); setOrgs(await myMemberships(session.user.id)); } catch (e) { setLoadErr(friendlyError(e)); }
  }, [session]);
  useEffect(() => { setOrgs(null); if (session) void refreshOrgs(); }, [session, refreshOrgs]);

  if (!supabaseConfigured) return <SetupMissing />;
  if (session === undefined) return <Splash>Cargando…</Splash>;
  if (recovery && session) return <NewPassword onDone={() => setRecovery(false)} />;
  if (!session) return <AuthScreen />;
  if (loadErr) return <Splash><p role="alert">{loadErr}</p><button className="btn" onClick={() => void refreshOrgs()}>Reintentar</button></Splash>;
  if (!orgs) return <Splash>Cargando tu empresa…</Splash>;
  if (orgs.length === 0) return <Onboarding email={session.user.email ?? ''} onCreated={async id => { localStorage.setItem(LAST_ORG, id); setOrgId(id); await refreshOrgs(); }} />;

  const current = orgs.find(o => o.orgId === orgId) ?? orgs[0];
  return (
    <App
      key={current.orgId}
      membership={current}
      orgs={orgs}
      userEmail={session.user.email ?? ''}
      onSwitchOrg={id => { localStorage.setItem(LAST_ORG, id); setOrgId(id); }}
      onOrgsChanged={refreshOrgs}
      onSignOut={() => { void supabase.auth.signOut(); }}
    />
  );
}

function Splash({ children }: { children: ReactNode }) {
  return <div className="auth-wrap"><div className="auth-card" role="status" style={{ textAlign: 'center' }}><Brand />{children}</div></div>;
}

export function Brand() {
  return <div className="brand" style={{ justifyContent: 'center', padding: '0 0 18px' }}><span className="brand-mark" aria-hidden="true">FM</span>FlowMind</div>;
}

function SetupMissing() {
  return (
    <div className="auth-wrap"><div className="auth-card">
      <Brand />
      <h1 style={{ fontSize: 18, marginBottom: 8 }}>Falta conectar la base de datos</h1>
      <p className="muted">Configura <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_ANON_KEY</code> (en Vercel: Settings › Environment Variables) y vuelve a publicar. Los pasos están en el README.</p>
    </div></div>
  );
}

function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [info, setInfo] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Escribe un correo válido.');
    if (mode !== 'forgot' && password.length < 8) return setErr('La contraseña debe tener al menos 8 caracteres.');
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } }); if (error) throw error;
        if (!data.session) setInfo('Te enviamos un correo para confirmar tu cuenta. Ábrelo y luego inicia sesión.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin }); if (error) throw error;
        setInfo('Si el correo tiene cuenta, te llegará un enlace para cambiar la contraseña.');
      }
    } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  };

  const title = mode === 'login' ? 'Inicia sesión' : mode === 'signup' ? 'Crea tu cuenta' : 'Recuperar contraseña';
  return (
    <main className="auth-wrap"><form className="auth-card" onSubmit={submit} noValidate>
      <Brand />
      <h1 style={{ fontSize: 18, marginBottom: 4 }}>{title}</h1>
      <p className="muted" style={{ marginTop: 0 }}>Solicitudes internas, flujos de trabajo y aprobaciones de tu empresa en un solo lugar.</p>
      <div className="field"><label className="label" htmlFor="email">Correo</label><input id="email" className="input" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></div>
      {mode !== 'forgot' && <div className="field"><label className="label" htmlFor="pw">Contraseña</label><input id="pw" className="input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /></div>}
      {err && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
      {info && <p role="status" style={{ color: 'var(--positive)', margin: 0 }}>{info}</p>}
      <button className="btn btn-primary" type="submit" disabled={busy} style={{ width: '100%' }}>{busy ? 'Un momento…' : mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Crear cuenta' : 'Enviar enlace'}</button>
      <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
        {mode === 'login' ? <>
          <button type="button" className="link-btn" onClick={() => setMode('signup')}>Crear cuenta</button>
          <button type="button" className="link-btn" onClick={() => setMode('forgot')}>Olvidé mi contraseña</button>
        </> : <button type="button" className="link-btn" onClick={() => setMode('login')}>Ya tengo cuenta</button>}
      </div>
    </form></main>
  );
}

function NewPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (pw.length < 8) return setErr('La contraseña debe tener al menos 8 caracteres.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false); if (error) setErr(friendlyError(error)); else onDone();
  };
  return (
    <main className="auth-wrap"><form className="auth-card" onSubmit={submit} noValidate>
      <Brand /><h1 style={{ fontSize: 18 }}>Nueva contraseña</h1>
      <div className="field"><label className="label" htmlFor="npw">Contraseña nueva</label><input id="npw" className="input" type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></div>
      {err && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
      <button className="btn btn-primary" disabled={busy} style={{ width: '100%' }}>Guardar</button>
    </form></main>
  );
}

function Onboarding({ email, onCreated }: { email: string; onCreated: (id: string) => Promise<void> }) {
  const [name, setName] = useState(''); const [sample, setSample] = useState(true); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (name.trim().length < 2) return setErr('Escribe el nombre de la empresa.');
    setBusy(true);
    try {
      const id = await api.createOrganization(name);
      if (sample) await api.loadSampleData(id);
      await onCreated(id);
    } catch (e2) { setErr(friendlyError(e2)); setBusy(false); }
  };
  return (
    <main className="auth-wrap"><form className="auth-card" onSubmit={submit} noValidate>
      <Brand />
      <h1 style={{ fontSize: 18, marginBottom: 4 }}>Tu empresa</h1>
      <p className="muted" style={{ marginTop: 0 }}>Después podrás invitar a tu equipo. Sesión: {email}</p>
      <div className="field"><label className="label" htmlFor="on">Nombre de la empresa</label><input id="on" className="input" value={name} onChange={e => setName(e.target.value)} /></div>
      <label className="row" style={{ fontSize: 13.5, flexWrap: 'nowrap', alignItems: 'flex-start' }}><input type="checkbox" checked={sample} onChange={e => setSample(e.target.checked)} style={{ marginTop: 3 }} /> Empezar con 4 flujos de ejemplo (onboarding, solicitudes, reembolsos y conciliación) que puedes editar</label>
      {err && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
      <button className="btn btn-primary" disabled={busy} style={{ width: '100%' }}>{busy ? 'Creando…' : 'Empezar'}</button>
      <button type="button" className="link-btn" style={{ alignSelf: 'center', fontSize: 13 }} onClick={() => void supabase.auth.signOut()}>Cerrar sesión</button>
    </form></main>
  );
}
