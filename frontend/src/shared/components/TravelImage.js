import React from 'react';

// A missing promotional image must not break navigation or show a broken icon.
export default function TravelImage({ src, fallback, alt = '', priority = false, decoding = 'async', ...props }) {
  return <img {...props} src={src} alt={alt} loading={priority ? 'eager' : 'lazy'}
    decoding={decoding} fetchPriority={priority ? 'high' : 'auto'}
    onError={(event) => {
      const image = event.currentTarget;
      if (fallback && image.dataset.fallbackApplied !== 'true') {
        image.dataset.fallbackApplied = 'true';
        image.src = fallback;
      } else {
        image.style.visibility = 'hidden';
      }
    }} />;
}
