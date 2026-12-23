import supabase from '../../integrations/supabase/supabase.client.mjs';
import express from 'express';
import adminController from './admin.controller.mjs';
import adminRepairController from './admin.repair.controller.mjs';
import adminDashboardV2Controller from './admin.dashboard-v2.controller.mjs';
import adminBackupController from './admin.backup.controller.mjs';
import adminBulkDeleteController from './admin.bulk-delete.controller.mjs';
import adminPassengerController from './admin.passenger.controller.mjs';
import adminBookingMutationController from './admin.booking-mutation.controller.mjs';
import adminEmailManualController from './admin.email-manual.controller.mjs';
import {listServiceEmails,serviceEmailDetail,refreshServiceEmail} from './admin.service-email-history.mjs';
import announcementRoutes from './admin.announcements.mjs';
import {previewManualEmail,sendManualEmail} from './admin.manual-email.mjs';
import {sendFeedbackEmail,previewFeedbackEmail} from './admin.feedback-email.mjs';
import {sendRefundEmail,previewRefundEmail} from './admin.refund-email.mjs';
import adminDemoController from './admin.demo.controller.mjs';
import adminAssistanceController from './admin.assistance.controller.mjs';
import voucherController from '../vouchers/voucher.controller.mjs';
import '../bookings/booking.repository.runtime-repair.mjs';
import '../bookings/booking.repository.egress-hardening.mjs';
import {getReservations,saveReservations,guardLegacyTicketing} from '../independent-tickets/reservation.repository.mjs';
import independentTicketRoutes from '../independent-tickets/ticket.routes.mjs';
import travelReminderRoutes from '../travel-reminders/reminder.routes.mjs';
import authenticate from '../../middleware/authenticate.mjs';
import authorize from '../../middleware/authorize.mjs';
import rateLimit from '../../middleware/rate-limit.mjs';

adminRepairController.bulkDeleteBookings = adminBulkDeleteController.bulkDeleteBookings;
adminRepairController.deleteBooking = adminBulkDeleteController.deleteBooking;

const router = express.Router();
if(process.env.VERCEL_ENV==='preview') router.get('/pdf-layout-test',async(req,res)=>{
 const result={};
 for(const [key,load] of [['old',()=>import('../authorizations/old-pdf.mjs')],['new',()=>import('../authorizations/authorization-pdf.service.mjs')]]){
 try{
 const mod=await load();
 const pdf=await mod.generateAuthorizationPdfBuffer({evidenceId:'sample',authorization_snapshot:{confirmation_code:'SAMPLE',authorized_amount:'1.00',currency:'USD',passenger_name:'Test García',consent_text:'Preview only',payment_splits:[{amount:'1.00',merchant_name:'Test'}]}});
 result[key]={bytes:pdf.length,pdf:pdf.slice(0,4).toString()==='%PDF'};
 }catch(e){result[key]={code:e.code,message:e.message.slice(0,130)}}
 }
 res.json(result);
});

// Block legacy direct booking operations on records managed by the new Trash
// lifecycle, including the old restore endpoint (which has no expiry check).
const trashUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function rejectManagedTrash(req, res, next) {
  if (process.env.BOOKING_TRASH_ENABLED !== 'true') return next();
  const value = String(req.params.id || req.params.identifier || '').trim();
  if (!value) return next();
  try {
    let q = supabase.from('bookings').select('id,trash_purge_at');
    q = trashUuid.test(value) ? q.eq('id', value) : q.eq('confirmation_code', value.toUpperCase());
    const { data, error } = await q.maybeSingle();
    if (error) throw error;
    if (data?.trash_purge_at) return res.status(409).json({
      success: false, error: { code: 'BOOKING_IN_TRASH', message: 'Restore this booking from the Trash page before opening or changing it.' }
    });
    return next();
  } catch (error) { return next(error); }
}

const loginRateLimiter = rateLimit({ windowMs: 60000, maxRequests: 5, message: 'Too many admin login attempts. Please try again later.' });
const adminReadRateLimiter = rateLimit({ windowMs: 60000, maxRequests: 120, message: 'Too many admin read requests. Please wait a minute.' });
const adminWriteRateLimiter = rateLimit({ windowMs: 60000, maxRequests: 60, message: 'Too many admin changes. Please wait a minute.' });

const feedbackRateLimiter = rateLimit({ windowMs: 60000, maxRequests: 10, message: 'Too many feedback email requests. Please wait a minute.' });
router.post('/feedback-email', adminWriteRateLimiter, authenticate, authorize(['admin']), feedbackRateLimiter, (req,res)=>sendFeedbackEmail(req,res));
router.get('/feedback-email/preview', adminReadRateLimiter, authenticate, authorize(['admin']), previewFeedbackEmail);
const manualEmailRateLimiter=rateLimit({windowMs:60000,maxRequests:5,message:'Too many manual email requests. Please wait a minute.'});
router.use('/announcements',adminReadRateLimiter,authenticate,announcementRoutes);
router.post('/manual-email/preview',adminReadRateLimiter,authenticate,authorize(['admin']),previewManualEmail);
router.post('/manual-email',adminWriteRateLimiter,authenticate,authorize(['admin']),manualEmailRateLimiter,(req,res)=>sendManualEmail(req,res));
router.get('/customer-service-emails/:kind', adminReadRateLimiter, authenticate, authorize(['admin']), listServiceEmails);
router.get('/customer-service-emails/:kind/:id', adminReadRateLimiter, authenticate, authorize(['admin']), serviceEmailDetail);
router.post('/customer-service-emails/:kind/:id/refresh', adminWriteRateLimiter, authenticate, authorize(['admin']), refreshServiceEmail);
const refundEmailRateLimiter = rateLimit({ windowMs: 60000, maxRequests: 10, message: 'Too many refund email requests. Please wait a minute.' });
router.post('/refund-email/preview', adminReadRateLimiter, authenticate, authorize(['admin']), previewRefundEmail);
router.post('/refund-email', adminWriteRateLimiter, authenticate, authorize(['admin']), refundEmailRateLimiter, (req,res)=>sendRefundEmail(req,res));

router.post('/login', loginRateLimiter, adminController.login);
router.post('/demo-login', loginRateLimiter, adminDemoController.merchantDemoLogin);

import passengerAuthorizationController from '../authorizations/passenger-authorization.controller.mjs';
import bookingController from '../bookings/booking.controller.mjs';

router.post('/demo-workflow/merchant-credentials', adminWriteRateLimiter, authenticate, authorize(['admin']), adminDemoController.resetMerchantTestCredentials);

router.get('/vouchers', adminReadRateLimiter, authenticate, authorize(['admin']), voucherController.listAdmin);
router.post('/vouchers', adminWriteRateLimiter, authenticate, authorize(['admin']), voucherController.createAdmin);
router.patch('/vouchers/:id', adminWriteRateLimiter, authenticate, authorize(['admin']), voucherController.updateAdmin);
router.get('/vouchers/:id/redemptions', adminReadRateLimiter, authenticate, authorize(['admin']), voucherController.redemptionsAdmin);

router.post('/bookings/export', adminWriteRateLimiter, authenticate, authorize(['admin']), adminBackupController.exportBookingsBulk);
router.post('/bookings/bulk-delete', adminWriteRateLimiter, authenticate, authorize(['admin']), adminRepairController.bulkDeleteBookings);
router.post('/bookings/import-backup', adminWriteRateLimiter, authenticate, authorize(['admin']), adminController.importBookingBackup);
router.post('/bookings/operational-flags', adminReadRateLimiter, authenticate, authorize(['admin']), adminAssistanceController.getOperationalFlags);

router.get('/bookings', adminReadRateLimiter, authenticate, authorize(['admin']), adminController.getBookings);
router.get('/bookings/by-request/:clientRequestId', adminReadRateLimiter, authenticate, authorize(['admin']), adminController.getBookingByClientRequestId);
router.post('/bookings', adminWriteRateLimiter, authenticate, authorize(['admin']), adminController.createBooking);
router.post('/bookings/:id/email-preview', adminReadRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, guardLegacyTicketing, adminController.emailPreview);
router.post('/bookings/:id/prepare-authorization-email', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, guardLegacyTicketing, (req,res,next)=>{req.prepareManualAuthorization=true;req.body={type:'authorization'};return adminController.emailPreview(req,res,next);});
router.post('/bookings/:id/email-manual-sent', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, guardLegacyTicketing, adminEmailManualController.markEmailManuallySent);
router.get('/bookings/:id/service-requests', adminReadRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminAssistanceController.getOperationalDetails);
router.patch('/bookings/:id/service-requests', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminAssistanceController.updateAssistance);
router.get('/bookings/:id', adminReadRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.getBookingDetail);
router.delete('/bookings/:id', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminRepairController.deleteBooking);

router.patch('/bookings/:id/status-notes', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminBookingMutationController.updateStatusNotes);
router.patch('/bookings/:id/status', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, bookingController.updateStatus);
router.patch('/bookings/:id/passenger-details', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminPassengerController.updatePassengerDetails);
router.patch('/bookings/:id/contact-details', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminBookingMutationController.updateContactDetails);
router.patch('/bookings/:id/itinerary', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminRepairController.updateItinerary);
router.patch('/bookings/:id/pricing', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminDashboardV2Controller.updatePricing);
router.patch('/bookings/:id/airline-details', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, guardLegacyTicketing, adminBookingMutationController.saveTicketDetails);
router.patch('/bookings/:id/authorization', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminBookingMutationController.updateAuthorizationSettings);
router.patch('/bookings/:id/authorization-settings', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminBookingMutationController.updateAuthorizationSettings);
router.patch('/bookings/:id/payment', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.updatePaymentAuthorization);
router.patch('/bookings/:id/payment-authorization', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.updatePaymentAuthorization);
router.patch('/bookings/:id/billing-reference', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.updateBillingDetails);
router.patch('/bookings/:id/billing-details', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.updateBillingDetails);
router.post('/itineraries/parse', adminWriteRateLimiter, authenticate, authorize(['admin']), adminController.parseItinerary);
router.post('/parse-itinerary', adminWriteRateLimiter, authenticate, authorize(['admin']), adminController.parseItinerary);
router.post('/bookings/:id/import-itinerary', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, bookingController.importItineraryText);
router.patch('/bookings/:id/ticket', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, guardLegacyTicketing, bookingController.updateTicket);
router.patch('/bookings/:id/notes', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, bookingController.updateNotes);
router.patch('/bookings/:id/restore', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.restoreBooking);

router.get('/bookings/:id/export', adminReadRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.exportBooking);
router.get('/bookings/:id/history', adminReadRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.getBookingHistory);
router.post('/bookings/:id/restore-snapshot', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.restoreFromSnapshot);

router.put('/bookings/:id/save-all', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.saveAllChanges);
router.put('/bookings/:id', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.updateBooking);
router.put('/bookings/:id/payment-splits', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminBookingMutationController.updatePaymentSplits);
router.patch('/bookings/:id/payment-splits', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminBookingMutationController.updatePaymentSplits);
router.get('/bookings/:id/ticket-reservations', adminReadRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, getReservations);
router.put('/bookings/:id/ticket-reservations', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, saveReservations);
router.put('/bookings/:id/ticket-details', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, guardLegacyTicketing, adminBookingMutationController.saveTicketDetails);
router.post('/bookings/:id/send-final-ticket', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, guardLegacyTicketing, adminController.sendFinalTicketEmail);
router.post('/bookings/:id/resend-admin-email', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.resendAdminAcknowledgement);
router.get('/bookings/:id/diagnostic', adminReadRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.getBookingDiagnosticData);
router.post('/bookings/:id/process-authorized', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.processAuthorizedBooking);

router.post('/bookings/:id/itinerary', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminRepairController.updateItinerary);
router.post('/bookings/:id/pricing', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminDashboardV2Controller.updatePricing);
router.post('/bookings/:identifier/pricing', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminDashboardV2Controller.updatePricing);
router.patch('/bookings/:identifier/pricing', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminDashboardV2Controller.updatePricing);
router.post('/bookings/:id/payment-action', adminWriteRateLimiter, authenticate, authorize(['admin']), rejectManagedTrash, adminController.handlePaymentAction);
router.get('/bookings/:id/authorization-evidence', adminReadRateLimiter, authenticate, authorize(['admin']), passengerAuthorizationController.getEvidenceExport);
router.get('/bookings/:id/authorization-pdf', adminReadRateLimiter, authenticate, authorize(['admin']), adminController.downloadAuthorizationPdf);
router.get('/stats', adminReadRateLimiter, authenticate, authorize(['admin']), adminController.getStats);
router.get('/analytics', adminReadRateLimiter, authenticate, authorize(['admin']), adminController.getAnalytics);
router.get('/abandoned-bookings', adminReadRateLimiter, authenticate, authorize(['admin']), adminController.getAbandonedBookings);

router.use('/independent-tickets/v1', adminReadRateLimiter, authenticate, independentTicketRoutes);
router.use('/travel-reminders', adminReadRateLimiter, authenticate, travelReminderRoutes);

export default router;
export { router as adminRouter };
