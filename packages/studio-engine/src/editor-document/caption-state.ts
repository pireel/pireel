import { type CaptionStyle, isCaptionsOn, resolveCaptionStyle } from '../composition-core';
import { overlayBlocks } from './legacy-projection';
import type { EditorDocumentV2 } from './types';

function captionView(document: EditorDocumentV2) {
  return {
    ...(document.appearance.captionStyle ? { captionStyle: document.appearance.captionStyle } : {}),
    blocks: overlayBlocks(document),
  };
}

export function documentCaptionsOn(document: EditorDocumentV2): boolean {
  return isCaptionsOn(captionView(document));
}

export function documentCaptionStyle(document: EditorDocumentV2): CaptionStyle {
  return resolveCaptionStyle(captionView(document));
}
