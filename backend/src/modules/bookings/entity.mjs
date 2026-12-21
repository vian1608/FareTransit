// Stable directory key. Keep original document bytes in history.
export const companyId='FARETRANSIT';
export const companyName='FareTransit LLC';
export const isCompany=value=>/^fare\s*transit(?:\s*llc)?$/i.test(String(value??'').trim());
export const merchantFields=name=>isCompany(name)?{entityId:companyId,merchant:companyName}:{merchant:name};
