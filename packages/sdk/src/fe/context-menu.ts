import type { Component } from 'vue';

export interface ContextMenuItem {
  label: string;
  icon?: Component;
  event: { type: string; [key: string]: unknown };
  separator?: boolean;
  isActive?: boolean;
  confirm?: string;
}
