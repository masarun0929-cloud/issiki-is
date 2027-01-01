/** 音量まわりの小さなヘルパー */
import { icon } from '../icons.js';
import { LS_VOLUME_KEY } from './state.js';

export const _storedVol = () => Math.max(0, Math.min(100, parseInt(localStorage.getItem(LS_VOLUME_KEY) ?? '100') || 100));
export const _saveVol = v => localStorage.setItem(LS_VOLUME_KEY, String(v));
export const _volIcon = () => icon('volume');
