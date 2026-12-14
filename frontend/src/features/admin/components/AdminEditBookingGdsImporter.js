import React from 'react';
import AdminItineraryImportModal from '../../../shared/components/admin/AdminItineraryImportModal';
import { normalizeItineraryType } from '../../../shared/utils/itineraryArchitecture';

const collectImportedSegments = importData => {
  if (!importData) return [];
  if (Array.isArray(importData.allSegments) && importData.allSegments.length) {
    return importData.allSegments.map(segment => ({ ...segment }));
  }

  return [
    ...(importData.outboundSegments || []).map(segment => ({
      ...segment,
      journey_direction: 'outbound',
      direction: 'outbound',
      journey_index: 1,
      journey_role: 'OUTBOUND'
    })),
    ...(importData.returnSegments || []).map(segment => ({
      ...segment,
      journey_direction: 'return',
      direction: 'return',
      journey_index: 2,
      journey_role: 'RETURN'
    })),
    ...(importData.multiCityJourneys || []).map(segment => ({
      ...segment,
      journey_direction: 'multi_city',
      direction: 'multi_city',
      journey_index: Number(segment.journey_index || segment.journeyIndex || 1),
      journey_role: 'TRIP'
    }))
  ];
};

export default function AdminEditBookingGdsImporter({ isOpen, onClose, onApply }) {
  const handleConfirmImport = async importData => {
    const segments = collectImportedSegments(importData);
    if (!segments.length) throw new Error('No valid itinerary segments were produced. Review the GDS lines and try again.');
    if (typeof onApply !== 'function') throw new Error('Itinerary save is unavailable.');
    const itineraryType = normalizeItineraryType(importData?.itineraryType || importData?.tripType);
    const result = await Promise.resolve(onApply({
      segments,
      tripType: itineraryType,
      itineraryType,
      sourceText: null
    }));
    if (!result || result.success === false) throw new Error('Itinerary save could not be confirmed. Review the booking before retrying.');
    return result;
  };

  if (!isOpen) return null;

  return (
    <AdminItineraryImportModal
      isOpen={isOpen}
      onClose={onClose}
      onConfirmImport={handleConfirmImport}
      existingItineraryHasData={true}
    />
  );
}
