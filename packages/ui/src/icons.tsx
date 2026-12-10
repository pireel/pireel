import {
  CheckIcon,
  CreditCard,
  Copy,
  Download,
  History,
  Image as LucideImage,
  LayoutTemplate,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Trash2,
  TriangleAlert,
  Users,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react';

type IconProps = React.SVGProps<SVGSVGElement> & { size?: number };

function makeIcon(getIcon: () => LucideIcon, defaultStrokeWidth = 1.6) {
  return function Icon({ size = 16, strokeWidth, ...p }: IconProps) {
    const Inner = getIcon();
    return (
      <Inner
        size={size}
        strokeWidth={strokeWidth ?? defaultStrokeWidth}
        {...(p as React.ComponentProps<LucideIcon>)}
      />
    );
  };
}

export const IconHistory = makeIcon(() => History);
export const IconPlus = makeIcon(() => Plus);
export const IconPlay = makeIcon(() => Play);
export const IconSparkle = makeIcon(() => Sparkles);
export const IconTemplate = makeIcon(() => LayoutTemplate);
export const IconSettings = makeIcon(() => Settings);
export const IconTeam = makeIcon(() => Users);
export const IconBilling = makeIcon(() => CreditCard);
export const IconDownload = makeIcon(() => Download);
export const IconRefresh = makeIcon(() => RefreshCw);
export const IconClose = makeIcon(() => X, 1.8);
export const IconCheck = makeIcon(() => CheckIcon, 2);
export const IconCopy = makeIcon(() => Copy);
export const IconTrash = makeIcon(() => Trash2);
export const IconImage = makeIcon(() => LucideImage);
export const IconVideo = makeIcon(() => Video);
export const IconAudio = makeIcon(() => Music2);
export const IconWarn = makeIcon(() => TriangleAlert);
