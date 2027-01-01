/**
 * Every icon the office app shows, from one set: Phosphor Duotone
 * (`@phosphor-icons/react`, `weight="duotone"` — S&F Apex design direction,
 * owner 2026-12-17). The exports keep the names the codebase already uses so
 * every screen gets Phosphor Duotone automatically from one module.
 */
import { forwardRef, type ForwardRefExoticComponent, type RefAttributes, type SVGProps } from 'react';
import {
  AirplaneTilt,
  Pulse as PhActivity,
  AppleLogo as PhAppleLogo,
  GoogleLogo as PhGoogleLogo,
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowDownRight as PhArrowDownRight,
  ArrowLeft as PhArrowLeft,
  ArrowRight as PhArrowRight,
  ArrowUpRight as PhArrowUpRight,
  ArrowsDownUp,
  ArrowsLeftRight,
  Bank,
  HardDrives,
  Megaphone as PhMegaphone,
  Stamp as PhStamp,
  Barcode as PhBarcode,
  Bell as PhBell,
  BellRinging,
  BellSlash,
  Boat,
  BookOpen as PhBookOpen,
  Buildings,
  Calculator as PhCalculator,
  CalendarBlank,
  CalendarDot,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  CaretUpDown,
  ChartBar,
  Check as PhCheck,
  CheckCircle as PhCheckCircle,
  Checks,
  CircleNotch,
  Clock as PhClock,
  ClockCounterClockwise,
  Coins,
  CreditCard as PhCreditCard,
  CurrencyDollar,
  DownloadSimple,
  Eye as PhEye,
  EyeSlash,
  Factory as PhFactory,
  FileText as PhFileText,
  FileX as PhFileX,
  Copy as PhCopy,
  Funnel as PhFunnel,
  HandTap as PhHandTap,
  GasPump,
  GearSix,
  Globe as PhGlobe,
  HandCoins as PhHandCoins,
  Handshake as PhHandshake,
  Hourglass as PhHourglass,
  ImageSquare,
  Info as PhInfo,
  Lightning,
  List,
  MagnifyingGlass,
  MapPin as PhMapPin,
  DeviceMobile,
  Minus as PhMinus,
  MinusCircle as PhMinusCircle,
  PersonSimpleWalk,
  Money,
  Moon as PhMoon,
  Package as PhPackage,
  PaperPlaneTilt,
  Path,
  PencilSimple,
  PencilSimpleLine,
  Percent,
  Phone as PhPhone,
  Plugs,
  Plus as PhPlus,
  Power as PhPower,
  Printer as PhPrinter,
  Prohibit,
  Receipt as PhReceipt,
  Robot,
  Scales,
  SealCheck,
  Star as PhStar,
  ShareNetwork,
  ShieldCheck as PhShieldCheck,
  ShieldWarning,
  ShoppingBag as PhShoppingBag,
  ShoppingCart as PhShoppingCart,
  SignOut,
  Signature,
  SquaresFour,
  Stack,
  Storefront,
  Sun as PhSun,
  Tag as PhTag,
  Trash,
  Tray,
  TrendDown,
  TrendUp,
  Truck as PhTruck,
  User as PhUser,
  UsersThree,
  IdentificationCard as PhIdentificationCard,
  Wallet as PhWallet,
  Warehouse as PhWarehouse,
  Warning,
  X as PhX,
  XCircle as PhXCircle,
  EnvelopeSimple,
  ChatCircleDots,
  type Icon as PhosphorIcon,
} from '@phosphor-icons/react';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string;
  strokeWidth?: number;
  absoluteStrokeWidth?: boolean;
}

export type IconComponent = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>;

function icon(
  Comp: PhosphorIcon,
  name: string,
  weight: 'duotone' | 'bold' | 'regular' = 'duotone',
): IconComponent {
  const Icon = forwardRef<SVGSVGElement, IconProps>(function Icon(
    { className, size, strokeWidth: _sw, absoluteStrokeWidth: _asw, ...rest },
    ref,
  ) {
    return (
      <Comp
        ref={ref}
        weight={weight}
        size={size ?? '1em'}
        aria-hidden="true"
        {...rest}
        className={className ? `icon icon-${name} ${className}` : `icon icon-${name}`}
      />
    );
  });
  Icon.displayName = name;
  return Icon;
}

export const Activity = icon(PhActivity, 'activity');
export const AlertTriangle = icon(Warning, 'alert-triangle');
export const AppleLogo = icon(PhAppleLogo, 'apple-logo');
export const ArrowDownRight = icon(PhArrowDownRight, 'arrow-down-right');
export const ArrowLeft = icon(PhArrowLeft, 'arrow-left');
export const ArrowLeftRight = icon(ArrowsLeftRight, 'arrow-left-right');
export const ArrowRight = icon(PhArrowRight, 'arrow-right');
export const ArrowRightLeft = icon(ArrowsLeftRight, 'arrow-right-left');
export const ArrowUpDown = icon(ArrowsDownUp, 'arrow-up-down');
export const ArrowUpRight = icon(PhArrowUpRight, 'arrow-up-right');
export const BadgePercent = icon(Percent, 'badge-percent');
export const Ban = icon(Prohibit, 'ban');
export const Copy = icon(PhCopy, 'copy');
export const Funnel = icon(PhFunnel, 'funnel');
export const GoogleLogo = icon(PhGoogleLogo, 'google-logo', 'bold');
export const HandTap = icon(PhHandTap, 'hand-tap');
export const Banknote = icon(Money, 'banknote');
export const BarChart3 = icon(ChartBar, 'bar-chart3');
export const Barcode = icon(PhBarcode, 'barcode');
export const Bell = icon(PhBell, 'bell');
export const BellOff = icon(BellSlash, 'bell-off');
export const BellRing = icon(BellRinging, 'bell-ring');
export const BookOpen = icon(PhBookOpen, 'book-open');
export const Bot = icon(Robot, 'bot');
export const Boxes = icon(Stack, 'boxes');
export const Building2 = icon(Buildings, 'building2');
export const Calculator = icon(PhCalculator, 'calculator');
export const CalendarClock = icon(CalendarDot, 'calendar-clock');
export const CalendarDays = icon(CalendarBlank, 'calendar-days');
export const Check = icon(PhCheck, 'check', 'bold');
export const CheckCheck = icon(Checks, 'check-check');
export const CheckCircle = icon(PhCheckCircle, 'check-circle');
export const Smartphone = icon(DeviceMobile, 'smartphone');
export const Star = icon(PhStar, 'star');
export const CheckCircle2 = icon(SealCheck, 'check-circle2');
export const ChevronDown = icon(CaretDown, 'chevron-down');
export const ChevronLeft = icon(CaretLeft, 'chevron-left');
export const ChevronRight = icon(CaretRight, 'chevron-right');
export const ChevronUp = icon(CaretUp, 'chevron-up');
export const ChevronsUpDown = icon(CaretUpDown, 'chevrons-up-down');
export const Clock = icon(PhClock, 'clock');
export const CreditCard = icon(PhCreditCard, 'credit-card');
export const DollarSign = icon(CurrencyDollar, 'dollar-sign');
export const Download = icon(DownloadSimple, 'download');
export const Edit = icon(PencilSimple, 'edit');
export const Eye = icon(PhEye, 'eye');
export const EyeOff = icon(EyeSlash, 'eye-off');
export const Factory = icon(PhFactory, 'factory');
export const FileSignature = icon(Signature, 'file-signature');
export const FileText = icon(PhFileText, 'file-text');
export const FileX = icon(PhFileX, 'file-x');
export const Forklift = icon(PhTruck, 'forklift');
export const Fuel = icon(GasPump, 'fuel');
export const Globe = icon(PhGlobe, 'globe');
export const HandCoins = icon(PhHandCoins, 'hand-coins');
export const Handshake = icon(PhHandshake, 'handshake');
export const History = icon(ClockCounterClockwise, 'history');
export const Hourglass = icon(PhHourglass, 'hourglass');
export const ImagePlus = icon(ImageSquare, 'image-plus');
export const Inbox = icon(Tray, 'inbox');
export const Info = icon(PhInfo, 'info');
export const Landmark = icon(Bank, 'landmark');
export const Layers = icon(Stack, 'layers');
export const LayoutDashboard = icon(SquaresFour, 'layout-dashboard');
export const Loader2 = icon(CircleNotch, 'loader2');
export const LogOut = icon(SignOut, 'log-out');
export const RefreshCw = icon(ArrowClockwise, 'refresh-cw');
export const Mail = icon(EnvelopeSimple, 'mail');
export const MapPin = icon(PhMapPin, 'map-pin');
export const Menu = icon(List, 'menu');
export const MessageCircle = icon(ChatCircleDots, 'message-circle');
export const Minus = icon(PhMinus, 'minus', 'bold');
export const MinusCircle = icon(PhMinusCircle, 'minus-circle');
export const Moon = icon(PhMoon, 'moon');
export const Package = icon(PhPackage, 'package');
export const PackageCheck = icon(PhPackage, 'package-check');
export const PackageOpen = icon(PhPackage, 'package-open');
export const PackageSearch = icon(PhPackage, 'package-search');
export const PackageX = icon(PhPackage, 'package-x');
export const Plane = icon(AirplaneTilt, 'plane');
export const PencilLine = icon(PencilSimpleLine, 'pencil-line');
export const Phone = icon(PhPhone, 'phone');
export const Plus = icon(PhPlus, 'plus', 'bold');
export const Power = icon(PhPower, 'power', 'bold');
export const PowerOff = icon(PhPower, 'power-off', 'bold');
export const Printer = icon(PhPrinter, 'printer');
export const Receipt = icon(PhReceipt, 'receipt');
export const RotateCcw = icon(ArrowCounterClockwise, 'rotate-ccw');
export const Route = icon(Path, 'route');
export const Scale = icon(Scales, 'scale');
export const Search = icon(MagnifyingGlass, 'search');
export const Send = icon(PaperPlaneTilt, 'send');
export const Settings = icon(GearSix, 'settings');
export const Share = icon(ShareNetwork, 'share');
export const Share2 = icon(ShareNetwork, 'share2');
export const ShieldAlert = icon(ShieldWarning, 'shield-alert');
export const ShieldCheck = icon(PhShieldCheck, 'shield-check');
export const Ship = icon(Boat, 'ship');
export const ShoppingBag = icon(PhShoppingBag, 'shopping-bag');
export const ShoppingCart = icon(PhShoppingCart, 'shopping-cart');
export const Store = icon(Storefront, 'store');
export const Sun = icon(PhSun, 'sun');
export const Tag = icon(PhTag, 'tag');
export const Trash2 = icon(Trash, 'trash2');
export const TrendingDown = icon(TrendDown, 'trending-down');
export const TrendingUp = icon(TrendUp, 'trending-up');
export const Truck = icon(PhTruck, 'truck');
export const Undo2 = icon(ArrowCounterClockwise, 'undo2');
export const Unplug = icon(Plugs, 'unplug');
export const User = icon(PhUser, 'user');
export const Users = icon(UsersThree, 'users');
export const IdentityCard = icon(PhIdentificationCard, 'identity-card');
export const Walk = icon(PersonSimpleWalk, 'walk');
export const Wallet = icon(PhWallet, 'wallet');
export const Warehouse = icon(PhWarehouse, 'warehouse');
export const X = icon(PhX, 'x', 'bold');
export const XCircle = icon(PhXCircle, 'xcircle');
export const Megaphone = icon(PhMegaphone, 'megaphone');
export const Server = icon(HardDrives, 'server');
export const Stamp = icon(PhStamp, 'stamp');
export const Zap = icon(Lightning, 'zap');
export const CoinsIcon = icon(Coins, 'coins');
