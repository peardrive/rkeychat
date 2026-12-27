/**
 * The room a page leaves for the bars that float over it (the title bar at the top, the dock at the bottom), in px.
 * A page that scrolls reads it and starts and ends its content that far in, so the content runs on behind the bars
 * (Guy, 2026-12-27: "the content should scroll behind it in the exact same way that it scrolls behind the text input
 * bar"). Null: nothing floats over this page, it is laid out between its bars as before.
 */
import { createContext, useContext } from 'react';

export type ChromeRoomPx = { top: number; bottom: number };
export const ChromeRoom = createContext<ChromeRoomPx | null>(null);
export const useChromeRoom = () => useContext(ChromeRoom);
