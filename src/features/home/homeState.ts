import { atom } from 'jotai';
import { nullableAtom } from '../../lib/atoms';
import type { Area } from '../welcome/ChanMascotSprite';

export type HomeStageTab = 'canvas' | 'search' | 'viewer' | 'print';
export type HomeMobileTab = 'chat' | HomeStageTab;

export const homeActiveStageAtom = atom<HomeStageTab>('canvas');
export const homeMobileTabAtom = atom<HomeMobileTab>('canvas');

export const homeLauncherOpenAtom = atom<boolean>(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
);

export const homeInspectedIdsAtom = atom<(string | number)[]>([]);
export const homeInspectedTitleAtom = atom<string>('Item Viewer');

export const homePrintStagedIdsAtom = atom<string[]>([]);
export const homePrintFormatAtom = atom<string>('compact');

export const homeSearchQueryAtom = atom<string>('');
export const homeSelectedVendorsAtom = atom<string[]>([]);
export const homeSplitInspectorAtom = atom<boolean>(true);

export const homeFocusedAreaAtom = nullableAtom<Area>();
export const homeResetCanvasNonceAtom = atom<number>(0);
