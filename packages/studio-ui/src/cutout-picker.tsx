import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { clipCutout } from '@pireel/studio-engine/clip-cutout';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';
import { matteJob, objectMatteKey, type ObjectMatte } from '@pireel/studio-engine/object-matte';
import { studioProviders } from '@pireel/studio-engine/providers';
import { confirm } from '@pireel/ui/confirm';
import { Dialog, DialogContent, DialogTitle } from '@pireel/ui/dialog';
import { SceneSwitch } from '@pireel/studio-ui/scene-form-controls';
import { t } from './i18n';
import { loadLocalVideo } from './local-media';
import { objectMatteAlpha, trackObjectMatte } from './object-matte-frame';
import { applySelection, locateSelection, plannedMatte, type SelectionTarget } from './object-select';
import { sourcePicture } from './object-select-picture';

export function cutoutPickerAvailable(): boolean {
  return !!studioProviders().objectMatte;
}

async function withoutObject(target: SelectionTarget, matte: ObjectMatte, index: number): Promise<ObjectMatte | null> {
  const objects = matte.objects.filter((_, i) => i !== index);
  if (!objects.length) return null;
  const job = { ...matteJob(matte), objects };
  return { key: await objectMatteKey(target.sig, job), sig: target.sig, ...job };
}

async function withPoint(target: SelectionTarget, matte: ObjectMatte, point: { x: number; y: number; keep: boolean }): Promise<ObjectMatte> {
  const last = matte.objects.length - 1;
  const objects = matte.objects.map((object, index) => {
    if (index !== last) return object;
    const here = object.prompts.findIndex((prompt) => Math.abs(prompt.t - target.srcT) < 1e-3);
    if (here < 0) return { prompts: [...object.prompts, { t: target.srcT, points: [point] }] };
    return { prompts: object.prompts.map((prompt, i) => (i === here ? { ...prompt, points: [...(prompt.points ?? []), point] } : prompt)) };
  });
  const job = { ...matteJob(matte), objects };
  return { key: await objectMatteKey(target.sig, job), sig: target.sig, ...job };
}

export function CutoutPicker({ open, clipId, frame, document, onCommit, onClose }: {
  open: boolean;
  clipId: string;
  frame: number;
  document: EditorDocumentV2;
  onCommit: (next: EditorDocumentV2) => boolean;
  onClose: () => void;
}) {
  const [picture, setPicture] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const documentRef = useRef(document);
  documentRef.current = document;
  const exact = locateSelection(document, clipId, frame);
  const located = exact.ok ? exact : locateSelection(document, clipId);
  const target = located.ok ? located.target : null;
  const cutout = target ? clipCutout(target.clip) : null;
  const objectsRef = useRef(cutout?.objects);
  objectsRef.current = cutout?.objects;
  const matteKey = cutout?.objects?.key ?? '';
  const sig = target?.sig ?? '';
  const srcT = target?.srcT ?? 0;
  const found = located.ok;
  const elsewhere = !located.ok && !!located.elsewhere;

  const redraw = useCallback(async (matte: ObjectMatte | null | undefined) => {
    if (!sig) return;
    const file = await loadLocalVideo(sig);
    if (!file) { setProblem(t('ui.cutoutPicker.unreadable')); return; }
    const alpha = matte ? await objectMatteAlpha(matte, srcT).catch(() => null) : null;
    const shot = await sourcePicture(file, srcT, alpha);
    setPicture(shot.dataUrl);
  }, [sig, srcT]);

  useEffect(() => {
    if (!open) return;
    setProblem(found ? null : t(elsewhere ? 'ui.cutoutPicker.unreadable' : 'ui.cutoutPicker.failed'));
    void redraw(objectsRef.current).catch(() => setProblem(t('ui.cutoutPicker.failed')));
  }, [open, found, elsewhere, matteKey, redraw]);

  const choose = async (matte: ObjectMatte | null, people?: boolean) => {
    if (!target) return;
    const applied = applySelection(documentRef.current, target.clip.id, matte, people);
    if (!applied.ok || !onCommit(applied.document)) { setProblem(t('ui.cutoutPicker.failed')); return; }
    setProblem(null);
    if (!matte) { await redraw(null); return; }
    setFollowing(true);
    const run = trackObjectMatte(matte);
    await redraw(matte).catch(() => setProblem(t('ui.cutoutPicker.failed')));
    run.then((summary) => { if (!summary) setProblem(t('ui.cutoutPicker.failed')); }, () => setProblem(t('ui.cutoutPicker.failed'))).finally(() => setFollowing(false));
  };

  const click = async (event: React.MouseEvent<HTMLImageElement>) => {
    if (!target) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.min(0.999, Math.max(0, (event.clientX - box.left) / box.width));
    const y = Math.min(0.999, Math.max(0, (event.clientY - box.top) / box.height));
    const matte = cutout?.objects;
    const provider = studioProviders().objectMatte;
    const hit = matte && provider ? await provider.at(matte.key, target.srcT, x, y).catch(() => -1) : -1;
    if (event.shiftKey && matte) await choose(await withPoint(target, matte, { x, y, keep: true }), cutout?.people);
    else if (matte && hit >= 0) await choose(await withoutObject(target, matte, hit), cutout?.people);
    else await choose(await plannedMatte(target, [{ points: [{ x, y, keep: true }] }], 'add'), cutout?.people);
  };

  const clear = async () => {
    if (!await confirm({ title: t('ui.cutoutPicker.clearConfirm'), tone: 'danger', confirmLabel: t('ui.cutoutPicker.clear') })) return;
    await choose(null, false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogTitle>{t('ui.cutoutPicker.title')}</DialogTitle>
        <p className="text-ink-3 text-xs">{t('ui.cutoutPicker.hint')}</p>
        <div className="bg-canvas relative flex min-h-48 items-center justify-center overflow-hidden rounded-md">
          {picture
            ? <img src={picture} alt="" onClick={(event) => void click(event)} className="block h-auto max-h-[60vh] w-auto max-w-full cursor-crosshair" />
            : <Loader2 size={18} className="text-ink-3 animate-spin" aria-hidden />}
          {following && <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-[11px] text-white"><Loader2 size={12} className="animate-spin" aria-hidden />{t('ui.cutoutPicker.following')}</span>}
        </div>
        {problem && <p className="text-danger text-xs">{problem}</p>}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-48"><SceneSwitch label={t('ui.cutoutPicker.people')} checked={!!cutout?.people} disabled={!target} onChange={(people) => void choose(cutout?.objects ?? null, people)} /></div>
          {cutout && <button type="button" onClick={() => void clear()} className="text-ink-3 hover:text-ink text-xs underline underline-offset-4">{t('ui.cutoutPicker.clear')}</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
