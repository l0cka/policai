export type WorkbenchTab = 'overview' | 'tracker' | 'systems' | 'review' | 'gaps' | 'audit';

export const VALID_TABS: ReadonlySet<WorkbenchTab> = new Set<WorkbenchTab>([
  'overview',
  'tracker',
  'systems',
  'review',
  'gaps',
  'audit',
]);

export const WORKBENCH_TAB_ORDER: readonly WorkbenchTab[] = [
  'overview',
  'tracker',
  'systems',
  'review',
  'gaps',
  'audit',
];

export function parseInitialTab(value: string | string[] | null | undefined): WorkbenchTab {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && VALID_TABS.has(raw as WorkbenchTab)) {
    return raw as WorkbenchTab;
  }
  return 'overview';
}
