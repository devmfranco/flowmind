import { useEffect, useState, type ReactNode } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';

// Modo claro / oscuro. Comparte la preferencia con la web de Alethia (misma clave).
const THEME_KEY = 'alethia-theme';
function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('theme-dark'));
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle('theme-dark', next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next ? '#0F1115' : '#F7F7F4');
    try { localStorage.setItem(THEME_KEY, next ? 'dark' : 'light'); } catch { /* modo privado */ }
    setDark(next);
  };
  return { dark, toggle };
}

export interface NavItem<K extends string> { key: K; label: string; icon: ReactNode }

export function Shell<K extends string>({ name, mark, nav, active, onNav, title, actions, children, foot }: {
  name: string; mark: string; nav: NavItem<K>[]; active: K; onNav: (k: K) => void;
  title: string; actions?: ReactNode; children: ReactNode; foot: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { dark, toggle } = useTheme();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <div className="app">
      <aside className={`side${open ? ' open' : ''}`} aria-label="Navegación">
        <div className="brand"><span className="brand-mark" aria-hidden="true">{mark}</span>{name}</div>
        <nav>
          {nav.map(n => (
            <button key={n.key} className="nav-btn" aria-current={n.key === active ? 'page' : undefined} onClick={() => { onNav(n.key); setOpen(false); }}>
              {n.icon}{n.label}
            </button>
          ))}
        </nav>
        <div className="side-foot">{foot}</div>
      </aside>
      {open && <div className="overlay" style={{ zIndex: 25, background: 'var(--scrim)' }} onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="main">
        <header className="topbar">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button className="btn btn-ghost menu-toggle" aria-label={open ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={open} onClick={() => setOpen(o => !o)}>
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
            <h1>{title}</h1>
          </div>
          <div className="row">
            {actions}
            <button className="btn btn-ghost theme-btn" aria-label="Modo oscuro" aria-pressed={dark} title={dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} onClick={toggle}>
              {dark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            </button>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2800); return () => clearTimeout(t); }, [msg]);
  const node = msg ? <div className="toast" role="status">{msg}</div> : null;
  return [node, setMsg] as const;
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    setTimeout(() => (document.querySelector('.modal input, .modal select, .modal textarea, .modal button') as HTMLElement | null)?.focus(), 0);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus(); };
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-h"><h2>{title}</h2><button className="btn btn-ghost btn-sm" aria-label="Cerrar" onClick={onClose}><X size={16} /></button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}

export const fmtMoney = (n: number, cur = 'DOP') => new Intl.NumberFormat('es-DO', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n);
export const fmtNum = (n: number, d = 0) => new Intl.NumberFormat('es-DO', { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('es-DO', { day: '2-digit', month: 'short', year: 'numeric' });
export const uid = () => Math.random().toString(36).slice(2, 9);

export function downloadFile(name: string, content: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
