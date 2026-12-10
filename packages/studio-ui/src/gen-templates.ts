
import type { GenTemplate } from '@pireel/studio-ui/gen-templates/types';
import { POSTER_TEMPLATES } from '@pireel/studio-ui/gen-templates/poster';
import { UI_GRAPHIC_TEMPLATES } from '@pireel/studio-ui/gen-templates/ui-graphic';
import { ILLUSTRATION_3D_TEMPLATES } from '@pireel/studio-ui/gen-templates/illustration-3d';
import { PRODUCT_BRAND_TEMPLATES } from '@pireel/studio-ui/gen-templates/product-brand';
import { PHOTOGRAPHY_TEMPLATES } from '@pireel/studio-ui/gen-templates/photography';
import { FOOD_DRINK_TEMPLATES } from '@pireel/studio-ui/gen-templates/food-drink';
import { VIDEO_TEMPLATES } from '@pireel/studio-ui/gen-templates/video';
import { ELEMENT_TEMPLATES } from '@pireel/studio-ui/gen-templates/element';

export type { GenTemplate } from '@pireel/studio-ui/gen-templates/types';
export { localizedTemplatePrompt } from '@pireel/studio-ui/gen-templates/types';
export { ELEMENT_TEMPLATES, VIDEO_TEMPLATES };
export { artDirectedTemplateElement, artDirectedTemplateIds } from '@pireel/studio-ui/gen-templates/element-presets';
export { ART_DIRECTED_PRESET_VERSION } from '@pireel/studio-ui/gen-templates/element-presets/shared';

export const TEMPLATE_CATEGORY_ZH: Record<string, string> = {
  'Poster Design': 'chatGen.poster',
  'UI & Graphic': 'chatGen.uiGraphic',
  'Illustration & 3D': 'chatGen.illustration3d',
  'Product & Brand': 'chatGen.productBrand',
  Photography: 'chatGen.photography',
  'Food & Drink': 'chatGen.foodDrink',
  运镜: 'chatGen.cameraMoves',
  空镜: 'chatGen.bRoll',
  产品: 'chatGen.product',
  氛围: 'chatGen.ambience',
  人物: 'chatGen.people',
};

export const zhCategory = (c: string): string => TEMPLATE_CATEGORY_ZH[c] ?? c;


export const IMAGE_TEMPLATES: GenTemplate[] = [
  ...POSTER_TEMPLATES,
  ...UI_GRAPHIC_TEMPLATES,
  ...ILLUSTRATION_3D_TEMPLATES,
  ...PRODUCT_BRAND_TEMPLATES,
  ...PHOTOGRAPHY_TEMPLATES,
  ...FOOD_DRINK_TEMPLATES,
];

export const TEMPLATES_BY_TYPE: Record<'image' | 'video' | 'element' | 'audio', GenTemplate[]> = {
  image: IMAGE_TEMPLATES,
  video: VIDEO_TEMPLATES,
  element: ELEMENT_TEMPLATES,
  audio: [],
};
