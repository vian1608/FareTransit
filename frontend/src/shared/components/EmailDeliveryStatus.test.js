import {resolveEmailStatus} from './EmailDeliveryStatus';
test('acceptance does not imply delivery',()=>{expect(resolveEmailStatus('accepted').label).toBe('Sent');expect(resolveEmailStatus('delivered').label).toBe('Delivered');});
test('open detection does not hide failure or uncertainty',()=>{expect(resolveEmailStatus('engaged',1).label).toBe('Opened');expect(resolveEmailStatus('bounced',1).label).toBe('Bounced');expect(resolveEmailStatus('uncertain',2).label).toBe('Uncertain');expect(resolveEmailStatus('engaged',0).label).toBe('Engaged');});
test('unknown state fails closed',()=>{expect(resolveEmailStatus('unexpected').label).toBe('Unknown');});
