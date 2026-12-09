// Formulario público para que empleados o clientes envíen solicitudes sin cuenta.
import { useEffect, useState, type FormEvent } from 'react';
import { api } from './remote';
import { friendlyError, supabaseConfigured } from './lib/supabase';
import { Brand } from './Root';

export default function IntakePage({ slug }: { slug: string }) {
  const [info, setInfo] = useState<{ name: string; open: boolean } | null | undefined>(undefined);
  const [name, setName] = useState(''); const [contact, setContact] = useState(''); const [text, setText] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!supabaseConfigured) { setInfo(null); return; }
    api.intakeInfo(slug).then(r => setInfo(r[0] ?? null)).catch(() => setInfo(null));
  }, [slug]);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (text.trim().length < 10) return setErr('Describe tu solicitud con un poco más de detalle.');
    setBusy(true);
    try { await api.submitRequest(slug, name, contact, text); setSent(true); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  };

  if (info === undefined) return <div className="auth-wrap"><div className="auth-card" role="status">Cargando…</div></div>;
  if (!info || !info.open) return <main className="auth-wrap"><div className="auth-card"><Brand /><h1 style={{ fontSize: 18 }}>Formulario no disponible</h1><p className="muted">{info ? `${info.name} cerró temporalmente este formulario. Inténtalo más tarde.` : 'Revisa el enlace o pide uno nuevo a la empresa.'}</p></div></main>;
  if (sent) return (
    <main className="auth-wrap"><div className="auth-card wide" role="status"><Brand />
      <h1 style={{ fontSize: 18 }}>Solicitud enviada</h1>
      <p className="muted" style={{ margin: 0 }}>El equipo de {info.name} la recibió y la asignará al área que corresponde.</p>
      <button className="btn" onClick={() => { setSent(false); setText(''); }}>Enviar otra</button>
    </div></main>
  );
  return (
    <main className="auth-wrap"><form className="auth-card wide" onSubmit={submit} noValidate>
      <Brand />
      <h1 style={{ fontSize: 18, marginBottom: 0 }}>Solicitudes · {info.name}</h1>
      <p className="muted" style={{ marginTop: 0 }}>Cuéntanos qué necesitas. Llega directo al área correcta.</p>
      <div className="field"><label className="label" htmlFor="i-n">Tu nombre</label><input id="i-n" className="input" autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></div>
      <div className="field"><label className="label" htmlFor="i-c">Correo o teléfono (opcional)</label><input id="i-c" className="input" value={contact} onChange={e => setContact(e.target.value)} /></div>
      <div className="field"><label className="label" htmlFor="i-t">¿Qué necesitas?</label><textarea id="i-t" className="textarea" maxLength={2000} placeholder="Ej. La VPN no conecta desde esta mañana y es urgente" value={text} onChange={e => setText(e.target.value)} /></div>
      {err && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
      <button className="btn btn-primary" disabled={busy} style={{ width: '100%' }}>{busy ? 'Enviando…' : 'Enviar solicitud'}</button>
    </form></main>
  );
}
