// Clasificador Naive Bayes multinomial entrenado en el navegador.
// Aprende de los ejemplos iniciales y de cada corrección que hace el usuario.
export type Category = 'TI' | 'RRHH' | 'Finanzas' | 'Compras' | 'Legal';
export const CATEGORIES: Category[] = ['TI', 'RRHH', 'Finanzas', 'Compras', 'Legal'];
export interface Example { text: string; label: Category }

const STOP = new Set('a al algo con de del el en es esta este hay la las lo los me mi mis necesito para por que se sin su sus tengo un una y o le les nos favor hola buen buenos dia dias gracias saludos ya ver hacer puedo pueden podrian como cuando'.split(' '));

export function tokenize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ')
    .split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.slice(0, 5));
}

export interface Model { counts: Record<Category, Record<string, number>>; totals: Record<Category, number>; docs: Record<Category, number>; vocab: Set<string>; n: number }

export function train(examples: Example[]): Model {
  const counts = Object.fromEntries(CATEGORIES.map(c => [c, {}])) as Model['counts'];
  const totals = Object.fromEntries(CATEGORIES.map(c => [c, 0])) as Model['totals'];
  const docs = Object.fromEntries(CATEGORIES.map(c => [c, 0])) as Model['docs'];
  const vocab = new Set<string>();
  for (const ex of examples) {
    docs[ex.label]++;
    for (const t of tokenize(ex.text)) { counts[ex.label][t] = (counts[ex.label][t] ?? 0) + 1; totals[ex.label]++; vocab.add(t); }
  }
  return { counts, totals, docs, vocab, n: examples.length };
}

export interface Prediction { label: Category; confidence: number; scores: { label: Category; p: number }[]; evidence: string[] }

export function predict(m: Model, text: string): Prediction {
  const toks = tokenize(text); const V = m.vocab.size || 1;
  const logs = CATEGORIES.map(c => {
    let lp = Math.log((m.docs[c] + 1) / (m.n + CATEGORIES.length));
    for (const t of toks) lp += Math.log(((m.counts[c][t] ?? 0) + 1) / (m.totals[c] + V));
    return { label: c, lp };
  });
  const max = Math.max(...logs.map(l => l.lp));
  const exps = logs.map(l => ({ label: l.label, e: Math.exp(l.lp - max) }));
  const sum = exps.reduce((a, b) => a + b.e, 0);
  const scores = exps.map(x => ({ label: x.label, p: x.e / sum })).sort((a, b) => b.p - a.p);
  const label = scores[0].label;
  // Palabras que más empujaron hacia la categoría elegida.
  const evidence = [...new Set(toks)].map(t => ({ t, w: Math.log(((m.counts[label][t] ?? 0) + 1) / (m.totals[label] + V)) - Math.log(CATEGORIES.filter(c => c !== label).reduce((a, c) => a + ((m.counts[c][t] ?? 0) + 1) / (m.totals[c] + V), 0) / 4) }))
    .filter(x => x.w > 0.4).sort((a, b) => b.w - a.w).slice(0, 4).map(x => x.t);
  return { label, confidence: scores[0].p, scores, evidence };
}

export function detectPriority(text: string): 'alta' | 'media' | 'baja' {
  const t = text.toLowerCase();
  if (/(urgente|caid|no funciona|bloquead|hoy mismo|inmediat|ca[ií]do|no puedo trabajar|cr[ií]tico|demanda|auditor[ií]a)/.test(t)) return 'alta';
  if (/(pronto|esta semana|cuando puedan|antes del|vence|plazo)/.test(t)) return 'media';
  return 'baja';
}

export const SEED_EXAMPLES: Example[] = [
  ['No puedo entrar al correo, me dice contraseña incorrecta', 'TI'], ['La VPN se desconecta cada cinco minutos', 'TI'], ['Necesito acceso a la carpeta compartida de ventas', 'TI'],
  ['Mi laptop no enciende desde esta mañana', 'TI'], ['Instalar Office en la computadora nueva de recepción', 'TI'], ['El sistema ERP está caído y no puedo facturar', 'TI'],
  ['La impresora del piso 3 no imprime', 'TI'], ['Restablecer contraseña de Salesforce', 'TI'], ['Crear usuario en Slack y Google Workspace para el nuevo ingreso', 'TI'],
  ['Me llega spam y un correo sospechoso pidiendo mis datos', 'TI'], ['El monitor parpadea y la pantalla se ve negra', 'TI'], ['Licencia de Adobe vencida', 'TI'],
  ['Solicito vacaciones del 20 al 27 de diciembre', 'RRHH'], ['¿Cuántos días de vacaciones me quedan este año?', 'RRHH'], ['No me llegó el recibo de nómina de la quincena', 'RRHH'],
  ['Quiero inscribir a mi esposa como dependiente en la ARS', 'RRHH'], ['Carta de trabajo para préstamo en el banco', 'RRHH'], ['Tenemos un nuevo ingreso el lunes en el área de ventas', 'RRHH'],
  ['Reportar licencia médica de tres días para la ARS', 'RRHH'], ['Cambio de horario por estudios', 'RRHH'], ['Duda sobre el pago de la regalía pascual', 'RRHH'],
  ['Baja de un colaborador que renunció el viernes', 'RRHH'], ['Inscripción al curso de capacitación de liderazgo', 'RRHH'], ['Evaluación de desempeño del trimestre', 'RRHH'],
  ['Reembolso de gastos de viaje a Santiago', 'Finanzas'], ['La factura del proveedor no coincide con la orden de compra', 'Finanzas'], ['Necesito el estado de cuenta del Banco Popular de noviembre', 'Finanzas'],
  ['Pago pendiente a proveedor vence el viernes', 'Finanzas'], ['Conciliación bancaria del mes no cuadra', 'Finanzas'], ['Solicitud de anticipo de viáticos', 'Finanzas'],
  ['Cliente pide complemento de pago de su factura', 'Finanzas'], ['Presupuesto del área para el próximo año', 'Finanzas'], ['Comprobación de gastos con tarjeta corporativa', 'Finanzas'],
  ['Declaración del ITBIS y retenciones del mes (IT-1)', 'Finanzas'], ['Nota de crédito por devolución de cliente', 'Finanzas'], ['Transferencia urgente a cuenta del proveedor', 'Finanzas'],
  ['Cotizar 10 sillas ergonómicas para la oficina', 'Compras'], ['Comprar tóner para las impresoras', 'Compras'], ['Necesitamos tres laptops para los nuevos ingresos', 'Compras'],
  ['Alta de nuevo proveedor de papelería', 'Compras'], ['Requisición de material de limpieza', 'Compras'], ['Comparar cotizaciones de servicio de mensajería', 'Compras'],
  ['Pedido de uniformes para el equipo de almacén', 'Compras'], ['Renovar contrato de servicio de café', 'Compras'], ['Compra de licencias adicionales de Zoom', 'Compras'],
  ['Orden de compra de repuestos para el montacargas', 'Compras'], ['Necesito revisar el contrato con el cliente antes de firmar', 'Legal'], ['Acuerdo de confidencialidad para nuevo proveedor', 'Legal'],
  ['Nos llegó una demanda laboral de un ex empleado', 'Legal'], ['Registro de marca ante ONAPI', 'Legal'], ['Revisión de la política de privacidad según la Ley 172-13', 'Legal'],
  ['Poder notarial para el representante legal', 'Legal'], ['Cláusula de penalización en el contrato de arrendamiento', 'Legal'], ['Requerimiento de la DGII con plazo de diez días', 'Legal'],
  ['Términos y condiciones de la nueva app', 'Legal'], ['Contrato de prestación de servicios con freelancer', 'Legal'], ['Actas de asamblea de accionistas', 'Legal'],
].map(([text, label]) => ({ text, label: label as Category }));


// Vocabulario del dominio: cada lista entra al entrenamiento como un ejemplo más de su área.
export const LEXICON: Example[] = ([
  ['TI', 'correo contraseña acceso usuario cuenta vpn red wifi internet laptop computadora equipo pantalla monitor impresora sistema servidor caído error software instalar licencia programa aplicación app login sesión bloqueado virus spam soporte técnico teclado mouse ratón office excel outlook teams zoom drive carpeta permisos respaldo backup actualización código verificación'],
  ['RRHH', 'vacaciones nómina volante recibo quincena sueldo salario regalía pascual bonificación licencia médica tss ars afp seguro médico dependiente prestaciones carta trabajo laboral ingreso contratación baja renuncia despido horario permiso capacitación curso evaluación desempeño colaborador empleado personal reclutamiento vacante entrevista cumpleaños uniforme credencial percepciones finiquito'],
  ['Finanzas', 'factura pago pagar reembolso gasto gastos viáticos anticipo banco bancario cuenta estado transferencia conciliación presupuesto contabilidad póliza impuesto iva retención cobranza cobro cliente proveedor saldo tarjeta corporativa comprobante ncf itbis it1 606 607 nota crédito tesorería flujo efectivo cheque depósito'],
  ['Compras', 'comprar compra cotizar cotización proveedor pedido requisición orden material suministro papelería tóner papel sillas mobiliario equipo adquisición precio precios comparar inventario almacén repuestos insumos licencias contrato servicio renovar entrega catálogo póliza seguro vehículos limpieza café botellones agua'],
  ['Legal', 'contrato contratos cláusula firma firmar abogado jurídico demanda juicio litigio confidencialidad acuerdo nda marca patente onapi notarial poder notario acta asamblea accionistas dgii notificación requerimiento multa sanción privacidad 172 términos condiciones arrendamiento cumplimiento normativa ley legal'],
] as [Category, string][]).flatMap(([label, text]) => [{ text, label }, { text, label }]);

export const INCOMING_POOL: string[] = [
  'Hola, el sistema de facturación no abre desde la mañana, es urgente porque tenemos cierre',
  'Quiero pedir vacaciones la última semana de enero',
  'Necesito cotizar 5 monitores de 27 pulgadas para diseño',
  'El proveedor nos mandó una factura duplicada, ¿la pagamos?',
  'Revisar contrato de confidencialidad con la agencia de marketing',
  'No me llega el código de verificación para entrar al correo',
  'Ingresa una nueva diseñadora el lunes, hay que preparar su equipo y accesos',
  'Reembolso de almuerzo con cliente en Punta Cana',
  'Llegó una notificación de la DGII, ¿quién la atiende?',
  'Se acabó el papel y el tóner en recepción',
  'Mi volante de pago trae un descuento que no reconozco',
  'Wifi de la sala de juntas muy lento, no puedo hacer videollamadas',
  'Necesito el certificado de la TSS con mis aportes',
  'Comparar precios de pólizas de seguro para los vehículos de la empresa',
  'El cliente quiere cambiar las condiciones del contrato de mantenimiento',
  'Transferencia al proveedor de logística vence hoy mismo',
];
