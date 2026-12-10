
import { catalogText, components, surfaceText } from '@pireel/studio-kit';

export function catalogSection(componentIds: string[]): string {
  const subset = Object.fromEntries(componentIds.filter((id) => id in components).map((id) => [id, components[id as keyof typeof components]]));
  if (!Object.keys(subset).length) {
    return `MOTION GRAPHIC TYPES
  No registered Motion Graphic Component schema matched this request. Do not invent an id: answer {"custom": true}
  when the moment still deserves a bespoke graphic, or null when it deserves no graphic.`;
  }
  return `MOTION GRAPHIC TYPES
${catalogText(subset)}

SURFACE (every Motion Graphic Component takes these; they decide how it sits over the footage)
${surfaceText()}
  Leave colours empty to follow the theme. Over busy footage prefer surface "card"; over calm
  footage or a flat backdrop, "none" with the type set directly on it reads more confident.`;
}

export function componentNormsSection(componentIds: string[]): string {
  if (!componentIds.some((id) => id in components)) {
    return 'HOUSE MOTION GRAPHIC TYPES: retrieval found no close house Motion Graphic Component for this request. Compose the requested content freely; do not imitate or invent a registered schema.';
  }
  return `HOUSE MOTION GRAPHIC TYPES: the shared vocabulary (a themed fragment renders one of these in the THEME's language; text caps are CONTENT budgets for what fits a box, not JSON fields):
${catalogSection(componentIds).split('\n').slice(1).join('\n')}
Content beyond the house types (a structure/hierarchy diagram, a loop/cycle, an annotated visual, something the user described) is composed freely. These norms are the floor of consistency, not a ceiling.`;
}
