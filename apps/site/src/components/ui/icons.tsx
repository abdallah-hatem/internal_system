import type { IconProps } from '@phosphor-icons/react';
import {
  HouseIcon,
  SquaresFourIcon,
  AppleLogoIcon,
  GoogleLogoIcon,
  UserCircleIcon,
  ArrowClockwiseIcon,
  ArrowRightIcon,
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckCircleIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  DeviceMobileIcon,
  FilePdfIcon,
  HandbagIcon,
  HandCoinsIcon,
  HeadsetIcon,
  ImageSquareIcon,
  InfoIcon,
  ListIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  MinusIcon,
  MoneyIcon,
  MoonIcon,
  MotorcycleIcon,
  PackageIcon,
  PathIcon,
  PlusIcon,
  ReceiptIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  ShoppingCartSimpleIcon,
  SunIcon,
  TrashIcon,
  TruckIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
  WhatsappLogoIcon,
  WrenchIcon,
  XIcon,
  ArrowCounterClockwiseIcon,
  ArrowsOutIcon,
  EnvelopeSimpleIcon,
  FacebookLogoIcon,
  InstagramLogoIcon,
  PhoneIcon,
  TiktokLogoIcon,
  YoutubeLogoIcon,
} from '@phosphor-icons/react/dist/ssr';
import type { ComponentType } from 'react';

/**
 * The shop's one icon set: Phosphor, duotone (docs/DESIGN.md). Every icon a
 * person sees comes through here, at 1em so it follows the text around it.
 */
const SET = {
  home: HouseIcon,
  grid: SquaresFourIcon,
  apple: AppleLogoIcon,
  google: GoogleLogoIcon,
  user: UserCircleIcon,
  refresh: ArrowClockwiseIcon,
  arrow: ArrowRightIcon,
  caretDown: CaretDownIcon,
  caretLeft: CaretLeftIcon,
  caretRight: CaretRightIcon,
  checkCircle: CheckCircleIcon,
  check: CheckIcon,
  clock: ClockIcon,
  copy: CopyIcon,
  phone: DeviceMobileIcon,
  pdf: FilePdfIcon,
  bag: HandbagIcon,
  cash: HandCoinsIcon,
  headset: HeadsetIcon,
  image: ImageSquareIcon,
  info: InfoIcon,
  menu: ListIcon,
  search: MagnifyingGlassIcon,
  pin: MapPinIcon,
  minus: MinusIcon,
  money: MoneyIcon,
  moon: MoonIcon,
  motorcycle: MotorcycleIcon,
  box: PackageIcon,
  path: PathIcon,
  plus: PlusIcon,
  receipt: ReceiptIcon,
  seal: SealCheckIcon,
  shield: ShieldCheckIcon,
  cart: ShoppingCartSimpleIcon,
  sun: SunIcon,
  trash: TrashIcon,
  truck: TruckIcon,
  upload: UploadSimpleIcon,
  warning: WarningCircleIcon,
  whatsapp: WhatsappLogoIcon,
  call: PhoneIcon,
  mail: EnvelopeSimpleIcon,
  facebook: FacebookLogoIcon,
  instagram: InstagramLogoIcon,
  tiktok: TiktokLogoIcon,
  youtube: YoutubeLogoIcon,
  undo: ArrowCounterClockwiseIcon,
  expand: ArrowsOutIcon,
  wrench: WrenchIcon,
  close: XIcon,
} satisfies Record<string, ComponentType<IconProps>>;

export type IconName = keyof typeof SET;

/** Geometric utility marks: duotone draws a grey box behind them, so they are always bold (docs/DESIGN.md, Icon Weight Rule). */
const ALWAYS_BOLD: ReadonlySet<IconName> = new Set(['close', 'plus', 'minus', 'check']);

/** Icons that point "forward" in reading order flip under RTL. */
export function Icon({ name, className, weight = 'duotone', label }: { name: IconName; className?: string; weight?: IconProps['weight']; label?: string }) {
  const C = SET[name];
  return (
    <C
      className={className ? `ic ${className}` : 'ic'}
      weight={ALWAYS_BOLD.has(name) ? 'bold' : weight}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  );
}

/** A caret that points forward: left in Arabic, right in English. */
export function Forward({ className }: { className?: string }) {
  return <Icon name="caretRight" weight="bold" className={className ? `flip ${className}` : 'flip'} />;
}
