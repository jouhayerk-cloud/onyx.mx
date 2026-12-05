

/** The Google Sheet the Sheets button syncs Book 826 into (fixed in the Apps Script as BOOK826_SHEET_ID). */
export const BOOK826_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1pNoywGi8WXX7fFfSSVYnOsNXrsz04ox-g1l4CjSc21s/edit';

export const SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbz7HTsC9FEqbJ0jiMLjk327q4Qo07SWPh2zZzu7V4vjvdqOcc0iwsrtBWWvywRz_Jn5xw/exec';

/**
 * MXN per USD. The single fallback for every price calculation.
 *
 * The live value comes from exchangeRateAtom (or a finance row's own exchange_rate
 * where one was recorded); this is what applies when neither is available. It used
 * to be written inline at ~20 call sites as 20, 19, 18 or even 1, so the same item
 * priced differently depending on which screen you looked at.
 */
export const DEFAULT_EXCHANGE_RATE = 17.0;

export const colors = [
  'rgb(0, 0, 0)',
  'rgb(255, 255, 255)',
  'rgb(213, 40, 40)',
  'rgb(250, 123, 23)',
  'rgb(240, 186, 17)',
  'rgb(8, 161, 72)',
  'rgb(26, 115, 232)',
  'rgb(161, 66, 244)',
];

export const vendors = {
  // Multi-letter codes (Primary Vendors) - Sorted by length descending to prevent greedy matching
  JM: { name: 'JOSE MEZA', color: '#6BCEBB' },
  EM: { name: 'EMMANUEL DE LOS SANTOS', color: '#00AEEF' },
  CA: { name: 'CARLOS ARENAS', color: '#85C1E9' },
  AN: { name: 'ANGEL CABRERA', color: '#FFED00' },
  SU: { name: 'SUSANA', color: '#B19CD9' },
  TE: { name: 'TELLEZ TALLER', color: '#D11C7E' },
  DH: { name: 'DELFINO HERNANDEZ', color: '#8DC63F' },
  ML: { name: 'MARIA LUISA', color: '#F9A17A' },
  GE: { name: 'GERARDO DE GANTE', color: '#F7941D' },
  FR: { name: 'FOUNTAIN ROCK', color: '#F36F21' },
  ET: { name: 'EDUARDO TELLEZ', color: '#636466' },
  AM: { name: 'ALEJANDRO MEZA', color: '#A89285' },
  BT: { name: 'BERNARDO', color: '#603913' },
  RF: { name: 'ROBERTO FLORITA', color: '#00A591' },
  GS: { name: 'GIFT STORE', color: '#FFCB05' },
  CP: { name: 'CANTERA PUEBLA', color: '#A01E5D' },
  GM: { name: 'GEMA MARTIN', color: '#E6194B' },
  MM: { name: 'MARGARITA MEZA', color: '#911EB4' },
  IH: { name: 'ISMAEL HUERTA', color: '#F3FF94' },
  ON: { name: 'ONYX', color: '#4B5563' },
  SIMONA: { name: 'SIMONA', color: '#E6194B' },
  JUAN: { name: 'JUAN', color: '#3C89D0' },
  
  // Single-letter codes (Internal/Archive)
  R: { name: 'RAMSES', color: '#737104' },
  M: { name: 'MARTHA', color: '#4f2068' },
  W: { name: 'WAYNE', color: '#e67e22' },
  C: { name: 'CHAD', color: '#d35400' },
};

export const appUsers = {
  R: { name: 'RAMSES', role: 'Admin' as const, pin: '77553', email: 'ramses@jouhayerk.com' },
};

export type WorkbookTabId = 'inventory' | 'archive' | 'finance' | 'production' | 'logistics' | 'database';
export const WORKBOOK_TABS: { id: WorkbookTabId; label: string; color: string; version?: string; roles: string[] }[] = [
  { id: 'inventory', label: 'WORKBOOK 326', color: '#6BCEBB', version: '326', roles: ['Developer', 'Admin', 'Vendor'] },
  { id: 'archive', label: 'ARCHIVE 825', color: '#a9d08e', version: '825', roles: ['Developer', 'Admin', 'Client'] },
  { id: 'finance', label: 'FINANCE', color: '#00AEEF', version: '326', roles: ['Developer', 'Admin'] },
  { id: 'production', label: 'PRODUCTION', color: '#FFED00', version: '326', roles: ['Developer', 'Admin', 'Vendor'] },
  { id: 'logistics', label: 'LOGISTICS', color: '#8DC63F', version: '326', roles: ['Developer', 'Admin', 'Client'] },
  { id: 'database', label: 'DATABASE', color: '#AEE6F5', version: '326', roles: ['Developer'] },
];

function hexToRgb(hex: string) {
  const r = parseInt(hex.substring(1, 3), 16);
  const g = parseInt(hex.substring(3, 5), 16);
  const b = parseInt(hex.substring(5, 7), 16);
  return [r, g, b];
}

export const segmentationColors = [
  '#E6194B',
  '#3C89D0',
  '#3CB44B',
  '#FFE119',
  '#911EB4',
  '#42D4F4',
  '#F58231',
  '#F032E6',
  '#BFEF45',
  '#469990',
];
export const segmentationColorsRgb = segmentationColors.map((c) => hexToRgb(c));

export const lineOptions = {
  size: 8,
  thinning: 0,
  smoothing: 0,
  streamline: 0,
  simulatePressure: false,
};

export const defaultPromptParts = {
  '2D bounding boxes': [
    'Detect',
    'items',
    ', with no more than 20 items. Output a json list where each entry contains the 2D bounding box in "box_2d" and a text label in "label".',
  ],
  'Segmentation masks': [
    `Give the segmentation masks for`,
    'all objects',
    `. Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", the segmentation mask in key "mask", and the text label in the key "label". Use descriptive labels.`,
  ],
  '3D bounding boxes': [
    'Output in json. Detect the 3D atextrabounding boxes of ',
    'items',
    ', output no more than 10 items. Return a list where each entry contains the object name in "label" and its 3D bounding box in "box_3d".',
  ],
  Points: [
    'Point to the',
    'items',
    ' with no more than 10 items. The answer should follow the json format: [{"point": <point>, "label": <label1>}, ...]. The points are in [y, x] format normalized to 0-1000.',
  ],
};

export const defaultPrompts = {
  '2D bounding boxes': defaultPromptParts['2D bounding boxes'].join(' '),
  '3D bounding boxes': defaultPromptParts['3D bounding boxes'].join(' '),
  'Segmentation masks': defaultPromptParts['Segmentation masks'].join(''),
  Points: defaultPromptParts.Points.join(' '),
};

const safetyLevel = 'only_high';

export const safetySettings = new Map();

safetySettings.set('harassment', safetyLevel);
safetySettings.set('hate_speech', safetyLevel);
safetySettings.set('sexually_explicit', safetyLevel);
safetySettings.set('dangerous_content', safetyLevel);
safetySettings.set('civic_integrity', safetyLevel);

export const imageOptions = [
  'https://storage.googleapis.com/maker-suite-media/L-vision/creative/image-analysis-1.jpg',
  'https://storage.googleapis.com/maker-suite-media/L-vision/creative/image-analysis-2.jpg',
  'https://storage.googleapis.com/maker-suite-media/L-vision/creative/image-analysis-3.jpg',
  'https://storage.googleapis.com/maker-suite-media/L-vision/creative/image-analysis-4.jpg',
  'https://storage.googleapis.com/maker-suite-media/L-vision/creative/image-analysis-5.jpg',
  'https://storage.googleapis.com/maker-suite-media/L-vision/creative/image-analysis-6.jpg',
];