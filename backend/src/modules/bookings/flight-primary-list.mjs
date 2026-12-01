import supabase from '../../integrations/supabase/supabase.client.mjs';
import { resolvePrimaryPassengerName } from './primary-passenger.mjs';

// Resolve list names from current travellers; never return DOB or other traveller details in list DTOs.
export async function withCurrentFlightPrimary(rows = []) {
  const ids = [...new Set(rows.map(row => row.id).filter(Boolean))];
  if (!ids.length) return rows;
  const grouped = new Map();
  for (let offset = 0; offset < ids.length; offset += 50) {
    for (let page = 0; ; page += 1) {
      const { data, error } = await supabase.from('travellers')
        .select('id,booking_id,role,first_name,middle_name,last_name,date_of_birth,is_primary,passenger_sequence,created_at')
        .in('booking_id', ids.slice(offset, offset + 50)).order('id', { ascending: true }).range(page * 500, page * 500 + 499);
      if (error) throw error;
      for (const traveller of data || []) {
        const group = grouped.get(traveller.booking_id) || [];
        group.push(traveller);
        grouped.set(traveller.booking_id, group);
      }
      if ((data || []).length < 500) break;
    }
  }
  return rows.map(row => {
    const travellers = grouped.get(row.id);
    if (!travellers?.length) return row;
    const name = resolvePrimaryPassengerName({ passenger_name: row.passenger_name || row.customer_name, travellers });
    return { ...row, passenger_name: name, customer_name: name, customerName: name };
  });
}
