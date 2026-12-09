import { useEffect, useRef, useState } from 'react';

// Ancho real del contenedor, para dibujar a escala 1:1 (texto legible en móvil y escritorio).
function useWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null); const [w, setW] = useState(fallback);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width)))); ro.observe(el); return () => ro.disconnect(); }, []);
  return [ref, w] as const;
}

export interface Series { name: string; color: string; values: (number | null)[]; dashed?: boolean; area?: boolean }

function niceMax(v: number) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 6 ? 6 : n <= 8 ? 8 : 10) * p; }

export function LineChart({ labels, series, height = 240, format = (n: number) => String(Math.round(n)), label }: {
  labels: string[]; series: Series[]; height?: number; format?: (n: number) => string; label: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [box, boxW] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap(s => s.values.filter((v): v is number => v != null));
  const max = niceMax(Math.max(...all, 0) * 1.05);
  const W = boxW, H = height, pl = 14 + 6.6 * Math.max(...[0, .25, .5, .75, 1].map(t => format(t * max).length)), pr = 12, pt = 12, pb = 28;
  const n = labels.length;
  const x = (i: number) => pl + (n <= 1 ? 0 : (i * (W - pl - pr)) / (n - 1));
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / max);
  const ticks = [0, .25, .5, .75, 1].map(t => t * max);
  const every = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(W / 80))));
  const path = (vals: (number | null)[]) => { let d = '', pen = false; vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; };
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - pl) / (W - pl - pr)) * (n - 1)))));
  };
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ display: 'block', touchAction: 'pan-y' }}>
        {ticks.map(t => <g key={t}><line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} stroke="var(--line)" /><text x={pl - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{format(t)}</text></g>)}
        {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{l}</text>)}
        {series.map(s => { if (!s.area) return null; const first = s.values.findIndex(v => v != null); let last = s.values.length - 1; while (last > 0 && s.values[last] == null) last--; return <path key={s.name + 'a'} d={`${path(s.values)}L${x(last)},${y(0)}L${x(first)},${y(0)}Z`} fill={s.color} opacity=".08" />; })}
        {series.map(s => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" />)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pt} y2={H - pb} stroke="var(--line-strong)" />}
        {hover != null && series.map(s => s.values[hover] != null && <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r="3.5" fill={s.color} />)}
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: 0 }}>
          <strong>{labels[hover]}</strong>{series.filter(s => s.values[hover] != null).map(s => <div key={s.name}>{s.name}: {format(s.values[hover]!)}</div>)}
        </div>
      )}
    </div>
  );
}

export function BarChart({ data, height = 220, format = (n: number) => String(Math.round(n)), color = 'var(--accent)', label, horizontal }: {
  data: { label: string; value: number; color?: string }[]; height?: number; format?: (n: number) => string; color?: string; label: string; horizontal?: boolean;
}) {
  const max = niceMax(Math.max(...data.map(d => d.value), 0));
  if (horizontal) {
    return (
      <div role="img" aria-label={label} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {data.map(d => (
          <div key={d.label}>
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}><span>{d.label}</span><span className="mono">{format(d.value)}</span></div>
            <div className="bar"><span style={{ width: `${(d.value / max) * 100}%`, background: d.color ?? color }} /></div>
          </div>
        ))}
      </div>
    );
  }
  return <VBars data={data} height={height} format={format} color={color} label={label} max={max} />;
}

function VBars({ data, height, format, color, label, max }: { data: { label: string; value: number; color?: string }[]; height: number; format: (n: number) => string; color: string; label: string; max: number }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const H = height, pl = 14 + 6.6 * Math.max(...[0, .5, 1].map(t => format(t * max).length)), pb = 28, pt = 10;
  const bw = (W - pl) / data.length;
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / max);
  const every = Math.max(1, Math.ceil(data.length / Math.max(3, Math.floor(W / 56))));
  return (
    <div ref={box}><svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} style={{ display: 'block' }}>
      {[0, .5, 1].map(t => <g key={t}><line x1={pl} x2={W} y1={y(t * max)} y2={y(t * max)} stroke="var(--line)" /><text x={pl - 8} y={y(t * max) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{format(t * max)}</text></g>)}
      {data.map((d, i) => (
        <g key={d.label}>
          <rect x={pl + i * bw + bw * .18} y={y(d.value)} width={bw * .64} height={Math.max(0, H - pb - y(d.value))} rx="3" fill={d.color ?? color}><title>{`${d.label}: ${format(d.value)}`}</title></rect>
          {i % every === 0 && <text x={pl + i * bw + bw / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{d.label}</text>}
        </g>
      ))}
    </svg></div>
  );
}

export function Donut({ data, label, size = 160, format = (n: number) => String(n) }: { data: { label: string; value: number; color: string }[]; label: string; size?: number; format?: (n: number) => string }) {
  const total = data.reduce((a, b) => a + b.value, 0) || 1;
  const r = 60, c = 2 * Math.PI * r; let off = 0;
  return (
    <div className="row" style={{ gap: 20, flexWrap: 'wrap' }}>
      <svg width={size} height={size} viewBox="0 0 160 160" role="img" aria-label={label}>
        <circle cx="80" cy="80" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="22" />
        {data.map(d => { const len = (d.value / total) * c; const el = <circle key={d.label} cx="80" cy="80" r={r} fill="none" stroke={d.color} strokeWidth="22" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 80 80)" />; off += len; return el; })}
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
        {data.map(d => <div key={d.label}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: d.color, marginRight: 8 }} />{d.label} <span className="muted">· {format(d.value)} ({Math.round((d.value / total) * 100)}%)</span></div>)}
      </div>
    </div>
  );
}

export function Sparkline({ values, color = 'var(--accent)', w = 90, h = 28 }: { values: number[]; color?: string; w?: number; h?: number }) {
  const max = Math.max(...values), min = Math.min(...values); const rng = max - min || 1;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1)) * w},${h - 2 - ((v - min) / rng) * (h - 4)}`).join('');
  return <svg width={w} height={h} aria-hidden="true"><path d={d} fill="none" stroke={color} strokeWidth="1.5" /></svg>;
}
