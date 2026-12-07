/** What a device is, for drawing it (DeviceTile.tsx). Plain data, no React, so the logic around it can be tested. */
export type DeviceKind = 'phone' | 'laptop' | 'desktop' | 'server';

/** A device to choose among: its key (its ref), its name, its kind, online (null: not known), this device. */
export interface DeviceChoice {
  key: string;
  name: string;
  kind: DeviceKind;
  online: boolean | null;
  here?: boolean;
}

/** A device's kind from its name, for its glyph: good enough until devices say what they are. */
export function deviceKind(name: string, opts: { phone?: boolean } = {}): DeviceKind {
  if (opts.phone || /phone|android|pixel|galaxy|ipad/i.test(name)) return 'phone';
  if (/book|laptop|thinkpad|xps/i.test(name)) return 'laptop';
  if (/zorin|linux|ubuntu|fedora|debian|server|box|nas|pi\b/i.test(name)) return 'server';
  return 'desktop';
}
