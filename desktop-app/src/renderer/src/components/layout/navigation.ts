import {
  ChartNoAxesCombined,
  Map as MapIcon,
  Settings,
  SquareParking,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  /** Translation key of the name in the sidebar and the header. */
  labelKey: string;
  icon: LucideIcon;
}

/** The app's pages, in the order of the work: where, how full, what then. */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", labelKey: "nav.map", icon: MapIcon },
  { to: "/occupancy", labelKey: "nav.occupancy", icon: SquareParking },
  { to: "/share-price", labelKey: "nav.sharePrice", icon: ChartNoAxesCombined },
];
export const SETTINGS_ITEM: NavItem = {
  to: "/settings",
  labelKey: "nav.settings",
  icon: Settings,
};

export function isActive(pathname: string, item: NavItem): boolean {
  return item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
}
