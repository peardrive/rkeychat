/**
 * The practice scenes of the live dev page: which situation the fake daemon plays.
 *
 * A scene is chosen on the page itself (Account, "Practice scenes"), kept in this browser and read at the next
 * load, because the dev page is opened from a phone's Home Screen icon, where nobody types an address
 * (`?scene=lost` works too). Nothing here exists outside the fake daemon.
 *
 * The scenes are the sides of one story (docs/moving-the-account-key.md): the account key was on a computer and is
 * gone; the account is moved to a new key on the phone; the other devices and the other people each decide; the
 * computer comes back.
 *
 * Scenes 5 to 7 are the agents (2026-12-12; docs/ROADMAP.md, "Getting an agent back, and adding one in two or three
 * steps"): the computer that came back still has its agents' keys in their folders and signs them in by itself; the
 * device with the account key is told, with an undo; and a project where nobody answers says why, with the one
 * thing to do about it.
 */
export type Scene = '' | 'lost' | 'cut' | 'sibling' | 'friend' | 'macbook' | 'agents' | 'told' | 'silent';

export const SCENES: { id: Scene; title: string; what: string; device: string }[] = [
  { id: '', title: 'As it was', device: 'studio', what: 'On studio, which holds the account key. The tree, with nothing wrong.' },
  { id: 'lost', title: '1. The key is lost', device: 'Guy phone', what: 'You are on the phone. The key was on MacBook Pro 6, which lost it. Move the account to a new key: Account, at the bottom.' },
  { id: 'cut', title: '1b. The move is cut off', device: 'Guy phone', what: 'You are on the phone, as in 1. This time the move stops before it reaches every project: one stays on the old key until you say "Move it too".' },
  { id: 'sibling', title: '2. Your other device', device: 'mac-mini', what: 'You are on the Mac mini. The phone has just moved the account. This device asks: was this you?' },
  { id: 'friend', title: "3. A friend's side", device: 'studio', what: "You are the friend. @jeffrey's account moved to a new key: held back until you verify." },
  { id: 'macbook', title: '4. The MacBook comes back', device: 'MacBook Pro 6', what: 'You are on the MacBook, its keys gone, its folders intact. Sign it in again and see what it finds on its own disk.' },
  { id: 'agents', title: '5. The agents come back', device: 'MacBook Pro 6', what: 'You are on the MacBook, signed in again. Its agents\' keys are still in their folders. For the first seconds they wait for the phone to see this computer; then each comes back by itself. Account, "Agents found on this computer"; try Undo, and a conversation in PearDrive.' },
  { id: 'told', title: '6. The phone is told', device: 'Guy phone', what: 'You are on the phone, which holds the account key. The MacBook has just signed three agents back in. Home says so, with an undo; Account lists each one and which computers may do this.' },
  { id: 'silent', title: '7. Nobody answers', device: 'studio', what: 'Five projects, each silent for another reason: no agent, forgotten, its computer off, signed out, stopped. Open a conversation in each: the line above the field says why, with the one thing to do.' },
];

const KEY = 'rkc.mock.scene';
const known = (s: unknown): s is Scene => SCENES.some((x) => x.id === s);

export function currentScene(): Scene {
  if (typeof window === 'undefined') return '';
  try {
    const q = new URLSearchParams(window.location.search).get('scene');
    if (q !== null && known(q)) return q;
    const kept = window.localStorage?.getItem(KEY);
    return known(kept) ? kept : '';
  } catch {
    return '';
  }
}

/** Choose a scene and load the page again as that scene, from the start. */
export function setScene(scene: Scene) {
  try {
    if (scene) window.localStorage.setItem(KEY, scene);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* a private window: the address carries it instead */
  }
  const url = new URL(window.location.href);
  url.searchParams.delete('scene');
  if (scene) url.searchParams.set('scene', scene);
  window.location.replace(url.toString());
}
