export const DEFAULTS = {
  theme: 'dark',
  bgType: 'gradient', c1: '#f7b57c', c2: '#e58fb0', c3: '#7a6fc9', use3: true, angle: 180,
  imgDesk: null, imgPhone: null, dim: 10, sparkle: false,
  pageStyle: 'document', pageColor: '#ffffff', opacity: 70, blur: 8,
  textMode: 'solid', textColor: '#2b2140', t1: '#7a3cff', t2: '#ff5fa2', tAngle: 90,
  font: 'Lora', fontSize: 19, width: 760,
  viz: 'off', vizColor: '#ffffff',
};

// Page styles carry their own paper colour so switching style looks right immediately.
export const PAGE_STYLES = {
  document: { label: 'Document', pageColor: '#ffffff' },
  lined: { label: 'Lined', pageColor: '#ffffff' },
  notebook: { label: 'Notebook', pageColor: '#fbefb4' },
};

export const BG_GRADIENTS = [
  ['Sunset', '#f7b57c', '#e58fb0', '#7a6fc9', 180],
  ['Peach', '#ffd3a5', '#fd6585', null, 135],
  ['Lagoon', '#43cea2', '#185a9d', null, 135],
  ['Aurora', '#0b1026', '#2a6f6f', '#7ee8c7', 200],
  ['Lavender', '#e0c3fc', '#8ec5fc', null, 135],
  ['Night drive', '#070b1e', '#2a1650', '#0e3a5a', 200],
  ['Candy', '#ffd6e8', '#d6e4ff', '#dcffe4', 135],
  ['Ember', '#2b0a0a', '#8a1f1f', '#f39c4a', 160],
  ['Forest', '#0f2a1d', '#2e5e3e', '#a8c69f', 180],
  ['Mono', '#1a1a1a', '#4a4a4a', null, 180],
];

export const BG_SOLIDS = ['#f4efe6', '#dfe7ef', '#e8f3e8', '#fde2e4', '#2a2a2a', '#11131c', '#1d2b3a', '#3b2c1f'];

export const TEXT_SOLIDS = ['#1c1c1c', '#2b2140', '#1f2a44', '#3b2c1f', '#5a2a5a', '#1e4d3a', '#7a1f1f', '#ffffff', '#e7e9ff', '#ecdfc8'];

export const TEXT_GRADIENTS = [
  ['Violet pop', '#7a3cff', '#ff5fa2'],
  ['Ocean', '#1e6fd9', '#18b4a6'],
  ['Sunset', '#ff7a45', '#c2358a'],
  ['Moss', '#2e5e3e', '#8a9a3c'],
  ['Ink', '#1c1c1c', '#4b4f7a'],
  ['Frost', '#e7e9ff', '#9fd8ff'],
];

export const FONTS = [
  ['Lora', 'Lora (serif)'],
  ['Crimson Pro', 'Crimson Pro (book serif)'],
  ['Merriweather', 'Merriweather (serif)'],
  ['Inter', 'Inter (clean sans)'],
  ['Nunito', 'Nunito (rounded sans)'],
  ['Special Elite', 'Special Elite (typewriter)'],
  ['Patrick Hand', 'Patrick Hand (neat handwriting)'],
  ['Caveat', 'Caveat (loose handwriting)'],
  ['JetBrains Mono', 'JetBrains Mono (mono)'],
];
