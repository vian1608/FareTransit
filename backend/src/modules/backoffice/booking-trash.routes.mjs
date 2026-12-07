import express from 'express';
import supabase from '../../integrations/supabase/supabase.client.mjs';

export const bookingTrashEnabled = () => process.env.BOOKING_TRASH_ENABLED === 'true';
export const canManageBookingTrash = staff => Boolean(bookingTrashEnabled() &&
  staff && !staff.demoMode && !staff.employeePilot && (staff.legacyOwner || staff.role === 'owner'));

const router = express.Router();
const types = new Set(['FLIGHT', 'HOTEL', 'CAR']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const errors = {
  INVALID_REQUEST: [400, 'Invalid booking trash request.'],
  NOT_FOUND: [404, 'Booking not found.'],
  PROTECTED_BOOKING: [403, 'This booking is protected from deletion.'],
  LEGACY_DELETION: [409, 'This booking belongs to an older deletion workflow.'],
  EXPIRED: [409, 'The seven-day restoration period has expired.']
};
function fail(res, status, code, message) {
  return res.status(status).json({ success: false, error: { code, message } });
}
function ownerOnly(req, res, next) {
  if (!bookingTrashEnabled()) return fail(res, 404, 'TRASH_DISABLED', 'Booking trash is unavailable.');
  if (!canManageBookingTrash(req.staff)) return fail(res, 403, 'FORBIDDEN', 'Owner access is required.');
  return next();
}
router.get('/bookings/trash', ownerOnly, async (req, res, next) => {
  try {
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
      return fail(res, 400, 'INVALID_OFFSET', 'Invalid trash page.');
    const { data, error } = await supabase.rpc('list_booking_trash', { p_limit: 100, p_offset: offset });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (error) { return next(error); }
});
function transition(action) {
  return async (req, res, next) => {
    try {
      const type = String(req.params.type || '').toUpperCase();
      const id = req.params.id;
      if (!types.has(type) || !uuid.test(id))
        return fail(res, 400, 'INVALID_REQUEST', 'Invalid booking type or ID.');
      const { data, error } = await supabase.rpc('booking_trash_transition', {
        p_service_type: type, p_booking_id: id, p_action: action,
        p_actor: req.staff.email || req.staff.id || 'owner'
      });
      if (error) throw error;
      if (data?.code !== 'OK') {
        const known = errors[data?.code];
        return fail(res, known?.[0] || 500, known ? data.code : 'TRASH_FAILED',
          known?.[1] || 'Booking trash operation failed.');
      }
      return res.json({ success: true, data });
    } catch (error) { return next(error); }
  };
}
router.post('/bookings/trash/:type/:id', ownerOnly, transition('TRASH'));
router.post('/bookings/trash/:type/:id/restore', ownerOnly, transition('RESTORE'));
export default router;
