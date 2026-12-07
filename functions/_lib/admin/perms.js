// Who may do what in the dashboard. Every admin route is wrapped in route(perm, handler), so a
// route without a declared permission cannot exist (tests check every file under functions/api/admin).
import { fail, readJson } from '../http.js';

const isOwner = (u) => u.role === 'owner';
const isStaff = (u) => u.role === 'staff';

export const PERMISSIONS = {
  /** anyone signed in */
  any: () => true,
  owner: isOwner,
  /** products, prices, out of stock, photos, delivery areas, publish */
  products: (u) => isOwner(u) || (isStaff(u) && !!u.can_products),
  /** orders: see, change status, edit customer details, send to supplier (never Payment) */
  orders: (u) => isOwner(u) || (isStaff(u) && !!u.can_orders),
  /** the supplier's own page */
  supplier: (u) => u.role === 'supplier' && !!u.supplier_id,
};

export function can(user, perm) {
  return !!user && !!PERMISSIONS[perm]?.(user);
}

export function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    supplierId: u.supplier_id ?? null,
    can: Object.fromEntries(Object.keys(PERMISSIONS).map((p) => [p, can(u, p)])),
  };
}

/**
 * handler(ctx, user) -> Response. Refuses users without `perm`, turns unexpected errors into a
 * plain message (details go to the Cloudflare log, never to the browser).
 */
export function route(perm, handler) {
  if (!PERMISSIONS[perm]) throw new Error(`Unknown permission ${perm}`);
  const wrapped = async (ctx) => {
    const user = ctx.data?.user;
    if (!can(user, perm)) return fail('forbidden', 'You do not have access to this.', 403);
    try {
      return await handler(ctx, user);
    } catch (err) {
      console.error('admin route failed', ctx.request?.url, err);
      return fail('server_error', 'Something went wrong. Please try again.', 500);
    }
  };
  wrapped.perm = perm;
  return wrapped;
}

/** JSON body or a 400 response. */
export async function body(ctx, maxBytes = 64 * 1024) {
  const { body: b, error } = await readJson(ctx.request, maxBytes);
  if (error || !b || typeof b !== 'object' || Array.isArray(b)) return { response: fail('bad_request', error === 'too_large' ? 'That is too large.' : 'Could not read that.') };
  return { body: b };
}
