
export interface GenTemplate {
  id: string;
  category: string;
  title?: string;
  image?: string;
  video?: string;
  presetId?: string;
  prompt: string;
  promptI18n?: Record<string, string>;
}

export function localizedTemplatePrompt(template: GenTemplate, locale: string): string {
  const normalized = locale.toLowerCase();
  const base = normalized.split('-')[0] ?? normalized;
  return template.promptI18n?.[normalized] ?? template.promptI18n?.[base] ?? template.prompt;
}

