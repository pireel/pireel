import {
  compositionVisualLayerPlan,
  type Composition,
  type CompositionVisualLayer,
  type SupplementalVisualMediaClip,
  type VideoShotTimelinePlacement,
  videoTrackShots,
} from '@pireel/studio-engine/composition';

export function browserVisualLayerPlan(
  comp: Composition,
  visuals: readonly SupplementalVisualMediaClip[],
  videoPlacements?: readonly VideoShotTimelinePlacement[],
): CompositionVisualLayer[] {
  const placedIds = videoPlacements === undefined ? null : new Set(videoPlacements.map((placement) => placement.shotId));
  const spine = videoTrackShots(comp).some((shot) => !placedIds || placedIds.has(shot.id)) ? comp.spineStackOrder ?? 0 : undefined;
  return compositionVisualLayerPlan(comp.blocks, visuals, spine);
}

export function eachVisualLayer(
  layers: readonly CompositionVisualLayer[],
  draw: { spine(): void; media(layer: Extract<CompositionVisualLayer, { kind: 'media' }>): void; html(index: number): void },
): void {
  let html = 0;
  for (const layer of layers) {
    if (layer.kind === 'spine') draw.spine();
    else if (layer.kind === 'media') draw.media(layer);
    else draw.html(html++);
  }
}

export function browserOverlayElements(
  root: HTMLElement,
  document: Document,
  blocks?: readonly { id: string }[],
): HTMLElement[] {
  const elements = blocks
    ? blocks.map((block) => document.getElementById(block.id)).filter((element): element is HTMLElement => !!element)
    : [...root.children] as HTMLElement[];
  return elements.filter((element) => element.style.visibility !== 'hidden');
}

let sharedSerializer: XMLSerializer | null = null;
function xmlSerializer(): XMLSerializer {
  if (!sharedSerializer) sharedSerializer = new XMLSerializer();
  return sharedSerializer;
}

export function overlayRootOpenTag(root: HTMLElement): string {
  const shell = xmlSerializer().serializeToString(root.cloneNode(false));
  return shell.endsWith('/>') ? `${shell.slice(0, -2)}>` : shell.slice(0, shell.lastIndexOf('</'));
}

export function serializeVisibleOverlayElements(
  rootOpen: string,
  document: Document,
  visible: readonly HTMLElement[],
): string {
  if (!visible.length) return '';
  const serializer = xmlSerializer();
  let result = rootOpen;
  for (let index = 0; index < visible.length; index += 1) {
    result += serializer.serializeToString(withCanvasSnapshots(visible[index]!, document));
  }
  return `${result}</div>`;
}

export function serializeBrowserOverlayElements(
  root: HTMLElement,
  document: Document,
  blocks?: readonly { id: string }[],
): string {
  const open = overlayRootOpenTag(root);
  const visible = browserOverlayElements(root, document, blocks);
  if (!visible.length) return `${open}</div>`;
  return serializeVisibleOverlayElements(open, document, visible);
}

export function withCanvasSnapshots(element: HTMLElement, document: Document): Node {
  const live = element.querySelectorAll('canvas');
  if (!live.length) return element;
  const clone = element.cloneNode(true) as HTMLElement;
  const copies = clone.querySelectorAll('canvas');
  live.forEach((canvas, index) => {
    const copy = copies[index];
    if (!copy) return;
    let src = '';
    try {
      src = canvas.toDataURL('image/png');
    } catch {
      return;
    }
    const img = document.createElement('img');
    for (const attr of Array.from(copy.attributes)) img.setAttribute(attr.name, attr.value);
    img.setAttribute('src', src);
    copy.replaceWith(img);
  });
  return clone;
}
