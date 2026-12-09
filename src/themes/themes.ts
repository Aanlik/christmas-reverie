import type { ThemeId } from '../app/types.ts';

export interface ThemePalette {
  id: ThemeId;
  nameZh: string;
  nameEn: string;
  bgDeep: string;
  bgMid: string;
  primary: string;
  highlight: string;
  accent: string;
  treeColors: [string, string, string, string];
  seaCrest: string;
  seaMid: string;
  seaDeep: string;
  ribbonColor: string;
  diamondColor: string;
  northStarColor: string;
  auroraTop: string;
  auroraBottom: string;
  fireworkPalette: [string, string, string, string];
  uiAccent: string;
}

export const THEMES: Record<ThemeId, ThemePalette> = {
  'silver-diamond': {
    id: 'silver-diamond',
    nameZh: '星海银钻',
    nameEn: 'Silver Diamond',
    bgDeep: '#101827',
    bgMid: '#182844',
    primary: '#849DBB',
    highlight: '#F5FCFF',
    accent: '#C9DEEF',
    treeColors: ['#F5FCFF', '#C9DEEF', '#849DBB', '#5878A2'],
    seaCrest: '#F5FCFF',
    seaMid: '#849DBB',
    seaDeep: '#1D3354',
    ribbonColor: '#DDF2FF',
    diamondColor: '#E8F7FF',
    northStarColor: '#F5FCFF',
    auroraTop: '#294870',
    auroraBottom: '#101827',
    fireworkPalette: ['#F5FCFF', '#C9DEEF', '#849DBB', '#A8D8FF'],
    uiAccent: '#C9DEEF',
  },
  'champagne-gold': {
    id: 'champagne-gold',
    nameZh: '香槟鎏金',
    nameEn: 'Champagne Gold',
    bgDeep: '#1C1510',
    bgMid: '#302217',
    primary: '#85613A',
    highlight: '#FFF0CA',
    accent: '#DAB675',
    treeColors: ['#FFF0CA', '#DAB675', '#B0844D', '#85613A'],
    seaCrest: '#FFF0CA',
    seaMid: '#DAB675',
    seaDeep: '#5C4024',
    ribbonColor: '#FFE8B0',
    diamondColor: '#FFF3D4',
    northStarColor: '#FFF5DA',
    auroraTop: '#5E4124',
    auroraBottom: '#1C1510',
    fireworkPalette: ['#FFF0CA', '#DAB675', '#FFC875', '#85613A'],
    uiAccent: '#DAB675',
  },
  'rose-wish': {
    id: 'rose-wish',
    nameZh: '玫瑰星愿',
    nameEn: 'Rose Wish',
    bgDeep: '#351D3D',
    bgMid: '#4E2955',
    primary: '#AD5C89',
    highlight: '#FFE8ED',
    accent: '#F5AFC5',
    treeColors: ['#FFE8ED', '#F5AFC5', '#AD5C89', '#7D416E'],
    seaCrest: '#FFE8ED',
    seaMid: '#F5AFC5',
    seaDeep: '#6A2E57',
    ribbonColor: '#FFD6E3',
    diamondColor: '#FFEDF2',
    northStarColor: '#FFF2F6',
    auroraTop: '#763B6B',
    auroraBottom: '#351D3D',
    fireworkPalette: ['#FFE8ED', '#F5AFC5', '#AD5C89', '#FFC2D9'],
    uiAccent: '#F5AFC5',
  },
  'emerald-aurora': {
    id: 'emerald-aurora',
    nameZh: '翡翠极光',
    nameEn: 'Emerald Aurora',
    bgDeep: '#071F1C',
    bgMid: '#0D352E',
    primary: '#16705C',
    highlight: '#F2D38C',
    accent: '#59D6A0',
    treeColors: ['#F2D38C', '#59D6A0', '#2AA37C', '#16705C'],
    seaCrest: '#F2D38C',
    seaMid: '#59D6A0',
    seaDeep: '#0F4D3F',
    ribbonColor: '#F2D38C',
    diamondColor: '#B8F5DA',
    northStarColor: '#FFF2C6',
    auroraTop: '#16705C',
    auroraBottom: '#071F1C',
    fireworkPalette: ['#F2D38C', '#59D6A0', '#16705C', '#9AF0C7'],
    uiAccent: '#59D6A0',
  },
  'cyber-era': {
    id: 'cyber-era',
    nameZh: '赛博纪元',
    nameEn: 'Cyber Era',
    bgDeep: '#090B24',
    bgMid: '#18184A',
    primary: '#4736E8',
    highlight: '#00CFFF',
    accent: '#F54BDE',
    treeColors: ['#00CFFF', '#F54BDE', '#6A5BFF', '#4736E8'],
    seaCrest: '#00CFFF',
    seaMid: '#4736E8',
    seaDeep: '#1E1452',
    ribbonColor: '#00CFFF',
    diamondColor: '#B7F4FF',
    northStarColor: '#9CF5FF',
    auroraTop: '#4736E8',
    auroraBottom: '#090B24',
    fireworkPalette: ['#00CFFF', '#F54BDE', '#7D6BFF', '#FFFFFF'],
    uiAccent: '#00CFFF',
  },
  'cosmic-core': {
    id: 'cosmic-core',
    nameZh: '宇宙星核',
    nameEn: 'Cosmic Core',
    bgDeep: '#080C20',
    bgMid: '#1A244D',
    primary: '#394E91',
    highlight: '#FFDB9A',
    accent: '#9B7ACF',
    treeColors: ['#FFDB9A', '#9B7ACF', '#5D76C2', '#394E91'],
    seaCrest: '#FFDB9A',
    seaMid: '#9B7ACF',
    seaDeep: '#1E2A5C',
    ribbonColor: '#FFDB9A',
    diamondColor: '#FDE8BF',
    northStarColor: '#FFE5B4',
    auroraTop: '#394E91',
    auroraBottom: '#080C20',
    fireworkPalette: ['#FFDB9A', '#9B7ACF', '#394E91', '#FFF0D4'],
    uiAccent: '#FFDB9A',
  },
};

export const THEME_ORDER: ThemeId[] = [
  'silver-diamond',
  'champagne-gold',
  'rose-wish',
  'emerald-aurora',
  'cyber-era',
  'cosmic-core',
];

export function getNextThemeId(current: ThemeId): ThemeId {
  const idx = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
}

export function getPrevThemeId(current: ThemeId): ThemeId {
  const idx = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(idx - 1 + THEME_ORDER.length) % THEME_ORDER.length];
}
