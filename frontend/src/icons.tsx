// Hugeicons adapters keeping the Fi* call sites (size prop) unchanged.
import {
  Archive01Icon, ArrowDown01Icon, ArrowRight01Icon, ArrowTurnBackwardIcon, BellIcon, Cancel01Icon, Copy01Icon, Delete01Icon, Download01Icon,
  CheckIcon, Edit02Icon, File01Icon, GlobeIcon, InformationCircleIcon, LockIcon, Message01Icon, Mic01Icon, MoreHorizontalIcon, PaperclipIcon, PinIcon,
  PlusIcon, RefreshCwIcon, Search01Icon, SentIcon, Setting06Icon, SettingsIcon, Share01Icon, Shield01Icon,
  SlidersHorizontalIcon, SmileIcon, Upload01Icon, UserAdd01Icon, UserGroupIcon, UserIcon, ViewIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";

type HugeIconData = ComponentProps<typeof HugeiconsIcon>["icon"];
export function makeIcon(IconData: HugeIconData) {
  return function Icon({ size = 18, className }: { size?: number; className?: string }) {
    const s = size <= 17 ? 16 : size <= 20 ? 18 : size;
    return <HugeiconsIcon icon={IconData} size={s} strokeWidth={1.5} className={className} />;
  };
}
export const FiArchive = makeIcon(Archive01Icon);
export const FiBell = makeIcon(BellIcon);
export const FiMic = makeIcon(Mic01Icon);
export const FiCopy = makeIcon(Copy01Icon);
export const FiCornerUpLeft = makeIcon(ArrowTurnBackwardIcon);
export const FiChevronDown = makeIcon(ArrowDown01Icon);
export const FiChevronRight = makeIcon(ArrowRight01Icon);
export const FiDownload = makeIcon(Download01Icon);
export const FiEdit2 = makeIcon(Edit02Icon);
export const FiEye = makeIcon(ViewIcon);
export const FiFileText = makeIcon(File01Icon);
export const FiGlobe = makeIcon(GlobeIcon);
export const FiInfo = makeIcon(InformationCircleIcon);
export const FiLock = makeIcon(LockIcon);
export const FiPaperclip = makeIcon(PaperclipIcon);
export const FiPin = makeIcon(PinIcon);
export const FiPlus = makeIcon(PlusIcon);
export const FiRefreshCw = makeIcon(RefreshCwIcon);
export const FiSearch = makeIcon(Search01Icon);
export const FiSend = makeIcon(SentIcon);
export const FiSettings = makeIcon(Setting06Icon);
/** Settings06 is a hexagon with a slash; the New UI's rail wants a real gear. */
export const FiGear = makeIcon(SettingsIcon);
export const FiShare2 = makeIcon(Share01Icon);
export const FiShield = makeIcon(Shield01Icon);
export const FiSliders = makeIcon(SlidersHorizontalIcon);
export const FiSmile = makeIcon(SmileIcon);
export const FiTrash2 = makeIcon(Delete01Icon);
export const FiUpload = makeIcon(Upload01Icon);
export const FiUser = makeIcon(UserIcon);
export const FiUserPlus = makeIcon(UserAdd01Icon);
export const FiUsers = makeIcon(UserGroupIcon);
export const FiX = makeIcon(Cancel01Icon);
export const FiCheck = makeIcon(CheckIcon);
export const FiMessage = makeIcon(Message01Icon);
export const FiMoreHorizontal = makeIcon(MoreHorizontalIcon);
