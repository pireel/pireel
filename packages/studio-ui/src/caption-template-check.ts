import { captionTemplateHeadHtml, captionTemplateProbeIssues, captionTemplateProps, type CaptionTemplate, type CaptionTemplateMake, type CaptionTemplateProps } from '@pireel/studio-engine/caption-template';
import type { LookIssue } from '@pireel/studio-engine/look';

function inertTimeline(): unknown {
  const target = function inert() {};
  const proxy: unknown = new Proxy(target, {
    get: (_target, key) => {
      if (key === Symbol.toPrimitive || key === 'valueOf') return () => 0;
      if (key === 'toString') return () => '';
      if (key === 'then') return undefined;
      return proxy;
    },
    apply: () => proxy,
  });
  return proxy;
}

export async function checkCaptionTemplate(template: CaptionTemplate, stored: CaptionTemplateProps | undefined, canvas: { width: number; height: number }): Promise<LookIssue[]> {
  const iframe = await new Promise<HTMLIFrameElement>((resolve) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = `position:absolute;left:${-(canvas.width + 1000)}px;top:0;width:${canvas.width}px;height:${canvas.height}px;border:0;`;
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style>${captionTemplateHeadHtml(template)}</head><body></body></html>`;
    frame.addEventListener('load', () => resolve(frame), { once: true });
    document.body.appendChild(frame);
  });
  try {
    const win = iframe.contentWindow as (Window & { __captionTemplate?: { make?: CaptionTemplateMake | null } }) | null;
    const doc = iframe.contentDocument;
    if (!win || !doc) return [];
    const host = () => {
      const el = doc.createElement('div');
      el.className = 'caption-template';
      el.style.cssText = 'position:relative;width:80%;font-size:64px';
      doc.body.appendChild(el);
      return el;
    };
    return captionTemplateProbeIssues(win.__captionTemplate?.make, captionTemplateProps(template, stored), host, inertTimeline(), canvas);
  } finally {
    iframe.remove();
  }
}
