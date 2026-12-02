import React, { useId, useRef } from 'react';
import { parseDobInput, todayDate } from '../utils/adminBookingRules';

// Controlled display text is distinct from the canonical ISO date submitted to the API.
export default function AdminDobField({ value = '', rawValue, onChange, label = 'Date of Birth', required = false, errorMessage = '', disabled = false }) {
  const id = useId();
  const calendar = useRef(null);
  const state = parseDobInput(rawValue ?? value);
  const invalid = Boolean(errorMessage || (state.display && state.error));
  const apply = raw => {
    const parsed = parseDobInput(raw);
    onChange(parsed.iso, parsed.display);
  };
  return <div className="drawer-form-field ft-admin-dob">
    <label htmlFor={id}>{label}{required && <span className="required-marker"> *</span>}</label>
    <div className="ft-admin-dob-control">
      <input id={id} type="text" inputMode="numeric" autoComplete="off" placeholder="MM/DD/YYYY"
        value={state.display} maxLength={10} disabled={disabled} aria-required={required}
        aria-invalid={invalid} aria-describedby={id + '-hint'} onChange={e => {
          const raw = e.target.value;
          if (/[^\d/]/.test(raw)) return;
          // Deleting an inserted slash removes the preceding digit instead of trapping Backspace.
          const old = state.display;
          if (raw.length < old.length && raw.replace(/\D/g, '') === old.replace(/\D/g, '')) {
            const index = e.target.selectionStart ?? raw.length;
            apply(raw.slice(0, Math.max(0, index - 1)) + raw.slice(index));
          } else apply(raw);
        }} onPaste={e => {
          const raw = e.clipboardData.getData('text').trim();
          e.preventDefault();
          if (/^\d{4}-\d{2}-\d{2}$/.test(raw) || /^(?:\d{8}|\d{2}\/\d{2}\/\d{4})$/.test(raw)) apply(raw);
          else onChange('', raw.slice(0, 11));
        }} />
      {state.display && <button type="button" className="ft-dob-clear" disabled={disabled} aria-label="Clear date of birth" onClick={() => apply('')}>Clear</button>}
      <input ref={calendar} className="ft-dob-calendar" aria-label="Select date of birth from calendar" type="date" min="1900-01-01" max={todayDate()} value={state.iso} disabled={disabled} onChange={e => apply(e.target.value)} />
      <button type="button" className="ft-dob-icon" disabled={disabled} aria-label="Open date of birth calendar" onClick={() => {
        if (calendar.current?.showPicker) { try { calendar.current.showPicker(); return; } catch {} }
        calendar.current?.focus();
      }}><i className="fas fa-calendar-alt" aria-hidden="true" /></button>
    </div>
    <small id={id + '-hint'} className={invalid ? 'ft-field-error' : 'ft-field-hint'}>{errorMessage || (state.display && state.error) || 'MM/DD/YYYY · type or choose a date'}</small>
  </div>;
}
