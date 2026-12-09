import { createClient } from '@supabase/supabase-js';

// Datos del proyecto de Supabase (Settings › API). La clave "anon" es pública por diseño:
// la seguridad la ponen las reglas de la base de datos (RLS), no esta clave.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && key);
export const supabase = createClient(url || 'http://localhost:54321', key || 'missing-key', {
  db: { schema: 'flowmind' }, // cada app usa su propio schema: las tres pueden compartir un proyecto
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Traduce los errores de Supabase/PostgreSQL a un mensaje para la persona.
export function friendlyError(e: unknown): string {
  const err = e as { message?: string; code?: string; status?: number } | null;
  const msg = err?.message ?? String(e);
  if (/Invalid login credentials/i.test(msg)) return 'Correo o contraseña incorrectos.';
  if (/Email not confirmed/i.test(msg)) return 'Confirma tu correo: te enviamos un enlace al registrarte.';
  if (/User already registered/i.test(msg)) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  if (/Password should be at least/i.test(msg)) return 'La contraseña debe tener al menos 8 caracteres.';
  if (/duplicate key.*products_org_id_sku/i.test(msg)) return 'Ya existe un producto con ese SKU.';
  if (/duplicate key.*warehouses_org_id_name/i.test(msg)) return 'Ya existe un almacén con ese nombre.';
  if (/check constraint.*rnc/i.test(msg)) return 'El RNC debe tener 9 dígitos (o la cédula 11).';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.';
  return msg;
}
