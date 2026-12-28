import React, { useState, useEffect } from 'react';
import {parsePhoneNumberFromString} from 'libphonenumber-js/max';
import Select, { components } from 'react-select';
import { countries } from '../data/locations';
import './InternationalPhoneInput.css';

/* ── Custom Option: "United States  +1" (full name, dial right-aligned) ── */
const CountryOption = (props) => {
  const { data, isFocused, isSelected, innerProps } = props;
  return (
    <div
      {...innerProps}
      className={`phone-country-option ${isFocused ? 'focused' : ''} ${isSelected ? 'selected' : ''}`}
    >
      <span className="phone-country-name">{data.name}</span>
      <span className="phone-country-dial">{data.dialCode}</span>
    </div>
  );
};

/* ── Custom SingleValue: "+1" or "+1 United States" in closed state ── */
const CountrySingleValue = (props) => (
  <components.SingleValue {...props}>
    <span className="phone-selected-value">
      <span className="phone-selected-dial">{props.data.dialCode}</span>
    </span>
  </components.SingleValue>
);

/* ── Filter logic: search by full name OR dialing code ── */
const filterOption = (option, input) => {
  if (!input) return true;
  const q = input.toLowerCase();
  return (
    option.data.name.toLowerCase().includes(q) ||
    option.data.dialCode.includes(q)
  );
};

function InternationalPhoneInput({
  id,
  value,
  onChange,
  label,
  placeholder = 'Phone Number',
  required = false,
  disabled = false,
}) {
  const [selectedCountry, setSelectedCountry] = useState(
    countries.find((c) => c.code === 'US')
  );
  const [localNumber, setLocalNumber] = useState('');

  // Keep the country picker synchronized with restored checkout values.
  // Never add a second calling code to an international number pasted by a user.
  useEffect(() => {
    if(!String(value||'').startsWith('+'))return;
    const parsed=parsePhoneNumberFromString(value);
    const dial=parsed ? '+'+parsed.countryCallingCode : null;
    const match=parsed?.country
      ? countries.find(c=>c.code===parsed.country)
      : countries.find(c=>c.dialCode===dial);
    const chosen=selectedCountry?.dialCode===dial ? selectedCountry : match;
    if(chosen && chosen.code!==selectedCountry?.code)setSelectedCountry(chosen);
    if(parsed) {
      const national=parsed.nationalNumber||'';
      if(national!==localNumber)setLocalNumber(national);
    }
  }, [value]);

  const handleCountryChange = option => {
    if(!option)return;
    setSelectedCountry(option);
    const digits=String(localNumber||'').replace(/\D/g,'').replace(/^0+(?=\d)/,'');
    onChange(option.dialCode+digits, option.code);
  };

  const handleNumberChange = event => {
    const typed=String(event.target.value||'').trim();
    if(typed.startsWith('+')){
      const parsed=parsePhoneNumberFromString(typed);
      if(parsed){
        const chosen=countries.find(c=>c.code===parsed.country)
          || countries.find(c=>c.dialCode==='+'+parsed.countryCallingCode);
        if(chosen)setSelectedCountry(chosen);
        setLocalNumber(parsed.nationalNumber||'');
        onChange(parsed.number,chosen?.code||selectedCountry?.code);
        return;
      }
    }
    let digits=typed.replace(/\D/g,'').slice(0,15);
    // The national field is not another place to type the same calling code.
    if((selectedCountry?.code==='US'||selectedCountry?.code==='CA') &&
       digits.length===11 && digits.startsWith('1'))digits=digits.slice(1);
    setLocalNumber(digits);
    onChange((selectedCountry?.dialCode||'+1')+digits,selectedCountry?.code||'US');
  };

  /* Human-readable display per country */
  const formatLocalDisplay = (num, code) => {
    if ((code === 'US' || code === 'CA') && num.length <= 10) {
      if (num.length > 6) return `(${num.slice(0, 3)}) ${num.slice(3, 6)}-${num.slice(6, 10)}`;
      if (num.length > 3) return `(${num.slice(0, 3)}) ${num.slice(3)}`;
      if (num.length > 0) return `(${num}`;
    }
    return num.replace(/(\d{3,4})(?=\d)/g, '$1 ');
  };

  /* react-select custom styles */
  const selectStyles = {
    control: (base) => ({
      ...base,
      border: 'none',
      boxShadow: 'none',
      background: 'transparent',
      minHeight: '48px',
      cursor: 'pointer',
    }),
    valueContainer: (base) => ({
      ...base,
      padding: '0 6px 0 12px',
    }),
    singleValue: (base) => ({
      ...base,
      margin: 0,
    }),
    input: (base) => ({
      ...base,
      margin: 0,
      padding: 0,
      color: '#0f172a',
    }),
    dropdownIndicator: (base) => ({
      ...base,
      padding: '4px 6px 4px 0',
      color: '#64748b',
    }),
    indicatorSeparator: () => ({ display: 'none' }),
    menu: (base) => ({
      ...base,
      width: '320px',
      borderRadius: '10px',
      boxShadow: '0 10px 25px rgba(15,23,42,0.12)',
      border: '1px solid #e2e8f0',
      overflow: 'hidden',
    }),
    menuList: (base) => ({
      ...base,
      maxHeight: '260px',
    }),
    menuPortal: (base) => ({ ...base, zIndex: 9999 }),
  };

  return (
    <div className={`intl-phone-wrapper ${disabled ? 'disabled' : ''}`}>
      <div className="intl-phone-country">
        <Select
          aria-label="Country calling code"
          options={countries}
          value={selectedCountry}
          onChange={handleCountryChange}
          isDisabled={disabled}
          isSearchable
          filterOption={filterOption}
          getOptionLabel={(c) => c.name}
          getOptionValue={(c) => c.code}
          components={{ Option: CountryOption, SingleValue: CountrySingleValue }}
          styles={selectStyles}
          menuPortalTarget={document.body}
          menuPlacement="auto"
          placeholder="+1"
        />
      </div>
      <div className="intl-phone-divider" />
      <input
        id={id}
        type="tel"
        className="intl-phone-input"
        value={formatLocalDisplay(localNumber, selectedCountry?.code)}
        onChange={handleNumberChange}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        autoComplete="tel-national"
        aria-label={label || "Contact phone number"}
      />
    </div>
  );
}

export default InternationalPhoneInput;
