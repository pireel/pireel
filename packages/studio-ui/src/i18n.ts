
import { registerMessages } from '@pireel/studio-engine/i18n';
import { UI_ZH } from './messages/zh';
import { UI_EN } from './messages/en';

export { t, tEnglish, setStudioLocale, studioLocale, localized, missingKeys, type StudioLocale } from '@pireel/studio-engine/i18n';

registerMessages('zh', UI_ZH);
registerMessages('en', UI_EN);
