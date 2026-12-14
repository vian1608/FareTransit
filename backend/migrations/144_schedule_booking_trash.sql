-- Enable the bounded, retention-aware cleanup job once migration 143 is applied.
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('booking-trash-hourly', '0 * * * *', 'SELECT * FROM public.purge_expired_booking_trash(25);');
