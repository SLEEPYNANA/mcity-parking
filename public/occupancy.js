// Parking occupancy rules, shared by the browser (staff/admin) and the server (viewer summaries).
// Keep this file free of DOM access so server.mjs can load it unchanged.
(function (root) {
  const text = value => String(value || '').trim();
  const allocationKeys = ['resident', 'apartment', 'ownerName', 'ownerApartment', 'renterName', 'renterApartment', 'registration', 'carType', 'residentPhone', 'residentEmail', 'ownerPhone', 'ownerEmail', 'renterPhone', 'renterEmail', 'leasedBy', 'storageCages', 'notes'];
  const records = s => s.sourceRecords || [];

  function hasRecordedRego(s) { return Boolean(text(s.registration)) || records(s).some(r => Boolean(text(r.registration))); }
  function hasRecordedVehicle(s) { return !!s && (hasRecordedRego(s) || Boolean(text(s.carType)) || records(s).some(r => Boolean(text(r.carType)))); }
  function reservedCaseSpot(s, cases) { return !!s && (cases || []).some(c => c && c.stage !== 'Closed' && c.temporarySpot === s.number); }
  function hasAllocationDetails(s) { return !!s && [s, ...records(s)].some(r => allocationKeys.some(k => Boolean(text(r[k])))); }
  function isPotentiallyEmpty(s, cases) {
    if (!s || !hasAllocationDetails(s) || reservedCaseSpot(s, cases) || s.status === 'unavailable' || hasRecordedVehicle(s)) return false;
    return Boolean([s.apartment, s.resident, s.ownerApartment, s.ownerName, s.renterApartment, s.renterName].some(v => Boolean(text(v))) || s.status === 'assigned' || (s.building && records(s).length));
  }
  function isEmptySpot(s, cases) {
    if (!s || reservedCaseSpot(s, cases) || s.status === 'unavailable' || hasRecordedVehicle(s)) return false;
    if (!hasAllocationDetails(s)) return true;
    if (isPotentiallyEmpty(s, cases)) return false;
    return s.status === 'available' || s.rentalState === 'Available to rent';
  }
  // Privacy-safe summary for read-only viewers: booleans only, no names, contacts or vehicle details.
  function summarize(s, cases) {
    return {
      vehicle: hasRecordedVehicle(s),
      reserved: reservedCaseSpot(s, cases),
      potentiallyEmpty: isPotentiallyEmpty(s, cases),
      empty: isEmptySpot(s, cases),
    };
  }
  root.MCITY_OCCUPANCY = Object.freeze({hasRecordedRego, hasRecordedVehicle, reservedCaseSpot, hasAllocationDetails, isPotentiallyEmpty, isEmptySpot, summarize});
})(globalThis);
