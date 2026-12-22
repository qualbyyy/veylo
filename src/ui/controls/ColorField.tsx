import { Pipette } from 'lucide-react';
import { HintTooltip } from '../HintTooltip';
import { HexColorRow } from './HexColorRow';

export interface DocumentSwatchItem {
  id: string;
  name: string;
  color: string;
}

const EMPTY_SWATCHES: readonly DocumentSwatchItem[] = [];

export function ColorField({
  label,
  value,
  onChange,
  documentSwatches = EMPTY_SWATCHES,
  onPickEyedropper,
  disabled,
}: {
  label?: string;
  value: string;
  onChange: (hex: string) => void;
  documentSwatches?: readonly DocumentSwatchItem[];
  onPickEyedropper?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <HexColorRow
          label={label}
          value={value}
          onChange={onChange}
          disabled={disabled}
          className="min-w-0 flex-1"
        />
        {onPickEyedropper && (
          <HintTooltip title="Пипетка" side="top">
            <button
              type="button"
              disabled={disabled}
              onClick={onPickEyedropper}
              aria-label="Пипетка"
              className="ui-press ui-focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <Pipette className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </HintTooltip>
        )}
      </div>
      {documentSwatches.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {documentSwatches.map((sw) => (
            <HintTooltip key={sw.id} title={sw.name} side="top">
              <button
                type="button"
                disabled={disabled}
                aria-label={sw.name}
                onClick={() => onChange(sw.color)}
                className="ui-focus-ring h-4 w-4 rounded-full transition-transform hover:scale-110"
                style={{ backgroundColor: sw.color }}
              />
            </HintTooltip>
          ))}
        </div>
      )}
    </div>
  );
}
