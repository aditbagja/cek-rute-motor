import { useEffect, useRef } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { BANDUNG_CENTER } from '@/lib/storage';
import type { SavedPlace } from '@/types/commute';

interface PlaceInputProps {
  id: string;
  placeholder: string;
  onPlaceSelect: (place: SavedPlace) => void;
  onError?: (msg: string) => void;
}

/**
 * Imperatively mounts Google Maps Platform's modern PlaceAutocompleteElement (CF8).
 * Biased toward Bandung Raya so searches immediately surface local streets/landmarks.
 */
export function PlaceInput({ id, placeholder, onPlaceSelect, onError }: PlaceInputProps) {
  const placesLib = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onPlaceSelectRef = useRef(onPlaceSelect);
  const onErrorRef = useRef(onError);

  onPlaceSelectRef.current = onPlaceSelect;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!placesLib || !containerRef.current) return;

    const autocomplete = new placesLib.PlaceAutocompleteElement({
      includedRegionCodes: ['id'],
      requestedLanguage: 'id',
      requestedRegion: 'id',
      locationBias: {
        center: BANDUNG_CENTER,
        radius: 25000,
      },
      placeholder,
      internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
    });
    autocomplete.id = id;

    const handleSelect = (event: Event) => {
      const selectEvent = event as google.maps.places.PlacePredictionSelectEvent;
      const prediction = selectEvent.placePrediction;
      if (!prediction) return;

      const place = prediction.toPlace();
      void place
        .fetchFields({
          fields: ['location', 'displayName', 'formattedAddress'],
        })
        .then(() => {
          if (!place.location) {
            onErrorRef.current?.('Lokasi terpilih tidak memiliki koordinat.');
            return;
          }
          onPlaceSelectRef.current({
            label: place.displayName || place.formattedAddress || 'Lokasi Bandung',
            address: place.formattedAddress || place.displayName || '',
            location: {
              lat: place.location.lat(),
              lng: place.location.lng(),
            },
          });
        })
        .catch(() => {
          onErrorRef.current?.('Gagal mengambil detail lokasi dari Places API.');
        });
    };

    const handleError = () => {
      onErrorRef.current?.('Autocomplete tempat mengalami kendala atau batas kuota.');
    };

    autocomplete.addEventListener('gmp-select', handleSelect);
    autocomplete.addEventListener('gmp-error', handleError);
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(autocomplete);

    return () => {
      autocomplete.removeEventListener('gmp-select', handleSelect);
      autocomplete.removeEventListener('gmp-error', handleError);
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [placesLib, id, placeholder]);

  return (
    <div
      ref={containerRef}
      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-1 py-0.5 shadow-2xs focus-within:outline-2 focus-within:outline-blue-600"
    />
  );
}
