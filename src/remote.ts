// Acceso a datos: lectura con RLS (solo tu empresa) y escrituras con funciones del servidor.
import { supabase } from './lib/supabase';
import type { DB, Item, Org, Run, Step, Ticket, Workflow } from './data';
import type { Category } from './classifier';

async function q<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}
const rpc = <T = void>(fn: string, args: Record<string, unknown>) => q<T>(supabase.rpc(fn, args));

export interface Membership { orgId: string; orgName: string; role: Org['role'] }

export async function myMemberships(userId: string): Promise<Membership[]> {
  const rows = await q<{ org_id: string; role: Org['role']; organizations: { name: string } | null }[]>(
    supabase.from('memberships').select('org_id, role, organizations(name)').eq('user_id', userId).order('created_at'));
  return rows.map(r => ({ orgId: r.org_id, orgName: r.organizations?.name ?? '', role: r.role }));
}

type RunRow = { id: string; workflow_id: string | null; workflow_name: string; steps: Step[]; manual_minutes: number; input: Record<string, string>; status: Run['status']; cursor: number; started_at: string; finished_at: string | null };

export async function loadDb(orgId: string, role: Org['role']): Promise<DB> {
  const [org, wfs, runs, logs, items, tickets, examples] = await Promise.all([
    q<{ id: string; name: string; slug: string; intake_open: boolean }>(supabase.from('organizations').select('id, name, slug, intake_open').eq('id', orgId).single()),
    q<{ id: string; name: string; description: string; trigger: Workflow['trigger']; active: boolean; manual_minutes: number; steps: Step[] }[]>(
      supabase.from('workflows').select('id, name, description, trigger, active, manual_minutes, steps').eq('org_id', orgId).order('created_at')),
    q<RunRow[]>(supabase.from('runs').select('*').eq('org_id', orgId).order('started_at', { ascending: false }).limit(200)),
    q<{ run_id: string; step_id: string; at: string; status: Run['log'][number]['status']; text: string }[]>(
      supabase.from('run_log').select('run_id, step_id, at, status, text').eq('org_id', orgId).order('id').limit(5000)),
    q<{ id: string; run_id: string; step_id: string; kind: Item['kind']; assignee: string; title: string; detail: string; created_at: string; due_at: string | null; status: Item['status']; note: string | null; decided_at: string | null }[]>(
      supabase.from('items').select('*').eq('org_id', orgId).order('created_at', { ascending: false }).limit(500)),
    q<{ id: string; text: string; from_name: string; from_contact: string; channel: Ticket['channel']; created_at: string; label: Category | null; confidence: number | null; priority: Ticket['priority']; corrected: boolean; status: Ticket['status']; run_id: string | null }[]>(
      supabase.from('tickets').select('*').eq('org_id', orgId).order('created_at', { ascending: false }).limit(500)),
    q<{ text: string; label: Category }[]>(supabase.from('examples').select('text, label').eq('org_id', orgId).limit(5000)),
  ]);
  const logBy = new Map<string, Run['log']>();
  for (const l of logs) { const a = logBy.get(l.run_id) ?? []; a.push({ stepId: l.step_id, at: l.at, status: l.status, text: l.text }); logBy.set(l.run_id, a); }
  return {
    org: { id: org.id, name: org.name, slug: org.slug, intakeOpen: org.intake_open, role },
    workflows: wfs.map(w => ({ id: w.id, name: w.name, description: w.description, trigger: w.trigger, active: w.active, manualMinutes: w.manual_minutes, steps: w.steps })),
    runs: runs.map(r => ({ id: r.id, workflowId: r.workflow_id, workflowName: r.workflow_name, steps: r.steps, manualMinutes: r.manual_minutes, startedAt: r.started_at, finishedAt: r.finished_at ?? undefined, status: r.status, cursor: r.cursor, input: r.input, log: logBy.get(r.id) ?? [] })),
    items: items.map(i => ({ id: i.id, runId: i.run_id, stepId: i.step_id, kind: i.kind, assignee: i.assignee, title: i.title, detail: i.detail, createdAt: i.created_at, dueAt: i.due_at ?? undefined, status: i.status, note: i.note ?? undefined, decidedAt: i.decided_at ?? undefined })),
    tickets: tickets.map(t => ({ id: t.id, text: t.text, from: t.from_name, contact: t.from_contact, channel: t.channel, at: t.created_at, label: t.label, confidence: Number(t.confidence ?? 0), priority: t.priority, corrected: t.corrected, status: t.status, runId: t.run_id ?? undefined })),
    examples,
  };
}

export const api = {
  createOrganization: (name: string) => rpc<string>('create_organization', { p_name: name }),
  updateOrganization: (org: string, name: string, intakeOpen: boolean) => rpc('update_organization', { p_org: org, p_name: name, p_intake_open: intakeOpen }),
  loadSampleData: (org: string) => rpc('load_sample_data', { p_org: org }),
  listMembers: (org: string) => rpc<{ user_id: string; email: string; role: Org['role'] }[]>('list_members', { p_org: org }),
  addMember: (org: string, email: string, role: Org['role']) => rpc('add_member', { p_org: org, p_email: email, p_role: role }),
  removeMember: (org: string, user: string) => rpc('remove_member', { p_org: org, p_user: user }),
  saveWorkflow: (org: string, w: Omit<Workflow, 'id'> & { id?: string }) =>
    rpc<string>('save_workflow', { p_org: org, p_id: w.id ?? null, p_name: w.name, p_description: w.description, p_trigger: w.trigger, p_active: w.active, p_manual_minutes: w.manualMinutes, p_steps: w.steps }),
  deleteWorkflow: (org: string, id: string) => rpc('delete_workflow', { p_org: org, p_id: id }),
  startRun: (org: string, wf: string, input: Record<string, string>) => rpc<string>('start_run', { p_org: org, p_workflow: wf, p_input: input }),
  resolveItem: (org: string, item: string, ok: boolean, note?: string) => rpc('resolve_item', { p_org: org, p_item: item, p_ok: ok, p_note: note ?? null }),
  stopRun: (org: string, run: string) => rpc('stop_run', { p_org: org, p_run: run }),
  createTicket: (org: string, text: string, from: string, label: Category, confidence: number, priority: string) =>
    rpc<string>('create_ticket', { p_org: org, p_text: text, p_from: from, p_channel: 'Interno', p_label: label, p_confidence: confidence, p_priority: priority }),
  classifyTicket: (org: string, id: string, label: Category, confidence: number, priority: string) =>
    rpc('classify_ticket', { p_org: org, p_ticket: id, p_label: label, p_confidence: confidence, p_priority: priority }),
  correctTicket: (org: string, id: string, label: Category) => rpc('correct_ticket', { p_org: org, p_ticket: id, p_label: label }),
  setTicketStatus: (org: string, id: string, status: Ticket['status']) => rpc('set_ticket_status', { p_org: org, p_ticket: id, p_status: status }),
  intakeInfo: (slug: string) => rpc<{ name: string; open: boolean }[]>('intake_info', { p_slug: slug }),
  submitRequest: (slug: string, name: string, contact: string, text: string) => rpc('submit_request', { p_slug: slug, p_name: name, p_contact: contact, p_text: text }),
};
