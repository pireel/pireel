import { useId, type ReactNode } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pireel/ui/select';
import { Switch } from '@pireel/ui/switch';
import { SimpleMultiSelect } from '@pireel/ui/simple-multi-select';

export function SceneSelect<T extends string>({ label, ariaLabel = label, value, options, onChange, disabled = false, footer, portalOwner }: {
  label: string; ariaLabel?: string; value: T; options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void; disabled?: boolean;
  footer?: ReactNode;
  portalOwner?: string;
}) {
  return <div data-scene-select-scope={portalOwner} className="text-ink flex min-w-0 flex-wrap items-center justify-between gap-3 text-xs">
    <span>{label}</span>
    <Select disabled={disabled} value={value} onValueChange={value => onChange(value as T)}>
      <SelectTrigger aria-label={ariaLabel} className="border-line bg-bg h-8 w-48 max-w-full text-xs shadow-none hover:bg-panel-2"><SelectValue /></SelectTrigger>
      <SelectContent data-scene-select-owner={portalOwner} className={`studio-scope max-h-72 ${portalOwner ? 'z-[140]' : ''}`}>{options.map(option => <SelectItem key={option.value} value={option.value} disabled={option.disabled}>{option.label}</SelectItem>)}{footer && <div className="border-line mt-1 border-t pt-1">{footer}</div>}</SelectContent>
    </Select>
  </div>;
}

export function SceneMultiSelect<T extends string>({ label, ariaLabel = label, value, options, onToggle, disabled = false, separator = ', ' }: {
  label: string; ariaLabel?: string; value: readonly T[]; options: readonly { value: T; label: string }[];
  onToggle: (option: T, checked: boolean) => void; disabled?: boolean; separator?: string;
}) {
  return <div className="text-ink flex min-w-0 flex-wrap items-center justify-between gap-3 text-xs">
    <span>{label}</span>
    <SimpleMultiSelect ariaLabel={ariaLabel} value={value} options={options} onToggle={onToggle} disabled={disabled} separator={separator}
      className="border-line bg-bg h-8 w-48 max-w-full py-0 text-xs" contentClassName="studio-scope text-xs" />
  </div>;
}

export function sceneChoiceClass(selected: boolean) {
  return 'min-w-0 rounded-lg border transition focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 ' + (selected ? 'border-ink bg-panel text-ink' : 'border-line text-ink-3 hover:bg-panel');
}

export function SceneRange({ label, value, min, max, step = 1, unit = '', onChange, disabled = false }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void; disabled?: boolean;
}) {
  return <label className="text-ink flex min-w-0 flex-col gap-2 text-xs">
    <span className="flex justify-between gap-3">{label}<span aria-hidden="true" className="text-ink-3 shrink-0 tabular-nums">{value}{unit}</span></span>
    <input type="range" aria-label={label} aria-valuetext={`${value}${unit}`} min={Math.min(min, value)} max={Math.max(max, value)} step={step} value={value} disabled={disabled} onChange={event => onChange(Number(event.target.value))} className="w-full accent-[var(--color-accent)] disabled:opacity-50" />
  </label>;
}

export function SceneSwitch({ label, checked, onChange, description, disabled = false }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void; description?: ReactNode; disabled?: boolean;
}) {
  const id = useId();
  return <div className="text-ink text-xs leading-relaxed">
    <div className="flex min-w-0 items-center justify-between gap-3">
      <label htmlFor={id} className={'min-w-0 ' + (disabled ? 'opacity-50' : 'cursor-pointer')}>{label}</label>
      <Switch id={id} checked={checked} disabled={disabled} aria-describedby={description ? `${id}-note` : undefined} onCheckedChange={onChange} />
    </div>
    {description && <p id={`${id}-note`} className="text-ink-3 mt-1 text-xs">{description}</p>}
  </div>;
}

export function SceneColor({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="text-ink flex items-center justify-between gap-2 text-xs">{label}<input type="color" value={value} onChange={event => onChange(event.target.value)} className="border-line bg-panel h-7 w-9 shrink-0 cursor-pointer rounded border p-0.5" /></label>;
}
