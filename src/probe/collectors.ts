export interface ProbeRow {
  label: string;
  value: string;
}

export interface ProbeGroup {
  id: string;
  title: string;
  rows: ProbeRow[];
}

type ExtendedNavigator = Navigator & {
  deviceMemory?: number;
  connection?: {
    effectiveType?: string;
    downlink?: number;
    rtt?: number;
    saveData?: boolean;
  };
  standalone?: boolean;
  globalPrivacyControl?: boolean;
};

const nav = () => navigator as ExtendedNavigator;

function value(input: unknown): string {
  if (input === undefined) return 'unavailable';
  if (input === null) return 'null';
  if (typeof input === 'string') return input || 'empty';
  if (typeof input === 'number' || typeof input === 'boolean' || typeof input === 'bigint') {
    return String(input);
  }
  if (Array.isArray(input)) return input.length ? input.join(', ') : '[]';
  try {
    return JSON.stringify(input);
  } catch {
    return String(input);
  }
}

function row(label: string, input: unknown): ProbeRow {
  return { label, value: value(input) };
}

function unavailableRow(label: string): ProbeRow {
  return row(label, 'probing…');
}

function readableBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return 'unavailable';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function storageRows(storage: Storage | undefined): ProbeRow[] {
  if (!storage) return [row('status', 'unavailable')];
  try {
    let bytes = 0;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      const stored = storage.getItem(key) ?? '';
      keys.push(key);
      bytes += key.length + stored.length;
    }
    return [
      row('status', 'available'),
      row('items', storage.length),
      row('estimated text size', readableBytes(bytes * 2)),
      row('keys', keys.length ? keys.join(', ') : 'none'),
    ];
  } catch (error) {
    return [row('status', `blocked: ${String(error)}`)];
  }
}

function canvasFingerprint(): ProbeRow[] {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 220;
    canvas.height = 54;
    const context = canvas.getContext('2d');
    if (!context) return [row('2D canvas', 'unavailable')];
    context.textBaseline = 'top';
    context.font = '16px Arial';
    context.fillStyle = '#03ff65';
    context.fillRect(4, 4, 80, 18);
    context.fillStyle = '#04110a';
    context.fillText('SNOW//CRASH ◈ 123', 8, 8);
    const source = canvas.toDataURL();
    let hash = 2166136261;
    for (let i = 0; i < source.length; i++) {
      hash ^= source.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return [row('2D canvas hash', (hash >>> 0).toString(16).padStart(8, '0'))];
  } catch (error) {
    return [row('2D canvas', `blocked: ${String(error)}`)];
  }
}

function webglRows(): ProbeRow[] {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!context) return [row('WebGL', 'unavailable')];
    const debug = context.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug
      ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      : context.getParameter(context.RENDERER);
    const vendor = debug
      ? context.getParameter(debug.UNMASKED_VENDOR_WEBGL)
      : context.getParameter(context.VENDOR);
    return [
      row('WebGL API', context instanceof WebGL2RenderingContext ? 'WebGL2' : 'WebGL'),
      row('GPU renderer', renderer),
      row('GPU vendor', vendor),
      row('GL version', context.getParameter(context.VERSION)),
      row('GLSL version', context.getParameter(context.SHADING_LANGUAGE_VERSION)),
      row('max texture size', context.getParameter(context.MAX_TEXTURE_SIZE)),
    ];
  } catch (error) {
    return [row('WebGL', `blocked: ${String(error)}`)];
  }
}

function mediaRows(): ProbeRow[] {
  const audio = document.createElement('audio');
  const video = document.createElement('video');
  return [
    row('audio element', Boolean(audio)),
    row('video element', Boolean(video)),
    row('audio opus', audio.canPlayType('audio/ogg; codecs="opus"') || 'no'),
    row('audio mp3', audio.canPlayType('audio/mpeg') || 'no'),
    row('video h264', video.canPlayType('video/mp4; codecs="avc1.42E01E"') || 'no'),
    row('video webm', video.canPlayType('video/webm; codecs="vp8, vorbis"') || 'no'),
    row('mediaDevices API', 'mediaDevices' in navigator),
    row('supported constraints',
      navigator.mediaDevices?.getSupportedConstraints
        ? Object.keys(navigator.mediaDevices.getSupportedConstraints()).join(', ')
        : 'unavailable'),
    row('plugin count', navigator.plugins?.length ?? 'unavailable'),
    row('mime type count', navigator.mimeTypes?.length ?? 'unavailable'),
  ];
}

function permissionNames(): string[] {
  return ['camera', 'microphone', 'geolocation', 'notifications', 'clipboard-read', 'clipboard-write'];
}

export function collectCurated(): ProbeGroup[] {
  const n = nav();
  const connection = n.connection;
  const locale = Intl.DateTimeFormat().resolvedOptions();
  const visual = window.visualViewport;
  const screenOrientation = screen.orientation;

  return [
    {
      id: 'navigator',
      title: 'NAVIGATOR',
      rows: [
        row('user agent', n.userAgent),
        row('platform', n.platform),
        row('vendor', n.vendor),
        row('language', n.language),
        row('languages', n.languages),
        row('cookies enabled', n.cookieEnabled),
        row('online', n.onLine),
        row('webdriver', n.webdriver),
        row('do not track', n.doNotTrack),
        row('global privacy control', n.globalPrivacyControl),
        row('CPU logical cores', n.hardwareConcurrency),
        row('device memory', n.deviceMemory ? `${n.deviceMemory} GB` : 'unavailable'),
        row('touch points', n.maxTouchPoints),
        row('connection type', connection?.effectiveType),
        row('connection downlink', connection?.downlink ? `${connection.downlink} Mb/s` : 'unavailable'),
        row('connection RTT', connection?.rtt ? `${connection.rtt} ms` : 'unavailable'),
        row('save-data request', connection?.saveData),
      ],
    },
    {
      id: 'screen',
      title: 'SCREEN / WINDOW',
      rows: [
        row('screen resolution', `${screen.width} × ${screen.height}`),
        row('available resolution', `${screen.availWidth} × ${screen.availHeight}`),
        row('color depth', screen.colorDepth),
        row('pixel depth', screen.pixelDepth),
        row('device pixel ratio', window.devicePixelRatio),
        row('inner viewport', `${window.innerWidth} × ${window.innerHeight}`),
        row('outer window', `${window.outerWidth} × ${window.outerHeight}`),
        row('screen position', `${window.screenX}, ${window.screenY}`),
        row('orientation', screenOrientation?.type),
        row('visual viewport scale', visual?.scale),
        row('visual viewport', visual ? `${visual.width} × ${visual.height}` : 'unavailable'),
      ],
    },
    {
      id: 'locale',
      title: 'TIME / LOCALE',
      rows: [
        row('IANA timezone', locale.timeZone),
        row('timezone offset', new Date().getTimezoneOffset()),
        row('locale', locale.locale),
        row('calendar', locale.calendar),
        row('numbering system', locale.numberingSystem),
        row('local time', new Date().toLocaleString()),
        row('UTC time', new Date().toISOString()),
        row('date format sample', new Intl.DateTimeFormat().format(new Date())),
        row('currency sample', new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(1234.56)),
      ],
    },
    {
      id: 'storage',
      title: 'STORAGE / CACHE',
      rows: [
        ...storageRows(localStorage).map((item) => ({ ...item, label: `localStorage ${item.label}` })),
        row('sessionStorage available', (() => { try { return Boolean(sessionStorage); } catch { return false; } })()),
        row('indexedDB API', 'indexedDB' in window),
        unavailableRow('storage estimate'),
        unavailableRow('Cache Storage names'),
        unavailableRow('IndexedDB databases'),
        unavailableRow('service worker registrations'),
        row('document cookies', document.cookie ? document.cookie.split(';').map((item) => item.split('=')[0].trim()).join(', ') : 'none/readable cookies unavailable'),
        row('history length', history.length),
        row('referrer', document.referrer || 'none'),
      ],
    },
    {
      id: 'graphics',
      title: 'GRAPHICS / FINGERPRINT',
      rows: [
        ...canvasFingerprint(),
        ...webglRows(),
        row('CSS pixel ratio', window.devicePixelRatio),
        row('hardware accelerated canvas', Boolean(document.createElement('canvas').getContext('webgl'))),
      ],
    },
    {
      id: 'media',
      title: 'MEDIA / FONTS',
      rows: mediaRows(),
    },
    {
      id: 'permissions',
      title: 'PERMISSIONS (STATE ONLY)',
      rows: permissionNames().map((name) => unavailableRow(name)),
    },
  ];
}

async function asyncStorageRows(): Promise<ProbeRow[]> {
  const rows: ProbeRow[] = [];
  try {
    if (navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      rows.push(row('storage usage', readableBytes(estimate.usage)));
      rows.push(row('storage quota', readableBytes(estimate.quota)));
      rows.push(row('storage usage ratio', estimate.quota ? `${((estimate.usage ?? 0) / estimate.quota * 100).toFixed(2)}%` : 'unavailable'));
    } else {
      rows.push(row('storage estimate', 'unavailable'));
    }
  } catch (error) {
    rows.push(row('storage estimate', `blocked: ${String(error)}`));
  }
  try {
    rows.push(row('Cache Storage names', 'caches' in window ? (await caches.keys()).join(', ') || 'none' : 'unavailable'));
  } catch (error) {
    rows.push(row('Cache Storage names', `blocked: ${String(error)}`));
  }
  try {
    const databases = 'databases' in indexedDB
      ? await (indexedDB as IDBFactory & { databases: () => Promise<IDBDatabaseInfo[]> }).databases()
      : [];
    rows.push(row('IndexedDB databases', databases.map((db) => db.name || 'unnamed').join(', ') || 'none'));
  } catch {
    rows.push(row('IndexedDB databases', 'unavailable'));
  }
  try {
    const registrations = navigator.serviceWorker?.getRegistrations
      ? await navigator.serviceWorker.getRegistrations()
      : [];
    rows.push(row('service worker registrations', registrations.map((registration) => registration.scope).join(', ') || 'none'));
  } catch {
    rows.push(row('service worker registrations', 'unavailable'));
  }
  return rows;
}

async function asyncPermissionRows(): Promise<ProbeRow[]> {
  if (!navigator.permissions?.query) return permissionNames().map((name) => row(name, 'unavailable'));
  return Promise.all(permissionNames().map(async (name) => {
    try {
      const result = await navigator.permissions.query({ name: name as PermissionName });
      return row(name, result.state);
    } catch {
      return row(name, 'unsupported');
    }
  }));
}

async function asyncMediaRows(): Promise<ProbeRow[]> {
  const commonFonts = ['Arial', 'Courier New', 'Georgia', 'Helvetica', 'Inter', 'Menlo', 'Monaco', 'Roboto', 'Times New Roman', 'Verdana'];
  const fonts = document.fonts?.check
    ? commonFonts.filter((font) => document.fonts.check(`12px "${font}"`))
    : [];
  const voices = 'speechSynthesis' in window ? window.speechSynthesis.getVoices() : [];
  return [
    row('available curated fonts', fonts.join(', ') || 'none reported'),
    row('speech synthesis voices', voices.length),
    row('speech voices', voices.map((voice) => voice.name).join(', ') || 'none'),
  ];
}

export async function collectAsync(): Promise<Record<string, ProbeRow[]>> {
  const [storage, permissions, media] = await Promise.all([
    asyncStorageRows(),
    asyncPermissionRows(),
    asyncMediaRows(),
  ]);
  return { storage, permissions, media };
}

function safeValue(target: object, key: string): string {
  try {
    const current = (target as Record<string, unknown>)[key];
    if (typeof current === 'function') return '[function]';
    if (current instanceof EventTarget) return `[${current.constructor.name}]`;
    if (current && typeof current === 'object') {
      if ('length' in current && typeof (current as { length?: unknown }).length === 'number') {
        return `[${current.constructor.name}; length=${(current as { length: number }).length}]`;
      }
      return `[${current.constructor?.name ?? 'object'}]`;
    }
    return value(current);
  } catch (error) {
    return `[throws: ${String(error)}]`;
  }
}

function dumpObject(label: string, target: object): ProbeGroup {
  const names = new Set<string>();
  let current: object | null = target;
  while (current && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) names.add(name);
    current = Object.getPrototypeOf(current) as object | null;
  }
  const rows = [...names]
    .sort()
    .map((name) => row(name, safeValue(target, name)));
  return { id: `full-${label}`, title: `FULL ${label.toUpperCase()}`, rows };
}

export async function collectFullDump(): Promise<ProbeGroup[]> {
  const groups = [
    dumpObject('navigator', navigator),
    dumpObject('screen', screen),
    dumpObject('location', location),
    dumpObject('document', document),
    dumpObject('performance', performance),
    dumpObject('window', window),
  ];
  const storageRows: ProbeRow[] = [];
  for (const [name, storage] of [['localStorage', localStorage], ['sessionStorage', sessionStorage] ] as [string, Storage][]) {
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key) storageRows.push(row(`${name}.${key}`, storage.getItem(key)));
      }
    } catch (error) {
      storageRows.push(row(name, `blocked: ${String(error)}`));
    }
  }
  groups.push({ id: 'full-storage-values', title: 'FULL STORAGE VALUES', rows: storageRows });
  const asyncGroups = await collectAsync();
  groups.push({ id: 'full-async', title: 'FULL ASYNC RESULTS', rows: Object.entries(asyncGroups).flatMap(([group, rows]) => rows.map((item) => row(`${group}.${item.label}`, item.value))) });
  return groups;
}
