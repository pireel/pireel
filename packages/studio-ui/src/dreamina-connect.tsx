import { DREAMINA_REGIONS } from '@pireel/studio-engine/dreamina';
import { Button } from '@pireel/ui/button';
import { Spinner } from '@pireel/ui/spinner';
import type { DreaminaView } from './dreamina-store';
import { t } from './i18n';

export function DreaminaConnect({ view }: { view: DreaminaView }) {
  const state = view.state;
  if (!state || state.status === 'connected') return null;
  if (state.status === 'installing' || state.status === 'signing-in') {
    return <div className="flex flex-col items-start gap-2 px-2.5 py-2 text-xs">
      <span className="text-ink-3 flex items-start gap-1.5"><Spinner className="mt-0.5 size-3 shrink-0" />{t(state.status === 'installing' ? 'chatGen.dreamina.installing' : 'chatGen.dreamina.signingIn')}</span>
      <Button type="button" variant="outline" size="sm" data-dreamina-cancel="" onClick={view.cancel}>{t('chatGen.dreamina.cancel')}</Button>
    </div>;
  }
  const region = state.status === 'signed-out' ? state.region : undefined;
  const other = region ? DREAMINA_REGIONS.find((item) => item !== region) : undefined;
  return <div className="flex flex-col gap-1.5 px-2.5 py-2 text-xs">
    {state.failed && <p role="alert" className="text-destructive text-[11px] leading-snug">{t(state.failed === 'install' ? 'chatGen.dreamina.failed.install' : 'chatGen.dreamina.failed.signIn')}</p>}
    {region
      ? <>
        <Button type="button" variant="secondary" size="sm" data-dreamina-connect={region} onClick={() => view.connect(region)}>{t('chatGen.dreamina.signIn')}</Button>
        {other && <Button type="button" variant="link" size="sm" data-dreamina-connect={other} onClick={() => view.connect(other)} className="text-ink-3 px-0 text-[11px] font-normal">{t(`chatGen.dreamina.connect.${other}`)}</Button>}
      </>
      : DREAMINA_REGIONS.map((item) => <Button key={item} type="button" variant="secondary" size="sm" data-dreamina-connect={item} onClick={() => view.connect(item)}>{t(`chatGen.dreamina.connect.${item}`)}</Button>)}
  </div>;
}
