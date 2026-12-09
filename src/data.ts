import type { Category, Example } from './classifier';

export type TriggerKind = 'formulario_alta' | 'nueva_solicitud' | 'reembolso' | 'programado';
export type Step =
  | { id: string; type: 'accion'; system: string; action: string; seconds: number }
  | { id: string; type: 'condicion'; field: string; op: '>' | '<' | '=' | 'contiene'; value: string }
  | { id: string; type: 'aprobacion'; approver: string; slaHours: number }
  | { id: string; type: 'notificar'; channel: 'Slack' | 'Correo' | 'WhatsApp' | 'Teams'; to: string; message: string };

export interface Workflow { id: string; name: string; description: string; trigger: TriggerKind; active: boolean; manualMinutes: number; steps: Step[] }
export interface LogEntry { stepId: string; at: string; status: 'ok' | 'esperando' | 'omitido' | 'rechazado' | 'error'; text: string }
export interface Run { id: string; workflowId: string | null; workflowName: string; steps: Step[]; manualMinutes: number; startedAt: string; finishedAt?: string; status: 'ejecutando' | 'esperando' | 'completado' | 'rechazado' | 'detenido'; cursor: number; input: Record<string, string>; log: LogEntry[] }
// Pendiente de una persona: una tarea de un paso "accion" o una aprobación.
export interface Item { id: string; runId: string; stepId: string; kind: 'tarea' | 'aprobacion'; assignee: string; title: string; detail: string; createdAt: string; dueAt?: string; status: 'pendiente' | 'hecha' | 'aprobada' | 'rechazada' | 'cancelada'; note?: string; decidedAt?: string }
export interface Ticket { id: string; text: string; from: string; contact: string; channel: 'Formulario' | 'Correo' | 'Slack' | 'WhatsApp' | 'Teams' | 'Interno'; at: string; label: Category | null; confidence: number; priority: 'alta' | 'media' | 'baja' | null; corrected: boolean; status: 'abierto' | 'resuelto'; runId?: string }
export interface Org { id: string; name: string; slug: string; intakeOpen: boolean; role: 'admin' | 'miembro' }
export interface DB { org: Org; workflows: Workflow[]; runs: Run[]; items: Item[]; tickets: Ticket[]; examples: Example[] }

export const TRIGGERS: Record<TriggerKind, { label: string; fields: { key: string; label: string; placeholder: string }[] }> = {
  formulario_alta: { label: 'Formulario de alta de empleado', fields: [{ key: 'nombre', label: 'Nombre', placeholder: 'Ana López' }, { key: 'puesto', label: 'Puesto', placeholder: 'Diseñadora UX' }, { key: 'area', label: 'Área', placeholder: 'Producto' }, { key: 'jefe', label: 'Jefe directo', placeholder: 'Carlos Mendoza' }] },
  nueva_solicitud: { label: 'Nueva solicitud en la bandeja', fields: [{ key: 'texto', label: 'Texto de la solicitud', placeholder: 'La VPN no conecta y es urgente' }, { key: 'categoria', label: 'Categoría (la pone la IA)', placeholder: 'TI' }, { key: 'prioridad', label: 'Prioridad', placeholder: 'alta' }, { key: 'solicitante', label: 'Solicitante', placeholder: 'Lucía Pérez' }] },
  reembolso: { label: 'Solicitud de reembolso', fields: [{ key: 'empleado', label: 'Empleado', placeholder: 'Valeria Gutiérrez' }, { key: 'concepto', label: 'Concepto', placeholder: 'Viaje a Santiago' }, { key: 'monto', label: 'Monto (RD$)', placeholder: '28500' }] },
  programado: { label: 'Programado (se inicia a mano o con pg_cron)', fields: [] },
};

export function fill(tpl: string, input: Record<string, string>) { return tpl.replace(/\{(\w+)\}/g, (_, k) => input[k] || `{${k}}`); }

export function describe(s: Step, input: Record<string, string>) {
  switch (s.type) {
    case 'accion': return `${s.system}: ${fill(s.action, input)}`;
    case 'condicion': return `Si ${s.field} ${s.op} ${s.value}`;
    case 'aprobacion': return `Aprobación de ${s.approver} (plazo ${s.slaHours} h)`;
    case 'notificar': return `${s.channel} a ${fill(s.to, input)}: “${fill(s.message, input)}”`;
  }
}

export function evalCondition(s: Extract<Step, { type: 'condicion' }>, input: Record<string, string>) {
  const v = input[s.field] ?? '';
  if (s.op === 'contiene') return v.toLowerCase().includes(s.value.toLowerCase());
  if (s.op === '=') return v.toLowerCase() === s.value.toLowerCase();
  const a = parseFloat(v.replace(/[^\d.]/g, '')), b = parseFloat(s.value);
  return s.op === '>' ? a > b : a < b;
}

export const SYSTEMS = ['Soporte TI', 'Capital Humano', 'Tesorería', 'Contabilidad', 'Compras', 'Jurídico', 'Dirección general', 'Google Workspace', 'Microsoft 365', 'Nómina', 'TSS · alta', 'ARS · seguro médico', 'ERP'];
export const TEAMS: Record<Category, string> = { TI: 'Soporte TI', RRHH: 'Capital Humano', Finanzas: 'Tesorería', Compras: 'Compras', Legal: 'Jurídico' };
