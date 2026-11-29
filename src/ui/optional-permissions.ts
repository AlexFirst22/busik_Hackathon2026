import { useEffect, useState } from 'react';
import { OPTIONAL_PERMISSIONS } from './manifest-permissions';
import type { OptionalPermission } from './manifest-permissions';

export { OPTIONAL_PERMISSIONS };
export type { OptionalPermission };

export type GrantedPermissions = Record<OptionalPermission, boolean>;

export async function grantedPermissions(): Promise<GrantedPermissions> {
  const entries = await Promise.all(
    OPTIONAL_PERMISSIONS.map(
      async p => [p, await chrome.permissions.contains({ permissions: [p] }).catch(() => false)] as const,
    ),
  );
  return Object.fromEntries(entries) as GrantedPermissions;
}

export function useGrantedPermissions(): GrantedPermissions | null {
  const [granted, setGranted] = useState<GrantedPermissions | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => void grantedPermissions().then(g => live && setGranted(g));
    read();
    chrome.permissions.onAdded.addListener(read);
    chrome.permissions.onRemoved.addListener(read);
    return () => {
      live = false;
      chrome.permissions.onAdded.removeListener(read);
      chrome.permissions.onRemoved.removeListener(read);
    };
  }, []);
  return granted;
}

export function allGranted(granted: GrantedPermissions | null): boolean {
  return !!granted && OPTIONAL_PERMISSIONS.every(p => granted[p]);
}

export function requestOptionalPermissions(
  permissions: readonly OptionalPermission[] = OPTIONAL_PERMISSIONS,
): Promise<boolean> {
  try {
    return chrome.permissions.request({ permissions: [...permissions] }).catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}
