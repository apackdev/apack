// Generated from the host app definition. Run npx tsx scripts/app-settings-types.ts.
export interface AppSettings {
  /**
   * Whether the app is dark or light. System follows what this computer is set to.
   */
  appearance: "system" | "dark" | "light";
  hotkeys: ApplicationHotkeys;
  attention: AppAttention;
  personal: AppPersonalInfo;
  projects: AppProject[];
}
export interface ApplicationHotkeys {
  switchSurfaceUp?: KeyboardShortcut;
  switchSurfaceDown?: KeyboardShortcut;
  toggleInspectionPanel?: KeyboardShortcut;
}
export interface KeyboardShortcut {
  key: string;
  modifiers: string[];
  global?: boolean;
}
export interface AppAttention {
  /**
   * While you are in another app, one for each thing. Click it to go there.
   */
  notifications: boolean;
  /**
   * How many things wait for you. macOS shows it only if the app may send notifications; Windows never does.
   */
  dockBadge: boolean;
}
export interface AppPersonalInfo {
  /**
   * How you'd like to be addressed.
   */
  name?: string;
  /**
   * For important notifications.
   */
  phoneNumber?: string;
  address?: AppAddress;
}
export interface AppAddress {
  street?: string;
  street2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: "US" | "CA" | "MX" | "GB" | "AU" | "DE" | "FR" | "JP" | "CN" | "IN" | "BR" | "other";
}
export interface AppProject {
  name: string;
  directories: string[];
  color: string;
}
