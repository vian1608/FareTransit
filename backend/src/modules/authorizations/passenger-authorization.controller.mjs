import {captureCustomerDeviceEvidence} from './customer-device-evidence.mjs';
import passengerAuthorizationService from './passenger-authorization.service.mjs';
import logger from '../../config/logger.mjs';

export const passengerAuthorizationController = {
  getAuthorization: async (req, res, next) => {
    try {
      const { token } = req.params;
      if (!token) {
        return res.status(400).json({
          success: false,
          error: { code: 'BAD_REQUEST', message: 'Authorization token is required' }
        });
      }

      const payload = await passengerAuthorizationService.getAuthorizationByToken(token);
      const state = String(payload?.status || payload?.authorizationStatus || '').toLowerCase();
      if (state === 'superseded' || state === 'reauthorization_required') {
        return res.status(409).json({
          success: false,
          error: {
            code: 'AUTHORIZATION_SUPERSEDED',
            message: 'This booking was updated after this authorization link was issued. Please use the newest authorization request.'
          }
        });
      }

      return res.json({
        success: true,
        authorization: payload
      });
    } catch (error) {
      if (error.message === 'AUTHORIZATION_NOT_FOUND') {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Authorization link was not found or has been removed.' }
        });
      }
      if (error.message === 'AUTHORIZATION_EXPIRED') {
        return res.status(410).json({
          success: false,
          error: { code: 'EXPIRED', message: 'This authorization link has expired. A new authorization link will be sent.' }
        });
      }
      if (error.message === 'AUTHORIZATION_INVALIDATED_PRICE_CHANGE' || error.message === 'AUTHORIZATION_SUPERSEDED') {
        return res.status(409).json({ success: false, error: { code: 'AUTHORIZATION_SUPERSEDED', message: 'The reservation changed after this authorization was issued. Please use the latest authorization email.' } });
      }
      if (error.message === 'AUTHORIZATION_BOOKING_STATE_UNAVAILABLE') {
        return res.status(503).json({ success: false, error: { code: 'AUTHORIZATION_STATE_UNAVAILABLE', message: 'We could not verify the current reservation state. Please try again shortly.' } });
      }
      if (error.message === 'AUTHORIZATION_REVOKED') {
        return res.status(410).json({ success: false, error: { code: 'AUTHORIZATION_REVOKED', message: 'This authorization request was revoked. Contact FareTransit for a new request.' } });
      }
      if (error.message === 'AUTHORIZATION_DECLINED') {
        return res.status(409).json({ success: false, error: { code: 'AUTHORIZATION_DECLINED', message: 'This authorization request has already been declined.' } });
      }
      logger.error(`Error in getAuthorization controller: ${error.message}`);
      return next(error);
    }
  },

  acceptAuthorization: async (req, res, next) => {
    try {
      const { token, acceptedText, recoverOnly } = req.body;
      if (!token || (recoverOnly !== true && !acceptedText)) {
        return res.status(400).json({
          success: false,
          error: { code: 'BAD_REQUEST', message: 'Token and accepted authorization wording are required.' }
        });
      }

      // Vercel-supplied client IP only; no unverified forwarding or browser-supplied address.
      const deviceEvidence = captureCustomerDeviceEvidence(req);
      const clientIp = deviceEvidence?.ip || null;
      const userAgent = deviceEvidence?.userAgent || null;

      const result = await passengerAuthorizationService.acceptAuthorization({
        token,
        acceptedCheckboxText: acceptedText,
        recoverOnly: recoverOnly === true,
        clientIp,
        userAgent,
        deviceEvidence
      });

      return res.json(result);
    } catch (error) {
      if (error.message.includes('SUPERSEDED')) {
        return res.status(409).json({
          success: false,
          error: { code: 'AUTHORIZATION_SUPERSEDED', message: 'This booking changed after the authorization link was issued. Please use the newest authorization request.' }
        });
      }
      if (error.message === 'AUTHORIZATION_BOOKING_STATE_UNAVAILABLE') {
        return res.status(503).json({ success: false, error: { code: 'AUTHORIZATION_STATE_UNAVAILABLE', message: 'We could not verify the current reservation state. Please try again shortly.' } });
      }
      if (error.message === 'AUTHORIZATION_REVOKED' || error.message === 'AUTHORIZATION_DECLINED') {
        return res.status(409).json({ success: false, error: { code: error.message, message: 'This authorization request can no longer be used.' } });
      }
      if (error.message === 'AUTHORIZATION_NOT_FOUND') {
        return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Authorization link was not found.' } });
      }
      if (error.message.includes('ALREADY')) {
        return res.status(400).json({
          success: false,
          error: { code: 'ALREADY_ACCEPTED', message: 'This booking has already been authorized.' }
        });
      }
      if (error.message === 'AUTHORIZATION_EXPIRED') {
        return res.status(410).json({
          success: false,
          error: { code: 'EXPIRED', message: 'This authorization request has expired.' }
        });
      }
      logger.error(`Error accepting authorization: ${error.message}`);
      return next(error);
    }
  },

  getEvidenceExport: async (req, res, next) => {
    try {
      const { id } = req.params;
      res.setHeader('Cache-Control','private, no-store');
      const evidence = await passengerAuthorizationService.generateAuditEvidenceExport(id);
      if (!evidence) return res.status(404).json({success:false,error:{code:'EVIDENCE_NOT_FOUND',message:'No accepted authorization snapshot is available.'}});
      return res.json({
        success: true,
        evidence
      });
    } catch (error) {
      logger.error(`Error generating evidence export for booking ${req.params.id}: ${error.message}`);
      return next(error);
    }
  }
};

export default passengerAuthorizationController;
