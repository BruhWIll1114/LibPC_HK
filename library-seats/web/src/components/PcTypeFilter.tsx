import { useEffect, useId, useRef, useState } from 'react';
import arrowForwardIos from '../assets/arrow-forward-ios.svg';
import { MESSAGES, type Locale } from '../i18n/translations';
import {
  ALL_PC_TYPES,
  DEFAULT_ADULT_PC_TYPES,
  PC_TYPES,
  isSamePcTypeSet,
  type PcTypeGroup,
  type PcTypeId,
} from '../utils/pcTypes';

const PC_TYPE_GROUPS: readonly PcTypeGroup[] = ['computer', 'av'];

interface PcTypeFilterProps {
  selectedTypes: ReadonlySet<PcTypeId>;
  locale: Locale;
  onToggleType: (id: PcTypeId) => void;
  onSelectTypes: (types: readonly PcTypeId[]) => void;
}

export function PcTypeFilter({
  selectedTypes,
  locale,
  onToggleType,
  onSelectTypes,
}: PcTypeFilterProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const groupHeadingBaseId = useId();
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

  const countText = t.pcTypeSelectedCount(selectedTypes.size, PC_TYPES.length);
  const isDefaultPreset = isSamePcTypeSet(selectedTypes, DEFAULT_ADULT_PC_TYPES);
  const isAllPreset = isSamePcTypeSet(selectedTypes, ALL_PC_TYPES);

  return (
    <div className="multiselect" ref={containerRef}>
      <button
        type="button"
        className={`filter-trigger ${open ? 'filter-trigger--open' : ''}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${t.pcTypeLabel} (${countText})`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="filter-trigger__text">{t.pcTypeLabel}</span>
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
        <div
          id={panelId}
          className="multiselect__panel"
          role="group"
          aria-label={t.pcTypeLabel}
        >
          <div className="multiselect__presets">
            <button
              type="button"
              className={`multiselect__preset-btn ${
                isDefaultPreset ? 'multiselect__preset-btn--active' : ''
              }`}
              aria-pressed={isDefaultPreset}
              onClick={() => onSelectTypes(DEFAULT_ADULT_PC_TYPES)}
            >
              {t.pcTypePresetDefault}
            </button>
            <button
              type="button"
              className={`multiselect__preset-btn ${
                isAllPreset ? 'multiselect__preset-btn--active' : ''
              }`}
              aria-pressed={isAllPreset}
              onClick={() => onSelectTypes(ALL_PC_TYPES)}
            >
              {t.pcTypeSelectAll}
            </button>
          </div>

          {PC_TYPE_GROUPS.map((group) => {
            const headingId = `${groupHeadingBaseId}-${group}`;
            const items = PC_TYPES.filter((item) => item.group === group);
            return (
              <div
                key={group}
                className="multiselect__group"
                role="group"
                aria-labelledby={headingId}
              >
                <div id={headingId} className="multiselect__group-heading">
                  {t.pcTypeGroups[group]}
                </div>
                <ul className="multiselect__list">
                  {items.map((pcType) => {
                    const checked = selectedTypes.has(pcType.id);
                    const info = t.pcTypes[pcType.id];
                    return (
                      <li key={pcType.id}>
                        <label className="multiselect__option">
                          <input
                            type="checkbox"
                            className="multiselect__checkbox"
                            checked={checked}
                            onChange={() => onToggleType(pcType.id)}
                          />
                          <span className="multiselect__option-text">
                            <span className="multiselect__option-label">
                              {info.label}
                            </span>
                            <span className="multiselect__option-desc">
                              {info.description}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
