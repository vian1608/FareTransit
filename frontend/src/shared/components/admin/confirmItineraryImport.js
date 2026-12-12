// A synchronous lock prevents rapid clicks before React has rendered disabled controls.
export async function confirmItineraryImport({lock,preview,onImport,onClose,onBusy,onError}){
 if(lock.current)return false;
 lock.current=true;
 onBusy(true);
 onError('');
 try{
  await onImport(preview);
 }catch(error){
  onError(error?.message||'Itinerary import could not be confirmed. Review the booking before retrying.');
  return false;
 }finally{
  onBusy(false);
  // Keep the lock until the successful close or the failure settles.
  lock.current=false;
 }
 onClose();
 return true;
}
