-- Flujos de ejemplo para empezar: onboarding, enrutamiento de solicitudes, reembolsos y conciliación.
-- Se pueden editar o borrar. Solo funciona en una empresa sin flujos.
create or replace function flowmind.load_sample_data(p_org uuid)
returns void language plpgsql security definer set search_path = flowmind, public as $$
declare sys text[] := array['Google Workspace', 'Slack', 'Jira', 'GitHub', 'Nómina', 'TSS · alta', 'ARS · seguro médico', 'Control de acceso', 'Zoom', 'Notion', 'HubSpot', 'Inventario de equipo'];
  onboarding jsonb := '[]'; i integer;
begin
  perform require_role(p_org, array['admin']);
  if exists (select 1 from workflows where org_id = p_org) then raise exception 'La empresa ya tiene flujos' using errcode = '22023'; end if;

  for i in 1..array_length(sys, 1) loop
    onboarding := onboarding || jsonb_build_array(jsonb_build_object('id', 'on' || i, 'type', 'accion', 'system', sys[i], 'seconds', 1,
      'action', case sys[i] when 'Inventario de equipo' then 'Asignar laptop y accesorios a {nombre}' when 'TSS · alta' then 'Registrar novedad de ingreso de {nombre} en SUIRPLUS' else 'Crear cuenta para {nombre}' end));
  end loop;
  onboarding := onboarding || '[{"id":"on13","type":"notificar","channel":"Slack","to":"{jefe}","message":"{nombre} ya tiene todos sus accesos listos para su primer día."},
                               {"id":"on14","type":"notificar","channel":"WhatsApp","to":"{nombre}","message":"¡Bienvenida/o! Tus accesos llegan a tu correo nuevo."}]'::jsonb;

  insert into workflows (org_id, name, description, trigger, active, manual_minutes, steps) values
  (p_org, 'Onboarding de nuevo empleado', 'Lista de alta en 12 sistemas, asignación de equipo y aviso al jefe y al empleado.', 'formulario_alta', true, 960, onboarding),
  (p_org, 'Enrutamiento de solicitudes internas', 'Cada solicitud nueva se clasifica por área, se asigna al equipo correcto y las urgentes se escalan.', 'nueva_solicitud', true, 12,
   '[{"id":"rq1","type":"notificar","channel":"Correo","to":"{solicitante}","message":"Recibimos tu solicitud. La atiende el equipo de {categoria}."},
     {"id":"rq2","type":"accion","system":"Equipo de {categoria}","action":"Atender: {texto}","seconds":1},
     {"id":"rq3","type":"condicion","field":"prioridad","op":"=","value":"alta"},
     {"id":"rq4","type":"notificar","channel":"Slack","to":"#guardia-{categoria}","message":"Se resolvió una solicitud urgente: {texto}"}]'),
  (p_org, 'Aprobación de reembolsos', 'Los montos altos pasan por Dirección; después Finanzas aprueba y se programa el pago.', 'reembolso', true, 45,
   '[{"id":"rb1","type":"accion","system":"Contabilidad","action":"Validar el comprobante fiscal (NCF) de {concepto} en la DGII","seconds":1},
     {"id":"rb2","type":"condicion","field":"monto","op":">","value":"15000"},
     {"id":"rb3","type":"aprobacion","approver":"Dirección general","slaHours":4},
     {"id":"rb4","type":"aprobacion","approver":"Finanzas","slaHours":24},
     {"id":"rb5","type":"accion","system":"Tesorería","action":"Programar pago de RD${monto} a {empleado}","seconds":1},
     {"id":"rb6","type":"notificar","channel":"Correo","to":"{empleado}","message":"Tu reembolso de {concepto} por RD${monto} fue aprobado."}]'),
  (p_org, 'Conciliación bancaria diaria', 'Cruza los movimientos del banco con el ERP y manda las diferencias a Finanzas.', 'programado', false, 90,
   '[{"id":"cb1","type":"accion","system":"Tesorería","action":"Descargar movimientos del día anterior del banco","seconds":1},
     {"id":"cb2","type":"accion","system":"Contabilidad","action":"Cruzar movimientos con pólizas del ERP","seconds":2},
     {"id":"cb3","type":"notificar","channel":"Teams","to":"Finanzas","message":"Conciliación lista para revisión."}]');
end $$;

revoke execute on function flowmind.load_sample_data(uuid) from public, anon;
grant execute on function flowmind.load_sample_data(uuid) to authenticated;
