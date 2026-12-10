import { useEffect, useState } from 'react';
import {
  DISPLAY_TEXT_ANIMATION_IDS,
  DISPLAY_TEXT_PRESETS,
  displayTextPreset,
  isDisplayTextFontId,
  type Block,
  type DisplayTextAnimationId,
  type DisplayTextFontId,
  type DisplayTextPresetId,
} from '@pireel/studio-engine/composition';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pireel/ui/select';
import { t } from './i18n';
import { FontPicker } from './font-picker';

export { FontChoiceList, FontPicker, fontChoiceLabel } from './font-picker';

export type DisplayTextPatch = Partial<{
  text: string;
  preset: DisplayTextPresetId;
  animation: DisplayTextAnimationId;
  color: string;
  accentColor: string;
  fontSize: number;
  fontWeight: number;
  fontFamily: DisplayTextFontId;
  align: 'left' | 'center' | 'right';
}>;

interface DisplayTextPanelProps {
  block: Block;
  onPatch: (patch: DisplayTextPatch) => void;
  onPreset: (preset: DisplayTextPresetId, animation: DisplayTextAnimationId) => void;
}

const PREVIEW_STYLE: Record<DisplayTextPresetId, string> = {
  clean: 'font-sans font-extrabold tracking-[-0.04em] text-white',
  editorial: 'font-serif font-semibold italic tracking-[-0.03em] text-white',
  headline: 'font-sans font-black uppercase tracking-[-0.07em] text-white',
  outline: 'font-sans font-black tracking-[-0.05em] text-transparent [-webkit-text-stroke:1px_white]',
  marker: 'bg-[#FFD24D] px-1 font-sans font-black tracking-[-0.04em] text-[#101114]',
  label: 'bg-[#FF6B5F] px-1.5 py-0.5 font-sans font-extrabold uppercase tracking-[0.04em] text-white shadow-[3px_3px_0_rgba(0,0,0,0.3)]',
};

const TEXT_COLORS = ['#FFFFFF', '#F7F1E8', '#FFE27A', '#FF9C91', '#91C8FF', '#A7F3D0'];
const ACCENT_COLORS = ['#FFFFFF', '#FFD24D', '#FF6B5F', '#4D7CFE', '#37D6B0', '#B89CFF'];

function PresetGrid({
  active,
  onChoose,
}: {
  active: DisplayTextPresetId;
  onChoose: (preset: DisplayTextPresetId) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {DISPLAY_TEXT_PRESETS.map((preset) => {
        const selected = preset.id === active;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChoose(preset.id)}
            aria-pressed={selected}
            className={`group relative min-h-[72px] overflow-hidden rounded-md px-2.5 py-2 text-left transition-all ${
              selected
                ? 'bg-panel-2/35 ring-accent/60 shadow-sm ring-1'
                : 'bg-canvas/65 hover:bg-panel-2 hover:shadow-sm'
            }`}
          >
            <div className="flex h-8 items-center justify-center overflow-hidden rounded-sm bg-[#202126]">
              <span className={`text-[17px] leading-none ${PREVIEW_STYLE[preset.id]}`}>
                {t(`displayText.preview.${preset.id}`)}
              </span>
            </div>
            <div className={`mt-2 text-[11px] leading-none ${selected ? 'text-ink' : 'text-ink-3'}`}>
              {t(`displayText.preset.${preset.id}`)}
            </div>
            {selected && <span className="bg-accent absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full" />}
          </button>
        );
      })}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-ink-4 mb-2 text-[10px] font-medium tracking-[0.12em] uppercase">{children}</div>;
}

function ColorSwatches({
  label,
  colors,
  value,
  onPick,
  onCustomChange,
  onCustomCommit,
}: {
  label: string;
  colors: string[];
  value: string;
  onPick: (color: string) => void;
  onCustomChange: (color: string) => void;
  onCustomCommit: () => void;
}) {
  return (
    <div>
      <div className="text-ink-3 mb-2 text-[11px]">{label}</div>
      <div className="flex flex-wrap gap-2">
        {colors.map((color) => {
          const selected = value.toLowerCase() === color.toLowerCase();
          return (
            <button
              key={color}
              type="button"
              title={color}
              aria-label={`${label} ${color}`}
              aria-pressed={selected}
              onClick={() => onPick(color)}
              className={`h-7 w-7 rounded-md shadow-[inset_0_0_0_1px_rgba(127,127,127,0.2)] transition-transform hover:scale-110 ${selected ? 'ring-accent ring-2 ring-offset-2 ring-offset-panel' : ''}`}
              style={{ backgroundColor: color }}
            />
          );
        })}
        <label
          title={t('displayText.customColor')}
          className="relative h-7 w-7 cursor-pointer overflow-hidden rounded-md bg-[conic-gradient(#ff6b5f,#ffd24d,#37d6b0,#4d7cfe,#b89cff,#ff6b5f)] shadow-[inset_0_0_0_1px_rgba(127,127,127,0.2)] transition-transform hover:scale-110"
        >
          <input
            type="color"
            value={value}
            onChange={(event) => onCustomChange(event.target.value)}
            onBlur={onCustomCommit}
            aria-label={t('displayText.customColor')}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  );
}

const PANEL_SELECT = 'bg-canvas/70 text-ink h-8 border-0 px-2 text-[12px] shadow-none';

export function DisplayTextPanel({ block, onPatch, onPreset }: DisplayTextPanelProps) {
  const slots = block.slots;
  const preset = (typeof slots.preset === 'string' ? slots.preset : 'clean') as DisplayTextPresetId;
  const animation = (typeof slots.animation === 'string'
    ? slots.animation
    : displayTextPreset(preset).defaultAnimation) as DisplayTextAnimationId;
  const usesAccentColor = preset === 'editorial' || preset === 'marker' || preset === 'label'
    || animation === 'highlightPop' || animation === 'highlightBlock';
  const [textDraft, setTextDraft] = useState(String(slots.text ?? ''));
  const [colorDraft, setColorDraft] = useState(typeof slots.color === 'string' ? slots.color : '#FFFFFF');
  const [accentDraft, setAccentDraft] = useState(typeof slots.accentColor === 'string' ? slots.accentColor : '#FFD24D');
  const [fontSizeDraft, setFontSizeDraft] = useState(typeof slots.fontSize === 'number' ? slots.fontSize : 92);

  const selectedFontId = isDisplayTextFontId(slots.fontFamily) ? slots.fontFamily : 'preset';

  useEffect(() => {
    setTextDraft(String(slots.text ?? ''));
    setColorDraft(typeof slots.color === 'string' ? slots.color : '#FFFFFF');
    setAccentDraft(typeof slots.accentColor === 'string' ? slots.accentColor : '#FFD24D');
    setFontSizeDraft(typeof slots.fontSize === 'number' ? slots.fontSize : 92);
  }, [block.id, slots.text, slots.color, slots.accentColor, slots.fontSize]);

  return (
    <div data-block-selection-keep className="bg-panel flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="space-y-5">
          <section>
            <SectionLabel>{t('displayText.content')}</SectionLabel>
            <textarea
              value={textDraft}
              onChange={(event) => setTextDraft(event.target.value)}
              onBlur={() => textDraft !== slots.text && onPatch({ text: textDraft })}
              rows={3}
              className="bg-canvas/70 text-ink placeholder:text-ink-5 focus:ring-ink-4/40 w-full resize-none rounded-md px-2.5 py-2 text-[13px] leading-5 outline-none focus:ring-1"
              placeholder={t('displayText.textPlaceholder')}
            />
          </section>

          <section>
            <SectionLabel>{t('displayText.style')}</SectionLabel>
            <PresetGrid
              active={preset}
              onChoose={(next) => onPreset(next, displayTextPreset(next).defaultAnimation)}
            />
          </section>

          <section>
            <SectionLabel>{t('displayText.animation')}</SectionLabel>
            <Select value={animation} onValueChange={(value) => onPatch({ animation: value as DisplayTextAnimationId })}>
              <SelectTrigger aria-label={t('displayText.animation')} className={PANEL_SELECT}><SelectValue /></SelectTrigger>
              <SelectContent>
                {DISPLAY_TEXT_ANIMATION_IDS.map((id) => (
                  <SelectItem key={id} value={id} className="text-[12px]">{t(`displayText.animation.${id}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </section>

          <section>
            <SectionLabel>{t('displayText.typography')}</SectionLabel>
            <div className="bg-canvas/45 grid gap-4 rounded-lg p-3">
              <ColorSwatches
                label={t('displayText.textColor')}
                colors={TEXT_COLORS}
                value={colorDraft}
                onPick={(color) => { setColorDraft(color); onPatch({ color }); }}
                onCustomChange={setColorDraft}
                onCustomCommit={() => colorDraft !== slots.color && onPatch({ color: colorDraft })}
              />
              {usesAccentColor && (
                <ColorSwatches
                  label={t('displayText.accentColor')}
                  colors={ACCENT_COLORS}
                  value={accentDraft}
                  onPick={(accentColor) => { setAccentDraft(accentColor); onPatch({ accentColor }); }}
                  onCustomChange={setAccentDraft}
                  onCustomCommit={() => accentDraft !== slots.accentColor && onPatch({ accentColor: accentDraft })}
                />
              )}
            </div>

            <div className="mt-3">
              <span className="text-ink-3 mb-1.5 block text-[11px]">{t('displayText.fontFamily')}</span>
              <FontPicker
                value={selectedFontId}
                sampleText={String(slots.text ?? '')}
                onChoose={(fontFamily) => onPatch({ fontFamily })}
              />
            </div>

            <div className="bg-canvas/55 mt-3 rounded-lg px-2.5 py-2">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-ink-3 text-[11px]">{t('displayText.fontSize')}</span>
                <span className="text-ink font-mono text-[11px]">{fontSizeDraft}px</span>
              </div>
              <input
                type="range"
                min={24}
                max={180}
                step={2}
                value={fontSizeDraft}
                onChange={(event) => setFontSizeDraft(Number(event.target.value))}
                onPointerUp={() => fontSizeDraft !== slots.fontSize && onPatch({ fontSize: fontSizeDraft })}
                onKeyUp={() => fontSizeDraft !== slots.fontSize && onPatch({ fontSize: fontSizeDraft })}
                className="zoom-range w-full"
              />
            </div>

            <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
              <Select value={String(typeof slots.fontWeight === 'number' ? slots.fontWeight : 800)} onValueChange={(value) => onPatch({ fontWeight: Number(value) })}>
                <SelectTrigger aria-label={t('displayText.fontWeight')} className={PANEL_SELECT}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="400" className="text-[12px]">{t('displayText.weightRegular')}</SelectItem>
                  <SelectItem value="600" className="text-[12px]">{t('displayText.weightSemibold')}</SelectItem>
                  <SelectItem value="800" className="text-[12px]">{t('displayText.weightBold')}</SelectItem>
                  <SelectItem value="900" className="text-[12px]">{t('displayText.weightBlack')}</SelectItem>
                </SelectContent>
              </Select>
              <div className="bg-canvas/70 flex rounded-md p-0.5">
                {([
                  ['left', AlignLeft],
                  ['center', AlignCenter],
                  ['right', AlignRight],
                ] as const).map(([value, Icon]) => {
                  const active = (slots.align ?? 'center') === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => onPatch({ align: value })}
                      aria-label={t(`displayText.align.${value}`)}
                      aria-pressed={active}
                      className={`rounded p-1.5 ${active ? 'bg-panel-2/35 text-ink' : 'text-ink-4 hover:text-ink'}`}
                    >
                      <Icon size={13} />
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
