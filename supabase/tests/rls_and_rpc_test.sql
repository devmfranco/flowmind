-- Pruebas de seguridad y del motor de flujos. Se ejecutan con: bash supabase/tests/run.sh
\set ON_ERROR_STOP on
set search_path = flowmind, public;
reset role; set search_path = flowmind, public;
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'ana@empresa.do'),
  ('00000000-0000-0000-0000-00000000000b', 'beto@otra.do'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@empresa.do');
create temp table t_ctx (k text primary key, v text);
grant all on t_ctx to authenticated, anon;

create or replace function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(needle in sqlerrm) = 0 then raise exception 'Error inesperado: % (esperaba "%")', sqlerrm, needle; end if;
    return;
  end;
  raise exception 'Se esperaba un error "%" y no lo hubo: %', needle, sql;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into t_ctx select 'orgA', flowmind.create_organization('Distribuidora Ñandú SRL')::text;
select flowmind.load_sample_data((select v::uuid from t_ctx where k = 'orgA'));

do $$
declare o uuid := (select v::uuid from t_ctx where k = 'orgA'); wf uuid; rid uuid; n int; it uuid; st text;
begin
  assert (select slug from organizations where id = o) = 'distribuidora-nandu-srl', 'slug: ' || (select slug from organizations where id = o);
  select count(*) into n from workflows; assert n = 4, 'cuatro flujos de ejemplo';

  -- Reembolso alto: tarea → condición sí → 2 aprobaciones → tarea → notificación → completado
  select id into wf from workflows where trigger = 'reembolso';
  rid := flowmind.start_run(o, wf, '{"empleado":"Carlos","concepto":"Viaje a Santiago","monto":"RD$26,500"}');
  assert (select status from runs where id = rid) = 'esperando', 'espera la primera tarea';
  select id into it from items where run_id = rid and status = 'pendiente';
  assert (select kind from items where id = it) = 'tarea', 'primera es tarea';
  assert (select title from items where id = it) like '%Viaje a Santiago%', 'variables sustituidas';
  perform flowmind.resolve_item(o, it, true);
  select id into it from items where run_id = rid and status = 'pendiente';
  assert (select assignee from items where id = it) = 'Dirección general', 'pasa la condición y pide aprobación';
  perform flowmind.resolve_item(o, it, true, 'ok');
  select id into it from items where run_id = rid and status = 'pendiente';
  assert (select assignee from items where id = it) = 'Finanzas', 'segunda aprobación';
  perform flowmind.resolve_item(o, it, true);
  select id into it from items where run_id = rid and status = 'pendiente';
  perform flowmind.resolve_item(o, it, true);
  assert (select status from runs where id = rid) = 'completado', 'completado: ' || (select status from runs where id = rid);
  assert (select count(*) from run_log where run_id = rid) = 6, 'seis entradas en la bitácora';
  perform pg_temp.expect_error(format('select flowmind.resolve_item(%L, %L, true)', o, it), 'ya se resolvió');

  -- Reembolso bajo: la condición termina el flujo
  rid := flowmind.start_run(o, wf, '{"empleado":"Ana","concepto":"Taxi","monto":"800"}');
  perform flowmind.resolve_item(o, (select id from items where run_id = rid and status = 'pendiente'), true);
  assert (select status from runs where id = rid) = 'completado', 'monto bajo termina en la condición';
  assert exists (select 1 from run_log where run_id = rid and status = 'omitido'), 'registro de condición no cumplida';

  -- Rechazo detiene
  rid := flowmind.start_run(o, wf, '{"empleado":"Ana","concepto":"Hotel","monto":"50000"}');
  perform flowmind.resolve_item(o, (select id from items where run_id = rid and status = 'pendiente'), true);
  perform flowmind.resolve_item(o, (select id from items where run_id = rid and status = 'pendiente'), false, 'Sin factura');
  assert (select status from runs where id = rid) = 'rechazado', 'rechazado';

  -- Detener cancela pendientes
  rid := flowmind.start_run(o, wf, '{"empleado":"Ana","concepto":"Cena","monto":"20000"}');
  perform flowmind.stop_run(o, rid);
  assert not exists (select 1 from items where run_id = rid and status = 'pendiente'), 'pendientes cancelados';

  -- Editar el flujo no cambia una ejecución en curso
  rid := flowmind.start_run(o, wf, '{"empleado":"Ana","concepto":"Cena","monto":"20000"}');
  perform flowmind.save_workflow(o, wf, 'Reembolsos v2', '', 'reembolso', true, 45, '[]');
  assert jsonb_array_length((select steps from runs where id = rid)) = 6, 'la ejecución conserva sus pasos';
  perform pg_temp.expect_error(format('select flowmind.start_run(%L, %L, ''{}'')', o, wf), 'no tiene pasos');
  perform pg_temp.expect_error(format('select flowmind.save_workflow(%L, null, ''X flujo'', '''', ''reembolso'', true, 1, ''[{"type":"magia"}]'')', o), 'violates check constraint');

  -- Solicitud clasificada inicia el flujo de enrutamiento
  it := flowmind.create_ticket(o, 'La VPN no conecta y es urgente', 'Lucía', 'Interno', 'TI', 0.93, 'alta');
  assert (select run_id from tickets where id = it) is not null, 'la solicitud inició un flujo';
  rid := (select run_id from tickets where id = it);
  assert (select assignee from items where run_id = rid) = 'Equipo de TI', 'tarea para el equipo correcto: ' || (select assignee from items where run_id = rid);
  perform flowmind.correct_ticket(o, it, 'Compras');
  assert (select count(*) from examples) = 1, 'la corrección queda como ejemplo';

  -- Carla es miembro
  perform flowmind.add_member(o, 'carla@empresa.do', 'miembro');
end $$;

-- Formulario público sin sesión
reset role; set search_path = flowmind, public; set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$
declare slug text := 'distribuidora-nandu-srl';
begin
  assert (select open from flowmind.intake_info(slug)), 'formulario abierto';
  perform flowmind.submit_request(slug, 'Pedro', 'pedro@x.do', 'Necesito acceso a la carpeta de contratos');
  perform pg_temp.expect_error(format('select flowmind.submit_request(%L, '''', '''', ''hola'')', slug), 'más de detalle');
  perform pg_temp.expect_error('select flowmind.submit_request(''no-existe'', '''', '''', ''Necesito ayuda con algo'')', 'no está disponible');
  perform pg_temp.expect_error('select count(*) from flowmind.tickets', 'permission denied');
  perform pg_temp.expect_error('select flowmind.load_sample_data(gen_random_uuid())', 'permission denied');
end $$;
reset role; set search_path = flowmind, public;

-- Beto no ve nada de Ana
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
declare o uuid := (select v::uuid from t_ctx where k = 'orgA');
begin
  assert (select count(*) from workflows) = 0, 'Beto no ve flujos';
  assert (select count(*) from tickets) = 0, 'Beto no ve solicitudes';
  assert (select count(*) from items) = 0, 'Beto no ve pendientes';
  perform pg_temp.expect_error(format('select flowmind.start_run(%L, (select gen_random_uuid()), ''{}'')', o), 'No tienes permiso');
  perform pg_temp.expect_error(format('select flowmind.resolve_item(%L, gen_random_uuid(), true)', o), 'No tienes permiso');
  perform pg_temp.expect_error('update flowmind.runs set status = ''completado''', 'permission denied');
  perform pg_temp.expect_error('select flowmind.advance_run(gen_random_uuid())', 'permission denied');
end $$;

-- Carla (miembro): ve la solicitud del formulario, la clasifica, completa tareas, pero no edita flujos
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
declare o uuid := (select v::uuid from t_ctx where k = 'orgA'); t uuid;
begin
  select id into t from tickets where channel = 'Formulario' and label is null;
  assert t is not null, 'Carla ve la solicitud del formulario sin clasificar';
  perform flowmind.classify_ticket(o, t, 'Legal', 0.7, 'baja');
  assert (select run_id from tickets where id = t) is not null, 'clasificar inicia el flujo';
  perform flowmind.resolve_item(o, (select id from items where run_id = (select run_id from tickets where id = t)), true);
  assert (select status from runs where id = (select run_id from tickets where id = t)) = 'completado', 'prioridad baja: termina en la condición';
  perform pg_temp.expect_error(format('select flowmind.save_workflow(%L, null, ''Mío'', '''', ''reembolso'', true, 1, ''[]'')', o), 'No tienes permiso');
end $$;
reset role; set search_path = flowmind, public;
select 'OK: todas las pruebas pasaron' as resultado;
