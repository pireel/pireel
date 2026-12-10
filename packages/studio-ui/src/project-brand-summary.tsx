import { useState } from 'react';
import { Check, Palette, Plus } from 'lucide-react';
import type { BrandPlaybook, PlaybookSnapshot } from '@pireel/studio-engine/project-brand-metadata';
import { studioProviders } from '@pireel/studio-engine/providers';
import { DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@pireel/ui/dropdown-menu';
import { t } from './i18n';

export function ProjectBrandMenuGroup({ brand, disabled, onChange }: {
  brand: PlaybookSnapshot | null | undefined;
  disabled?: boolean;
  onChange?: (brand: PlaybookSnapshot | null) => void;
}) {
  const provider = studioProviders().brands;
  const [options, setOptions] = useState<BrandPlaybook[] | null>(null);
  const name = brand ? brand.name : t('ui.projectBrandSummary.noBrand');
  if (!provider || !onChange) return <DropdownMenuItem disabled data-composer-add-item="brand" className="text-xs">
    <Palette size={14} /><span className="min-w-0 flex-1 truncate">{name}</span>
  </DropdownMenuItem>;
  const load = () => { void provider.list().then((list) => setOptions(list), () => setOptions([])); };
  return <DropdownMenuSub onOpenChange={(open) => { if (open) load(); }}>
    <DropdownMenuSubTrigger disabled={disabled} data-composer-add-item="brand" className="text-xs">
      <Palette size={14} />
      <span className="flex-1">{t('ui.projectBrandSummary.projectBrand')}</span>
      <span className="text-ink-4 max-w-32 truncate text-[11px]">{name}</span>
    </DropdownMenuSubTrigger>
    <DropdownMenuPortal>
      <DropdownMenuSubContent sideOffset={6} aria-label={t('ui.projectBrandSummary.projectBrand')} className="studio-scope z-[100] min-w-52 max-w-[calc(100vw-2rem)]">
        <div className="max-h-60 overflow-y-auto">
          {options === null
            ? <DropdownMenuItem disabled className="text-xs">{t('ui.projectBrandSummary.loading')}</DropdownMenuItem>
            : options.map((option) => <DropdownMenuItem key={option.id} data-composer-brand-option={option.id} className="text-xs" onSelect={() => onChange(brand?.id === option.id ? null : option)}>
              <span className="min-w-0 flex-1 truncate">{option.name}</span>{brand?.id === option.id && <Check size={14} />}
            </DropdownMenuItem>)}
        </div>
        {provider.manage && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem data-composer-add-item="manage-brands" className="text-xs" onSelect={() => provider.manage!()}><Plus size={14} />{t('ui.projectBrandSummary.manageBrands')}</DropdownMenuItem>
        </>}
      </DropdownMenuSubContent>
    </DropdownMenuPortal>
  </DropdownMenuSub>;
}
