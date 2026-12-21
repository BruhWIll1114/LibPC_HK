import { useEffect, useId, useRef, useState } from 'react';
import arrowForwardIos from '../assets/arrow-forward-ios.svg';
import { MESSAGES, type Locale } from '../i18n/translations';

export interface DistrictSelectOption {
  value: string;
  label: string;
}

interface DistrictFilterProps {
  options: readonly DistrictSelectOption[];
  selectedValue: string;
  locale: Locale;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export function DistrictFilter({
  options,
  selectedValue,
  locale,
  disabled = false,
  onChange,
}: DistrictFilterProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const t = MESSAGES[locale];

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const selectedOption = selectedValue
    ? options.find((opt) => opt.value === selectedValue) ?? null
    : null;

  const buttonText = selectedOption
    ? selectedOption.label
    : t.districtButtonLabel;

  const isSelectedLongEn =
    locale === 'en' && selectedOption !== null && buttonText.length > 9;

  function handleSelect(value: string) {
    onChange(value);
    setOpen(false);
  }

  return (
    <div className="dropdown-filter" ref={containerRef}>
      <button
        type="button"
        className={[
          'filter-trigger',
          open ? 'filter-trigger--open' : '',
          isSelectedLongEn ? 'filter-trigger--compact-en' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${t.districtLabel}: ${selectedOption ? selectedOption.label : t.allDistricts}`}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="filter-trigger__text">{buttonText}</span>
        <span
          className={`filter-chevron ${open ? 'filter-chevron--up' : ''}`}
          aria-hidden="true"
        >
          <img
            src={arrowForwardIos}
            alt=""
            width={33}
            height={33}
            className="filter-chevron__img"
          />
        </span>
      </button>

      {open && (
        <ul
          id={listId}
          className="dropdown-panel"
          role="listbox"
          aria-label={t.districtLabel}
        >
          <li role="presentation">
            <button
              type="button"
              role="option"
              aria-selected={selectedValue === ''}
              className={`dropdown-panel__option ${
                selectedValue === '' ? 'dropdown-panel__option--selected' : ''
              }`}
              onClick={() => handleSelect('')}
            >
              {t.allDistricts}
            </button>
          </li>
          {options.map((district) => {
            const isSelected = selectedValue === district.value;
            return (
              <li key={district.value} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`dropdown-panel__option ${
                    isSelected ? 'dropdown-panel__option--selected' : ''
                  }`}
                  onClick={() => handleSelect(district.value)}
                >
                  {district.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
