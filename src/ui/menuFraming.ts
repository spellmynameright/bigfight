// The menu and the Origins fight use different world units. These values
// describe the same shot in both cameras, with the actor standing at y = 0.
export const FRAME_HEIGHT = 2.35;
export const MENU_SPAN = FRAME_HEIGHT * 1.05;
export const FOOT_ROOM = .42;
export const CAMERA_RISE = .35;
export const INTRO_SCALE = 1.03;
export const INTRO_TURN = .38;
export const portraitFit = (height: number) => FRAME_HEIGHT * .72 / Math.max(1.2, height);
