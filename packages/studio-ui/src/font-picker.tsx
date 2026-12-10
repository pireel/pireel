import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Loader2, Search, Upload, X } from 'lucide-react';
import {
  DISPLAY_TEXT_FONT_IDS,
  displayTextLocalFontFamily,
  isDisplayTextFontId,
  localDisplayTextFontId,
  type DisplayTextFontId,
} from '@pireel/studio-engine/display-text-presets';
import { FEATURED_GOOGLE_FONTS, WEB_FONTS, userFontCssFamily, userFontFontId, userFontIdOf, userFontLabel, webFontFontId, webFontIdOf } from '@pireel/studio-engine/font-library';
import { googleFontFontId, googleFontRowOf, googleFontsForScripts, type GoogleFontRow } from '@pireel/studio-engine/google-fonts';
import type { ComputerFont, SavedFont } from '@pireel/studio-engine/providers';
import { confirm } from '@pireel/ui/confirm';
import { toast } from '@pireel/ui/toast';
import { localized, studioLocale, t } from './i18n';
import { ensureFontStylesheet, ensureGoogleFontPreview, loadFont } from './web-fonts';
import type { FontPreview } from './font-previews';
import { adoptComputerFont, FontUploadError, fontUploadsAvailable, removeUserFont, uploadUserFont, useComputerFonts, useUserFonts } from './user-fonts';

const FONT_FILE_TYPES = '.ttf,.otf,.woff,.woff2,.ttc,font/ttf,font/otf,font/woff,font/woff2,font/collection';

let fontPreviewsCache: Readonly<Record<string, FontPreview>> | null = null;

export function fontChoiceLabel(value: DisplayTextFontId): string {
  const webId = webFontIdOf(value);
  if (webId) return localized(WEB_FONTS.find((candidate) => candidate.id === webId)!.label);
  const google = googleFontRowOf(value);
  if (google) return google.f;
  const own = userFontIdOf(value);
  if (own) return userFontLabel(value) ?? t('displayText.myFont');
  const selectedFamily = displayTextLocalFontFamily(value);
  const builtin = (DISPLAY_TEXT_FONT_IDS as readonly string[]).includes(value) ? value : null;
  return builtin ? t(`displayText.font.${builtin}`) : selectedFamily ?? t('displayText.font.preset');
}

function fontFamilyOf(value: DisplayTextFontId): string | null {
  const webId = webFontIdOf(value);
  if (webId) return WEB_FONTS.find((font) => font.id === webId)!.family;
  const own = userFontIdOf(value);
  if (own) return userFontCssFamily(own);
  return googleFontRowOf(value)?.f ?? displayTextLocalFontFamily(value);
}

const rowClass = (selected: boolean) => `group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] ${selected ? 'bg-panel-2/35 text-ink' : 'text-ink-3 hover:bg-panel-2/20 hover:text-ink'}`;

function RowEnd({ selected, loading }: { selected: boolean; loading: boolean }) {
  if (loading) return <Loader2 size={12} className="text-ink-4 shrink-0 animate-spin" aria-label={t('displayText.fontLoading')} />;
  return selected ? <Check size={12} className="text-accent-ink shrink-0" /> : null;
}

function GoogleFontOption({ row, selected, loading, onChoose }: { row: GoogleFontRow; selected: boolean; loading: boolean; onChoose: (id: DisplayTextFontId) => void }) {
  useEffect(() => { ensureGoogleFontPreview(row.f); }, [row.f]);
  return (
    <button type="button" role="option" aria-selected={selected} aria-label={row.f} title={row.f} onClick={() => onChoose(googleFontFontId(row))} className={rowClass(selected)}>
      <span className="min-w-0 flex-1 truncate" style={{ fontFamily: `"${row.f}", sans-serif` }}>{row.f}</span>
      <RowEnd selected={selected} loading={loading} />
    </button>
  );
}

function MyFontOption({ font, selected, loading, onChoose }: { font: SavedFont; selected: boolean; loading: boolean; onChoose: (id: DisplayTextFontId) => void }) {
  const remove = async () => {
    const ok = await confirm({ title: t('displayText.removeFontTitle', { name: font.label }), description: t('displayText.removeFontBody'), confirmLabel: t('displayText.removeFont'), tone: 'danger' });
    if (!ok) return;
    try {
      await removeUserFont(font.id);
    } catch {
      toast.error(t('displayText.removeFontFailed'));
    }
  };
  return (
    <div className={rowClass(selected)}>
      <button type="button" role="option" aria-selected={selected} aria-label={font.label} title={font.label} onClick={() => onChoose(userFontFontId(font.id))} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        {font.preview ? (
          <span
            aria-hidden="true"
            className="block h-4 min-w-0 max-w-full shrink bg-current"
            style={{ width: '100%', maskImage: `url(${font.preview})`, WebkitMaskImage: `url(${font.preview})`, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'left center', WebkitMaskPosition: 'left center' }}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate">{font.label}</span>
        )}
      </button>
      <RowEnd selected={selected} loading={loading} />
      <button type="button" aria-label={t('displayText.removeFontTitle', { name: font.label })} onClick={() => void remove()} className="text-ink-4 hover:text-ink hidden shrink-0 group-hover:block">
        <X size={12} />
      </button>
    </div>
  );
}

function GroupLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-ink-4 flex items-center px-2 pb-1 pt-2 text-[9px] tracking-[0.1em] uppercase">
      <span className="flex-1">{children}</span>
      {action}
    </div>
  );
}

function localeScriptBits(zh: boolean): number {
  return zh ? 2 | 4 : 1;
}

function computerFamilies(fonts: readonly ComputerFont[]): ComputerFont[] {
  const byFamily = new Map<string, ComputerFont>();
  for (const font of fonts) {
    const known = byFamily.get(font.family);
    const score = (candidate: ComputerFont) => (candidate.italic ? 1000 : 0) + Math.abs(candidate.weight - 400);
    if (!known || score(font) < score(known)) byFamily.set(font.family, font);
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...byFamily.values()].sort((a, b) => collator.compare(a.family, b.family));
}

export function FontChoiceList({ value, onChoose, autoFocus, loadingFont }: {
  value: DisplayTextFontId;
  onChoose: (font: DisplayTextFontId) => void;
  autoFocus?: boolean;
  loadingFont?: string | null;
}) {
  const [query, setQuery] = useState('');
  const [previews, setPreviews] = useState<Readonly<Record<string, FontPreview>> | null>(fontPreviewsCache);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const mine = useUserFonts();
  const computer = useComputerFonts();
  useEffect(() => {
    if (previews) return;
    let alive = true;
    void import('./font-previews').then((module) => {
      fontPreviewsCache = module.FONT_PREVIEWS;
      if (alive) setPreviews(module.FONT_PREVIEWS);
    }).catch(() => {});
    return () => { alive = false; };
  }, [previews]);

  const upload = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const font = await uploadUserFont({ bytes: new Uint8Array(await file.arrayBuffer()), fileName: file.name });
      onChoose(userFontFontId(font.id));
    } catch (error) {
      const code = error instanceof FontUploadError ? error.code : 'failed';
      toast.error(t(code === 'not_a_font' ? 'displayText.uploadFontNotFont' : code === 'too_large' ? 'displayText.uploadFontTooLarge' : 'displayText.uploadFontFailed'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const zh = studioLocale().toLowerCase().startsWith('zh');
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matches = (...labels: string[]) => !normalizedQuery || labels.some((label) => label.toLocaleLowerCase().includes(normalizedQuery));
  const builtins = DISPLAY_TEXT_FONT_IDS.filter((id) => matches(t(`displayText.font.${id}`)));
  const webFonts = WEB_FONTS.filter((font) => matches(localized(font.label), font.family));
  const myFonts = mine.filter((font) => matches(font.label, font.family));
  const computerRows = computerFamilies(computer).filter((font) => matches(font.localizedFamily ?? '', font.family));
  const featured = FEATURED_GOOGLE_FONTS.map((family) => googleFontRowOf(`google:${family}`)).filter((row): row is GoogleFontRow => row !== null);
  const popular = googleFontsForScripts(localeScriptBits(zh), '', zh ? 12 : 24).filter((row) => !FEATURED_GOOGLE_FONTS.includes(row.f));
  const googleRows = normalizedQuery ? googleFontsForScripts(1 | 2 | 4 | 8 | 16, normalizedQuery, 30) : [...featured, ...popular];
  const selectedGoogle = googleFontRowOf(value);
  const google = selectedGoogle && !googleRows.some((row) => row.f === selectedGoogle.f) && matches(selectedGoogle.f) ? [selectedGoogle, ...googleRows] : googleRows;
  const groupOrder: Array<'mine' | 'web' | 'google' | 'builtin' | 'computer'> = zh
    ? ['mine', 'web', 'builtin', 'google', 'computer']
    : ['mine', 'google', 'builtin', 'computer', 'web'];
  const uploadsOn = fontUploadsAvailable();

  const fontRow = (id: DisplayTextFontId, label: string, family?: string, preview?: FontPreview) => {
    const selected = id === value;
    const loading = loadingFont != null && id === loadingFont;
    return (
      <button key={id} type="button" role="option" aria-selected={selected} aria-label={label} title={label} onClick={() => onChoose(id)} className={rowClass(selected)}>
        {preview ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <svg viewBox={preview.viewBox} preserveAspectRatio="xMinYMid meet" aria-hidden="true" className="h-4 w-auto max-w-full shrink fill-current">
              <path d={preview.d} />
            </svg>
            {label !== preview.text && <span className="text-ink-4 truncate text-[10px]">{label}</span>}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate" style={family ? { fontFamily: `"${family}", sans-serif` } : undefined}>{label}</span>
        )}
        <RowEnd selected={selected} loading={loading} />
      </button>
    );
  };

  const uploadAction = uploadsOn ? (
    <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="text-ink-3 hover:text-ink inline-flex items-center gap-1 normal-case tracking-normal disabled:opacity-60">
      {uploading ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
      <span className="text-[10px]">{t('displayText.uploadFont')}</span>
    </button>
  ) : null;

  return (
    <>
      <div className="p-2 pb-1">
        <label className="bg-panel/70 flex h-8 items-center gap-2 rounded-md px-2">
          <Search size={12} className="text-ink-4" />
          <input value={query} autoFocus={autoFocus} onChange={(event) => setQuery(event.target.value)} placeholder={t('displayText.searchFonts')} className="text-ink placeholder:text-ink-5 min-w-0 flex-1 bg-transparent text-[11px] outline-none" />
        </label>
        {uploadsOn && <input ref={fileRef} type="file" accept={FONT_FILE_TYPES} className="hidden" aria-label={t('displayText.uploadFont')} onChange={(event) => void upload(event.target.files)} />}
      </div>

      <div role="listbox" aria-label={t('displayText.fontFamily')} className="max-h-64 overflow-y-auto px-2 pb-2">
        {groupOrder.map((group) => {
          if (group === 'mine' && (myFonts.length > 0 || (uploadsOn && !normalizedQuery))) return (
            <div key={group}>
              <GroupLabel action={uploadAction}>{t('displayText.myFonts')}</GroupLabel>
              {myFonts.map((font) => <MyFontOption key={font.id} font={font} selected={userFontFontId(font.id) === value} loading={loadingFont === userFontFontId(font.id)} onChoose={onChoose} />)}
            </div>
          );
          if (group === 'web' && webFonts.length > 0) return (
            <div key={group}>
              <GroupLabel>{t('displayText.webFonts')}</GroupLabel>
              {webFonts.map((font) => fontRow(webFontFontId(font), localized(font.label), undefined, previews?.[font.id]))}
            </div>
          );
          if (group === 'google' && google.length > 0) return (
            <div key={group}>
              <GroupLabel>{t('displayText.googleFonts')}</GroupLabel>
              {google.map((row) => {
                const id = googleFontFontId(row);
                return <GoogleFontOption key={id} row={row} selected={id === value} loading={loadingFont === id} onChoose={onChoose} />;
              })}
            </div>
          );
          if (group === 'builtin' && builtins.length > 0) return (
            <div key={group}>
              <GroupLabel>{t('displayText.builtInFonts')}</GroupLabel>
              {builtins.map((id) => fontRow(id, t(`displayText.font.${id}`)))}
            </div>
          );
          if (group === 'computer' && computerRows.length > 0) return (
            <div key={group}>
              <GroupLabel>{t('displayText.computerFonts')}</GroupLabel>
              {computerRows.map((font) => {
                const id = localDisplayTextFontId(font.family);
                return id ? fontRow(id, (zh && font.localizedFamily) || font.family, font.family) : null;
              })}
            </div>
          );
          return null;
        })}
        {myFonts.length === 0 && webFonts.length === 0 && google.length === 0 && builtins.length === 0 && computerRows.length === 0 && (
          <div className="text-ink-4 px-2 py-6 text-center text-[11px]">{t('displayText.noMatchingFonts')}</div>
        )}
      </div>

    </>
  );
}

export async function chosenFontId(font: DisplayTextFontId): Promise<DisplayTextFontId> {
  const family = displayTextLocalFontFamily(font);
  if (!family || !fontUploadsAvailable()) return font;
  return ((await adoptComputerFont(family)) as DisplayTextFontId | null) ?? font;
}

export function FontPicker({ value, onChoose, sampleText, defaultLabel }: {
  value: DisplayTextFontId;
  onChoose: (font: DisplayTextFontId) => void;
  sampleText?: string;
  defaultLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [loadingFont, setLoadingFont] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useUserFonts();
  useEffect(() => {
    if (userFontIdOf(value)) void ensureFontStylesheet(value);
  }, [value]);
  const choose = (font: DisplayTextFontId) => {
    setLoadingFont(font);
    void (async () => {
      const id = await chosenFontId(font);
      onChoose(id);
      if (webFontIdOf(id) || googleFontRowOf(id) || userFontIdOf(id)) await loadFont(id, sampleText);
    })().finally(() => setLoadingFont((current) => (current === font ? null : current)));
  };
  const selectedFamily = fontFamilyOf(value);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="bg-panel text-ink hover:bg-panel-2/70 flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[12px] transition-colors"
      >
        <span className="text-ink-4 text-[10px]">Aa</span>
        <span className="min-w-0 flex-1 truncate" style={selectedFamily ? { fontFamily: `"${selectedFamily}", sans-serif` } : undefined}>
          {defaultLabel && value === 'preset' ? defaultLabel : fontChoiceLabel(value)}
        </span>
        {loadingFont ? <Loader2 size={12} className="text-ink-4 animate-spin" /> : <ChevronDown size={12} className={`text-ink-4 transition-transform ${open ? 'rotate-180' : ''}`} />}
      </button>

      <div className={open ? 'border-popup-line bg-panel absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border shadow-xl' : 'hidden'}>
        <FontChoiceList value={value} onChoose={choose} loadingFont={loadingFont} />
      </div>
    </div>
  );
}

export function SceneFontPicker({ label, value, onChange, defaultLabel }: { label: string; value: string | undefined; onChange: (font: string | undefined) => void; defaultLabel: string }) {
  const id = value && isDisplayTextFontId(value) ? value : 'preset';
  return (
    <div className="text-ink flex min-w-0 flex-wrap items-center justify-between gap-3 text-xs">
      <span>{label}</span>
      <div className="w-48 max-w-full">
        <FontPicker value={id} defaultLabel={defaultLabel} onChoose={(font) => onChange(font === 'preset' ? undefined : font)} />
      </div>
    </div>
  );
}
