/**
 * Platform detection for displaying the correct keyboard-modifier glyph.
 * Behavior is unchanged across platforms — `metaKey || ctrlKey` is checked
 * either way; this only affects the *label* shown to the user.
 *
 * Uses navigator.platform (still the most cross-browser API for Apple
 * detection today; userAgentData.platform isn't in Safari yet). Worst-case
 * misdetection shows the wrong glyph — never breaks the binding.
 */
export const isApple = (() => {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad/.test(navigator.platform);
})();

/** Symbol for the "command/control" modifier on this platform. */
export const MOD_KEY = isApple ? "⌘" : "Ctrl";

/** Symbol for the Enter/Return key — same on both platforms but kept here for symmetry. */
export const ENTER_KEY = isApple ? "↵" : "Enter";
