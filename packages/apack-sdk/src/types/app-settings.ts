// Generated from the host app definition. Run npx tsx scripts/app-settings-types.ts.
export interface AppSettings {
  /**
   * System matches your computer’s setting.
   */
  appearance: "system" | "dark" | "light";
  /**
   * The shortcuts that differ from their defaults, by the name of the command: cmd+shift+k, or null for no shortcut.
   */
  shortcuts: {
    [k: string]: string | null;
  };
  attention: AppAttention;
  personal: AppPersonalInfo;
  projects: AppProject[];
}
export interface AppAttention {
  /**
   * Shown while you’re in another app. Click one to go to what it’s about.
   */
  notifications: boolean;
  /**
   * The number of things waiting for you. On macOS, apack needs permission to send notifications. Not available on Windows.
   */
  dockBadge: boolean;
}
export interface AppPersonalInfo {
  /**
   * How you'd like to be addressed.
   */
  name?: string;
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
