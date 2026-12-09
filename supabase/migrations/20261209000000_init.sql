-- FlowMind · esquema inicial
-- Bandeja de solicitudes con clasificación por área, flujos de trabajo con tareas, condiciones,
-- aprobaciones y notificaciones, y bitácora de ejecuciones. Cada empresa ve solo sus datos (RLS).
-- El motor de flujos corre en el servidor (advance_run): no depende de que alguien tenga la app abierta.

create extension if not exists pgcrypto;

-- Todo vive en el schema "flowmind" para poder compartir un mismo proyecto de Supabase con otras apps.
-- En Supabase: Settings › Data API › Exposed schemas → agrega "flowmind".
create schema if not exists flowmind;
grant usage on schema flowmind to anon, authenticated;


create table flowmind.organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(btrim(name)) between 2 and 120),
  slug          text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  intake_open   boolean not null default true,
  intake_day    date not null default current_date,
  intake_count  integer not null default 0,
  created_at    timestamptz not null default now()
);

create table flowmind.memberships (
  org_id     uuid not null references flowmind.organizations on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  role       text not null default 'miembro' check (role in ('admin', 'miembro')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on flowmind.memberships (user_id);

create or replace function flowmind.has_role(o uuid, roles text[] default null)
returns boolean language sql stable security definer set search_path = flowmind, public as $$
  select exists (select 1 from flowmind.memberships m where m.org_id = o and m.user_id = auth.uid() and (roles is null or m.role = any (roles)));
$$;

create or replace function flowmind.require_role(o uuid, roles text[] default null)
returns void language plpgsql stable security definer set search_path = flowmind, public as $$
begin
  if auth.uid() is null then raise exception 'No has iniciado sesión' using errcode = '28000'; end if;
  if not flowmind.has_role(o, roles) then raise exception 'No tienes permiso para esta acción' using errcode = '42501'; end if;
end $$;

-- Pasos (jsonb): [{id, type: 'accion'|'condicion'|'aprobacion'|'notificar', ...}]
create or replace function flowmind.valid_steps(s jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(s) = 'array' and jsonb_array_length(s) <= 60 and not exists (
    select 1 from jsonb_array_elements(s) e
    where jsonb_typeof(e) <> 'object' or coalesce(e->>'id', '') = '' or coalesce(e->>'type', '') not in ('accion', 'condicion', 'aprobacion', 'notificar')
  );
$$;

create table flowmind.workflows (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references flowmind.organizations on delete cascade,
  name           text not null check (length(btrim(name)) between 2 and 120),
  description    text not null default '',
  trigger        text not null check (trigger in ('formulario_alta', 'nueva_solicitud', 'reembolso', 'programado')),
  active         boolean not null default false,
  manual_minutes integer not null default 30 check (manual_minutes between 0 and 100000),
  steps          jsonb not null default '[]' check (flowmind.valid_steps(steps)),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on flowmind.workflows (org_id);

create table flowmind.runs (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references flowmind.organizations on delete cascade,
  workflow_id  uuid references flowmind.workflows on delete set null,
  workflow_name text not null,
  steps        jsonb not null,  -- copia de los pasos al iniciar: editar el flujo no cambia ejecuciones en curso
  manual_minutes integer not null default 0,
  input        jsonb not null default '{}',
  status       text not null default 'ejecutando' check (status in ('ejecutando', 'esperando', 'completado', 'rechazado', 'detenido')),
  cursor       integer not null default 0,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  started_by   uuid references auth.users on delete set null
);
create index on flowmind.runs (org_id, started_at desc);

create table flowmind.run_log (
  id       bigserial primary key,
  org_id   uuid not null references flowmind.organizations on delete cascade,
  run_id   uuid not null references flowmind.runs on delete cascade,
  step_id  text not null,
  at       timestamptz not null default now(),
  status   text not null check (status in ('ok', 'esperando', 'omitido', 'rechazado', 'error')),
  text     text not null,
  user_id  uuid references auth.users on delete set null
);
create index on flowmind.run_log (run_id, id);

-- Tareas y aprobaciones que esperan a una persona.
create table flowmind.items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references flowmind.organizations on delete cascade,
  run_id      uuid not null references flowmind.runs on delete cascade,
  step_id     text not null,
  kind        text not null check (kind in ('tarea', 'aprobacion')),
  assignee    text not null,
  title       text not null,
  detail      text not null default '',
  created_at  timestamptz not null default now(),
  due_at      timestamptz,
  status      text not null default 'pendiente' check (status in ('pendiente', 'hecha', 'aprobada', 'rechazada', 'cancelada')),
  note        text,
  decided_by  uuid references auth.users on delete set null,
  decided_at  timestamptz
);
create index on flowmind.items (org_id, status, created_at desc);

create table flowmind.tickets (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references flowmind.organizations on delete cascade,
  text        text not null check (length(btrim(text)) between 3 and 2000),
  from_name   text not null default '',
  from_contact text not null default '',
  channel     text not null default 'Formulario' check (channel in ('Formulario', 'Correo', 'Slack', 'WhatsApp', 'Teams', 'Interno')),
  created_at  timestamptz not null default now(),
  label       text check (label in ('TI', 'RRHH', 'Finanzas', 'Compras', 'Legal')),
  confidence  numeric(4,3),
  priority    text check (priority in ('alta', 'media', 'baja')),
  corrected   boolean not null default false,
  status      text not null default 'abierto' check (status in ('abierto', 'resuelto')),
  run_id      uuid references flowmind.runs on delete set null
);
create index on flowmind.tickets (org_id, created_at desc);

-- Correcciones de las personas: se suman al entrenamiento del clasificador de esa empresa.
create table flowmind.examples (
  id         bigserial primary key,
  org_id     uuid not null references flowmind.organizations on delete cascade,
  text       text not null,
  label      text not null check (label in ('TI', 'RRHH', 'Finanzas', 'Compras', 'Legal')),
  created_at timestamptz not null default now()
);
create index on flowmind.examples (org_id);

do $$
declare t text;
begin
  foreach t in array array['organizations','memberships','workflows','runs','run_log','items','tickets','examples'] loop
    execute format('alter table flowmind.%I enable row level security', t);
    execute format('revoke all on flowmind.%I from anon, authenticated', t);
    execute format('grant select on flowmind.%I to authenticated', t);
    if t <> 'organizations' then
      execute format('create policy org_read on flowmind.%I for select to authenticated using (flowmind.has_role(org_id))', t);
    end if;
  end loop;
end $$;
create policy org_read on flowmind.organizations for select to authenticated using (flowmind.has_role(id));
revoke usage, select on all sequences in schema flowmind from anon, authenticated;

-- ───────────────────────── Motor ─────────────────────────

-- Sustituye {variable} con los datos de entrada.
create or replace function flowmind.fill(tpl text, input jsonb) returns text language plpgsql immutable as $$
declare k text; v text; out text := coalesce(tpl, '');
begin
  for k, v in select key, value from jsonb_each_text(coalesce(input, '{}')) loop
    out := replace(out, '{' || k || '}', coalesce(v, ''));
  end loop;
  return out;
end $$;

create or replace function flowmind.eval_condition(step jsonb, input jsonb) returns boolean language plpgsql immutable as $$
declare v text := coalesce(input->>(step->>'field'), ''); a numeric; b numeric;
begin
  case step->>'op'
    when 'contiene' then return position(lower(step->>'value') in lower(v)) > 0;
    when '=' then return lower(v) = lower(coalesce(step->>'value', ''));
    when '>', '<' then
      begin a := nullif(regexp_replace(v, '[^0-9.]', '', 'g'), '')::numeric; b := (step->>'value')::numeric;
      exception when others then return false; end;
      if a is null then return false; end if;
      return case when step->>'op' = '>' then a > b else a < b end;
    else return false;
  end case;
end $$;

-- Avanza una ejecución hasta que termina o queda esperando a una persona.
create or replace function flowmind.advance_run(p_run uuid) returns void language plpgsql security definer set search_path = flowmind, public as $$
declare r record; s jsonb; n integer; guard integer := 0;
begin
  select * into r from runs where id = p_run for update;
  if r.id is null or r.status <> 'ejecutando' then return; end if;
  n := jsonb_array_length(r.steps);
  loop
    guard := guard + 1; exit when guard > 100;
    if r.cursor >= n then
      update runs set status = 'completado', finished_at = now(), cursor = r.cursor where id = r.id;
      return;
    end if;
    s := r.steps -> r.cursor;
    case s->>'type'
      when 'condicion' then
        if eval_condition(s, r.input) then
          insert into run_log (org_id, run_id, step_id, status, text) values (r.org_id, r.id, s->>'id', 'ok', format('Si %s %s %s → sí, continúa', s->>'field', s->>'op', s->>'value'));
        else
          insert into run_log (org_id, run_id, step_id, status, text) values (r.org_id, r.id, s->>'id', 'omitido', format('Si %s %s %s → no, termina aquí', s->>'field', s->>'op', s->>'value'));
          update runs set status = 'completado', finished_at = now(), cursor = n where id = r.id;
          return;
        end if;
      when 'notificar' then
        insert into run_log (org_id, run_id, step_id, status, text)
        values (r.org_id, r.id, s->>'id', 'ok', format('%s a %s: “%s”', s->>'channel', fill(s->>'to', r.input), fill(s->>'message', r.input)));
      when 'accion' then
        insert into items (org_id, run_id, step_id, kind, assignee, title, detail)
        values (r.org_id, r.id, s->>'id', 'tarea', coalesce(nullif(fill(s->>'system', r.input), ''), 'Equipo'), fill(s->>'action', r.input), r.workflow_name);
        insert into run_log (org_id, run_id, step_id, status, text) values (r.org_id, r.id, s->>'id', 'esperando', format('Tarea para %s: %s', fill(s->>'system', r.input), fill(s->>'action', r.input)));
        update runs set status = 'esperando', cursor = r.cursor where id = r.id;
        return;
      when 'aprobacion' then
        insert into items (org_id, run_id, step_id, kind, assignee, title, detail, due_at)
        values (r.org_id, r.id, s->>'id', 'aprobacion', coalesce(nullif(fill(s->>'approver', r.input), ''), 'Administración'), r.workflow_name,
                (select string_agg(value, ' · ') from (select value from jsonb_each_text(r.input) limit 3) x),
                now() + make_interval(hours => greatest(1, coalesce((s->>'slaHours')::int, 24))));
        insert into run_log (org_id, run_id, step_id, status, text) values (r.org_id, r.id, s->>'id', 'esperando', format('Esperando aprobación de %s', fill(s->>'approver', r.input)));
        update runs set status = 'esperando', cursor = r.cursor where id = r.id;
        return;
      else
        insert into run_log (org_id, run_id, step_id, status, text) values (r.org_id, r.id, coalesce(s->>'id', '?'), 'error', 'Paso no reconocido');
    end case;
    r.cursor := r.cursor + 1;
  end loop;
  update runs set cursor = r.cursor where id = r.id;
end $$;

create or replace function flowmind.start_run_internal(p_wf uuid, p_input jsonb, p_user uuid) returns uuid language plpgsql security definer set search_path = flowmind, public as $$
declare w record; rid uuid;
begin
  select * into w from workflows where id = p_wf;
  if w.id is null then raise exception 'Flujo no encontrado' using errcode = 'P0002'; end if;
  if jsonb_array_length(w.steps) = 0 then raise exception 'El flujo no tiene pasos' using errcode = '22023'; end if;
  insert into runs (org_id, workflow_id, workflow_name, steps, manual_minutes, input, started_by)
  values (w.org_id, w.id, w.name, w.steps, w.manual_minutes, coalesce(p_input, '{}'), p_user) returning id into rid;
  perform advance_run(rid);
  return rid;
end $$;
revoke execute on function flowmind.start_run_internal(uuid, jsonb, uuid) from public, anon, authenticated;
revoke execute on function flowmind.advance_run(uuid) from public, anon, authenticated;

-- ───────────────────────── Funciones para la app ─────────────────────────

create or replace function flowmind.create_organization(p_name text)
returns uuid language plpgsql security definer set search_path = flowmind, public as $$
declare o uuid; base text; s text; i integer := 0;
begin
  if auth.uid() is null then raise exception 'No has iniciado sesión' using errcode = '28000'; end if;
  base := trim(both '-' from regexp_replace(lower(translate(btrim(p_name), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')), '[^a-z0-9]+', '-', 'g'));
  if length(base) < 3 then base := 'empresa'; end if;
  base := left(base, 50); s := base;
  while exists (select 1 from organizations where slug = s) loop i := i + 1; s := base || '-' || i; end loop;
  insert into organizations (name, slug) values (btrim(p_name), s) returning id into o;
  insert into memberships (org_id, user_id, role) values (o, auth.uid(), 'admin');
  return o;
end $$;

create or replace function flowmind.update_organization(p_org uuid, p_name text, p_intake_open boolean)
returns void language plpgsql security definer set search_path = flowmind, public as $$
begin
  perform require_role(p_org, array['admin']);
  update organizations set name = btrim(p_name), intake_open = p_intake_open where id = p_org;
end $$;

create or replace function flowmind.add_member(p_org uuid, p_email text, p_role text)
returns void language plpgsql security definer set search_path = flowmind, public as $$
declare u uuid;
begin
  perform require_role(p_org, array['admin']);
  select id into u from auth.users where lower(email) = lower(btrim(p_email));
  if u is null then raise exception 'No existe una cuenta con ese correo. Pídele que se registre primero.' using errcode = 'P0002'; end if;
  insert into memberships (org_id, user_id, role) values (p_org, u, p_role) on conflict (org_id, user_id) do update set role = excluded.role;
end $$;

create or replace function flowmind.remove_member(p_org uuid, p_user uuid)
returns void language plpgsql security definer set search_path = flowmind, public as $$
begin
  perform require_role(p_org, array['admin']);
  if p_user = auth.uid() then raise exception 'No puedes quitarte a ti mismo' using errcode = '22023'; end if;
  delete from memberships where org_id = p_org and user_id = p_user;
end $$;

create or replace function flowmind.list_members(p_org uuid)
returns table (user_id uuid, email text, role text, created_at timestamptz)
language plpgsql stable security definer set search_path = flowmind, public as $$
begin
  perform require_role(p_org);
  return query select m.user_id, u.email::text, m.role, m.created_at from memberships m join auth.users u on u.id = m.user_id where m.org_id = p_org order by m.created_at;
end $$;

create or replace function flowmind.save_workflow(p_org uuid, p_id uuid, p_name text, p_description text, p_trigger text, p_active boolean, p_manual_minutes integer, p_steps jsonb)
returns uuid language plpgsql security definer set search_path = flowmind, public as $$
declare wid uuid;
begin
  perform require_role(p_org, array['admin']);
  if p_id is null then
    insert into workflows (org_id, name, description, trigger, active, manual_minutes, steps)
    values (p_org, btrim(p_name), coalesce(p_description, ''), p_trigger, p_active, p_manual_minutes, p_steps) returning id into wid;
  else
    update workflows set name = btrim(p_name), description = coalesce(p_description, ''), trigger = p_trigger, active = p_active,
      manual_minutes = p_manual_minutes, steps = p_steps, updated_at = now()
    where id = p_id and org_id = p_org returning id into wid;
    if wid is null then raise exception 'Flujo no encontrado' using errcode = 'P0002'; end if;
  end if;
  return wid;
end $$;

create or replace function flowmind.delete_workflow(p_org uuid, p_id uuid)
returns void language plpgsql security definer set search_path = flowmind, public as $$
begin
  perform require_role(p_org, array['admin']);
  delete from workflows where id = p_id and org_id = p_org;
end $$;

create or replace function flowmind.start_run(p_org uuid, p_workflow uuid, p_input jsonb)
returns uuid language plpgsql security definer set search_path = flowmind, public as $$
begin
  perform require_role(p_org);
  if not exists (select 1 from workflows where id = p_workflow and org_id = p_org) then raise exception 'Flujo no encontrado' using errcode = 'P0002'; end if;
  return start_run_internal(p_workflow, p_input, auth.uid());
end $$;

-- Completa una tarea o decide una aprobación, y el flujo sigue.
-- Aprobaciones: si el aprobador del paso es un correo, solo esa persona (o un administrador) decide.
create or replace function flowmind.resolve_item(p_org uuid, p_item uuid, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path = flowmind, public as $$
declare it record; me text; who text;
begin
  perform require_role(p_org);
  select * into it from items where id = p_item and org_id = p_org for update;
  if it.id is null then raise exception 'Pendiente no encontrado' using errcode = 'P0002'; end if;
  if it.status <> 'pendiente' then raise exception 'Este pendiente ya se resolvió' using errcode = '22023'; end if;
  select email into me from auth.users where id = auth.uid();
  if it.kind = 'aprobacion' and position('@' in it.assignee) > 0 and lower(it.assignee) <> lower(me) and not has_role(p_org, array['admin']) then
    raise exception 'Esta aprobación le corresponde a %', it.assignee using errcode = '42501';
  end if;
  who := coalesce(me, 'alguien');
  if it.kind = 'tarea' then
    update items set status = 'hecha', note = p_note, decided_by = auth.uid(), decided_at = now() where id = it.id;
    update run_log set status = 'ok', at = now(), text = format('%s: %s · hecha por %s', it.assignee, it.title, who), user_id = auth.uid()
      where run_id = it.run_id and step_id = it.step_id and status = 'esperando';
    update runs set status = 'ejecutando', cursor = cursor + 1 where id = it.run_id and status = 'esperando';
  elsif p_ok then
    update items set status = 'aprobada', note = p_note, decided_by = auth.uid(), decided_at = now() where id = it.id;
    update run_log set status = 'ok', at = now(), text = format('Aprobado por %s', who) || coalesce(' · ' || nullif(btrim(p_note), ''), ''), user_id = auth.uid()
      where run_id = it.run_id and step_id = it.step_id and status = 'esperando';
    update runs set status = 'ejecutando', cursor = cursor + 1 where id = it.run_id and status = 'esperando';
  else
    update items set status = 'rechazada', note = p_note, decided_by = auth.uid(), decided_at = now() where id = it.id;
    update run_log set status = 'rechazado', at = now(), text = format('Rechazado por %s', who) || coalesce(' · ' || nullif(btrim(p_note), ''), ''), user_id = auth.uid()
      where run_id = it.run_id and step_id = it.step_id and status = 'esperando';
    update runs set status = 'rechazado', finished_at = now() where id = it.run_id;
    return;
  end if;
  perform advance_run(it.run_id);
end $$;

create or replace function flowmind.stop_run(p_org uuid, p_run uuid)
returns void language plpgsql security definer set search_path = flowmind, public as $$
begin
  perform require_role(p_org);
  update runs set status = 'detenido', finished_at = now() where id = p_run and org_id = p_org and status in ('ejecutando', 'esperando');
  if not found then raise exception 'La ejecución ya terminó' using errcode = '22023'; end if;
  update items set status = 'cancelada' where run_id = p_run and status = 'pendiente';
  update run_log set status = 'omitido', text = text || ' · detenido' where run_id = p_run and status = 'esperando';
end $$;

-- Solicitud desde el formulario público de la empresa (sin sesión). Límite de 300 por día.
create or replace function flowmind.submit_request(p_slug text, p_name text, p_contact text, p_text text)
returns void language plpgsql security definer set search_path = flowmind, public as $$
declare o record;
begin
  select * into o from organizations where slug = lower(btrim(p_slug)) for update;
  if o.id is null or not o.intake_open then raise exception 'Este formulario no está disponible' using errcode = 'P0002'; end if;
  if length(btrim(coalesce(p_text, ''))) < 10 then raise exception 'Describe tu solicitud con un poco más de detalle' using errcode = '22023'; end if;
  if o.intake_day <> current_date then update organizations set intake_day = current_date, intake_count = 0 where id = o.id; o.intake_count := 0; end if;
  if o.intake_count >= 300 then raise exception 'Se alcanzó el límite de solicitudes de hoy. Inténtalo mañana.' using errcode = '53400'; end if;
  update organizations set intake_count = intake_count + 1 where id = o.id;
  insert into tickets (org_id, text, from_name, from_contact, channel) values (o.id, left(btrim(p_text), 2000), left(btrim(coalesce(p_name, '')), 120), left(btrim(coalesce(p_contact, '')), 160), 'Formulario');
end $$;

create or replace function flowmind.intake_info(p_slug text)
returns table (name text, open boolean) language sql stable security definer set search_path = flowmind, public as $$
  select name, intake_open from organizations where slug = lower(btrim(p_slug));
$$;

-- Registra una solicitud creada dentro de la app (ya clasificada en el navegador).
create or replace function flowmind.create_ticket(p_org uuid, p_text text, p_from text, p_channel text, p_label text, p_confidence numeric, p_priority text)
returns uuid language plpgsql security definer set search_path = flowmind, public as $$
declare tid uuid;
begin
  perform require_role(p_org);
  insert into tickets (org_id, text, from_name, channel) values (p_org, btrim(p_text), coalesce(nullif(btrim(p_from), ''), 'Interno'), coalesce(p_channel, 'Interno')) returning id into tid;
  perform classify_ticket(p_org, tid, p_label, p_confidence, p_priority);
  return tid;
end $$;

-- Guarda la clasificación de una solicitud nueva y, si hay un flujo activo de "nueva solicitud", lo inicia.
create or replace function flowmind.classify_ticket(p_org uuid, p_ticket uuid, p_label text, p_confidence numeric, p_priority text)
returns void language plpgsql security definer set search_path = flowmind, public as $$
declare t record; wf uuid; rid uuid;
begin
  perform require_role(p_org);
  update tickets set label = p_label, confidence = greatest(0, least(1, p_confidence)), priority = p_priority
    where id = p_ticket and org_id = p_org and label is null returning * into t;
  if t.id is null then return; end if;
  select id into wf from workflows where org_id = p_org and trigger = 'nueva_solicitud' and active and jsonb_array_length(steps) > 0 order by created_at limit 1;
  if wf is not null then
    rid := start_run_internal(wf, jsonb_build_object('texto', t.text, 'categoria', p_label, 'prioridad', p_priority, 'solicitante', t.from_name), auth.uid());
    update tickets set run_id = rid where id = t.id;
  end if;
end $$;

create or replace function flowmind.correct_ticket(p_org uuid, p_ticket uuid, p_label text)
returns void language plpgsql security definer set search_path = flowmind, public as $$
declare t record;
begin
  perform require_role(p_org);
  update tickets set label = p_label, corrected = true where id = p_ticket and org_id = p_org returning * into t;
  if t.id is null then raise exception 'Solicitud no encontrada' using errcode = 'P0002'; end if;
  insert into examples (org_id, text, label) values (p_org, t.text, p_label);
end $$;

create or replace function flowmind.set_ticket_status(p_org uuid, p_ticket uuid, p_status text)
returns void language plpgsql security definer set search_path = flowmind, public as $$
begin
  perform require_role(p_org);
  update tickets set status = p_status where id = p_ticket and org_id = p_org;
  if not found then raise exception 'Solicitud no encontrada' using errcode = 'P0002'; end if;
end $$;

revoke execute on all functions in schema flowmind from public, anon;
grant execute on all functions in schema flowmind to authenticated;
revoke execute on function flowmind.start_run_internal(uuid, jsonb, uuid) from authenticated;
revoke execute on function flowmind.advance_run(uuid) from authenticated;
grant execute on function flowmind.submit_request(text, text, text, text) to anon, authenticated;
grant execute on function flowmind.intake_info(text) to anon, authenticated;
