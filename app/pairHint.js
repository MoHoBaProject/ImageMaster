// Pair mode prompt builder: the far-camera text goes FIRST (models weight early words most)
// and is repeated short at the end. Tweak only this file to change the distance.
const FAR_START =
  "Extreme long shot, ultra-wide 14mm lens, camera standing far away at the opposite end of the room, " +
  "the entire space visible from floor to ceiling with large empty margins on all four sides, " +
  "every person is a small distant figure filling only a small part of the frame. ";

const FAR_END =
  " Distant wide view, small figures, plenty of surrounding space, fine detail across the whole frame.";

export function buildPairPrompt(prompt) {
  return FAR_START + prompt + FAR_END;
}
