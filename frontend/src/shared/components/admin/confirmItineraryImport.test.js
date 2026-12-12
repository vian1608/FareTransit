import {confirmItineraryImport} from './confirmItineraryImport';

test('first confirmation locks immediately; repeated clicks do not import or close twice',async()=>{
 const lock={current:false},onClose=jest.fn(),onBusy=jest.fn(),onError=jest.fn();
 let resolve;const onImport=jest.fn(()=>new Promise(r=>{resolve=r;}));
 const args={lock,preview:{allSegments:[{}]},onImport,onClose,onBusy,onError};
 const first=confirmItineraryImport(args);
 expect(lock.current).toBe(true);expect(onBusy).toHaveBeenCalledWith(true);
 expect(await confirmItineraryImport(args)).toBe(false);
 expect(onImport).toHaveBeenCalledTimes(1);expect(onClose).not.toHaveBeenCalled();
 resolve({success:true});expect(await first).toBe(true);expect(onClose).toHaveBeenCalledTimes(1);expect(lock.current).toBe(false);expect(onBusy).toHaveBeenLastCalledWith(false);
});
test('failed or uncertain save retains preview, reports error, and unlocks',async()=>{
 const lock={current:false},onClose=jest.fn(),onBusy=jest.fn(),onError=jest.fn();
 const onImport=jest.fn().mockRejectedValue(new Error('Review the booking before retrying.'));
 expect(await confirmItineraryImport({lock,preview:{allSegments:[{}]},onImport,onClose,onBusy,onError})).toBe(false);
 expect(onClose).not.toHaveBeenCalled();expect(onError).toHaveBeenLastCalledWith('Review the booking before retrying.');expect(onBusy).toHaveBeenLastCalledWith(false);expect(lock.current).toBe(false);
});
test('create-booking synchronous import remains supported',async()=>{
 const onImport=jest.fn(),onClose=jest.fn();
 expect(await confirmItineraryImport({lock:{current:false},preview:{},onImport,onClose,onBusy:jest.fn(),onError:jest.fn()})).toBe(true);
 expect(onImport).toHaveBeenCalledTimes(1);expect(onClose).toHaveBeenCalledTimes(1);
});
