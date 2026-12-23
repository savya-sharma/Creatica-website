import { DiwaliIntro } from "./diwali/loader/DiwaliIntro";

// The entry loader's festival scenes, by the id a festival's theme names
// (registry.js `theme.loader.scene`). IntroLoader.jsx uses the one named by
// the active festival in place of its default; with no festival (or
// no scene named) it runs exactly as it always has. A scene has:
// ready, lost, setLoad(0..1) for the count, play(duration, ease) for its
// opening, and dispose(). (The default has setOpen() in place of play().)
export const LOADER_SCENES = {
  diwali: DiwaliIntro,
};
