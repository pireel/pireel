import { studioProviders } from '@pireel/studio-engine/providers';

export const agentModelsShown = (): boolean => !!studioProviders().agentModels;
